import type { AgentRequestOptions, AgentTransport, ApiEnvelope, ErrorCode } from './agentClient';

export interface HttpAgentTransportOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const TOKEN_HEADER = 'X-Rosui-Token';
const ERROR_CODES: readonly ErrorCode[] = [
  'UNAUTHORIZED',
  'ROOT_NOT_ALLOWED',
  'PATH_ESCAPE',
  'NOT_FOUND',
  'SCAN_FAILED',
  'VSCODE_NOT_FOUND',
  'PROJECT_INVALID',
  'WRITE_DISABLED',
  'BAD_REQUEST',
];

function isAbortError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError';
}

function error(code: ErrorCode, message: string, detail?: unknown): ApiEnvelope<never> {
  return detail === undefined
    ? { ok: false, error: { code, message } }
    : { ok: false, error: { code, message, detail } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeLoopbackBaseUrl(rawBaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl);
  } catch {
    throw new TypeError('createHttpAgentTransport requires an absolute loopback URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError('createHttpAgentTransport requires an http(s) loopback URL');
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    throw new TypeError('createHttpAgentTransport rejects credentials, query, and hash in baseUrl');
  }
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new TypeError('createHttpAgentTransport rejects baseUrl paths');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (!loopback) {
    throw new TypeError('createHttpAgentTransport rejects non-loopback hosts');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function mapHttpStatus(status: number, code: unknown, message: unknown): ApiEnvelope<never> {
  if (typeof code === 'string' && (ERROR_CODES as readonly string[]).includes(code)) {
    return error(
      code as ErrorCode,
      typeof message === 'string' && message.length > 0 ? message : `HTTP ${status}`,
    );
  }
  const mapped: ErrorCode =
    status === 401
      ? 'UNAUTHORIZED'
      : status === 403
        ? 'ROOT_NOT_ALLOWED'
        : status === 404
          ? 'NOT_FOUND'
          : status === 409
            ? 'PROJECT_INVALID'
            : 'BAD_REQUEST';
  const detail = code === undefined ? { status } : { status, body: code };
  return error(mapped, `agent HTTP ${status}`, detail);
}

/**
 * Real fetch-backed transport. The host supplies `token` from runtime secret
 * configuration; this module never reads env vars and never embeds a token.
 */
export function createHttpAgentTransport(options: HttpAgentTransportOptions): AgentTransport {
  const baseUrl = normalizeLoopbackBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('createHttpAgentTransport requires a fetch implementation');
  }
  const { token } = options;
  const configuredTimeout = options.timeoutMs ?? 10_000;
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 10_000;

  return {
    async request<T>(
      method: 'GET' | 'POST',
      path: string,
      body?: unknown,
      options?: AgentRequestOptions,
    ): Promise<ApiEnvelope<T>> {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        [TOKEN_HEADER]: token,
      };
      const timeoutController = new AbortController();
      let timedOut = false;
      const abortByCaller = (): void => timeoutController.abort();
      if (options?.signal) {
        if (options.signal.aborted) timeoutController.abort();
        else options.signal.addEventListener('abort', abortByCaller, { once: true });
      }
      const timeoutId = setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, timeoutMs);

      const init: RequestInit = { method, headers, signal: timeoutController.signal };
      if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body ?? {});
      }

      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${path}`, init);
      } catch (cause) {
        clearTimeout(timeoutId);
        options?.signal?.removeEventListener('abort', abortByCaller);
        // 契约 ErrorCode 没有 TIMEOUT：这是 transport 本地超时到 BAD_REQUEST 的映射，
        // 不引入新的契约错误码。
        if (timedOut) return error('BAD_REQUEST', 'agent request timed out', { timeoutMs });
        if (options?.signal?.aborted || isAbortError(cause)) {
          throw cause instanceof Error
            ? cause
            : new DOMException('Aborted', 'AbortError');
        }
        return error('BAD_REQUEST', 'agent network request failed', {
          message: cause instanceof Error ? cause.message : String(cause),
        });
      }

      try {
        let payload: unknown;
        try {
          payload = await response.json();
        } catch (cause) {
          return error('BAD_REQUEST', 'agent response is not valid JSON', {
            status: response.status,
            message: cause instanceof Error ? cause.message : String(cause),
          });
        }
        if (!isRecord(payload)) {
          return mapHttpStatus(response.status, undefined, undefined);
        }

        if (timedOut || options?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const { ok, data, error: responseError } = payload;
        if (ok === true && (!('error' in payload) || responseError === undefined)) {
          if (!response.ok) return mapHttpStatus(response.status, responseError, 'success envelope with non-2xx status');
          if (!('data' in payload)) return error('BAD_REQUEST', 'agent response envelope is missing data');
          return { ok: true, data: data as T };
        }
        if (ok === false && isRecord(responseError) && typeof responseError.code === 'string') {
          if (
            typeof responseError.message !== 'string' ||
            !(ERROR_CODES as readonly string[]).includes(responseError.code) ||
            'data' in payload
          ) {
            return error('BAD_REQUEST', 'agent response envelope is invalid', { status: response.status });
          }
          return error(
            responseError.code as ErrorCode,
            responseError.message,
            responseError.detail,
          );
        }
        return mapHttpStatus(response.status, undefined, undefined);
      } finally {
        clearTimeout(timeoutId);
        options?.signal?.removeEventListener('abort', abortByCaller);
      }
    },
  };
}
