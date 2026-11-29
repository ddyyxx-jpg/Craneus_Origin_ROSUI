import type { AgentTransport, ApiEnvelope, ErrorCode } from './agentClient';

export interface HttpAgentTransportOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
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

function error(code: ErrorCode, message: string, detail?: unknown): ApiEnvelope<never> {
  return detail === undefined
    ? { ok: false, error: { code, message } }
    : { ok: false, error: { code, message, detail } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('createHttpAgentTransport requires a fetch implementation');
  }
  const { token } = options;

  return {
    async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<ApiEnvelope<T>> {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        [TOKEN_HEADER]: token,
      };
      const init: RequestInit = { method, headers };
      if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body ?? {});
      }

      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${path}`, init);
      } catch (cause) {
        return error('BAD_REQUEST', 'agent network request failed', {
          message: cause instanceof Error ? cause.message : String(cause),
        });
      }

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
    },
  };
}
