import { describe, expect, it, vi } from 'vitest';
import { createAgentClient } from './agentClient';
import { createHttpAgentTransport } from './httpAgentTransport';

type FetchMock = ReturnType<typeof vi.fn>;

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function fetchView(fetchMock: FetchMock): { url: string; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, init };
}

function headerMap(init: RequestInit): Record<string, string> {
  const headers = init.headers as Record<string, string>;
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
}

describe('createHttpAgentTransport', () => {
  it('calls every contract route with JSON, token header, and returns success data', async () => {
    const cases: Array<{ name: string; call: (client: ReturnType<typeof createAgentClient>) => Promise<unknown>; path: string; data: unknown; body?: unknown }> = [
      {
        name: 'health',
        call: (client) => client.health(),
        path: '/api/health',
        data: { protocol: 1, mode: 'm1', version: '1.0.0', allowedRoots: ['/tmp/ws'], dryRunOnly: true },
      },
      {
        name: 'openWorkspace',
        call: (client) => client.openWorkspace({ root: '/tmp/ws' }),
        path: '/api/workspace/open',
        data: { workspaceId: 'w', root: '/tmp/ws' },
        body: { root: '/tmp/ws' },
      },
      {
        name: 'scanWorkspace',
        call: (client) => client.scanWorkspace({ workspaceId: 'w' }),
        path: '/api/workspace/scan',
        data: { workspaceId: 'w', root: '/tmp/ws', durationMs: 3, indexedFiles: 1 },
        body: { workspaceId: 'w' },
      },
      {
        name: 'recentWorkspaces',
        call: (client) => client.recentWorkspaces(),
        path: '/api/workspace/recent',
        data: { workspaces: [], configPath: '/tmp/workspaces.json' },
      },
      {
        name: 'openInVscode',
        call: (client) => client.openInVscode({ path: '/tmp/ws/a.yaml', line: 2, column: 3, dryRun: true }),
        path: '/api/vscode/open',
        data: {
          path: '/tmp/ws/a.yaml',
          line: 2,
          column: 3,
          dryRun: true,
          command: ['code', '-g', '/tmp/ws/a.yaml:2:3'],
          displayCommand: 'code -g /tmp/ws/a.yaml:2:3',
          opened: false,
        },
        body: { path: '/tmp/ws/a.yaml', line: 2, column: 3, dryRun: true },
      },
    ];

    for (const testCase of cases) {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, data: testCase.data }));
      const client = createAgentClient(
        createHttpAgentTransport({
          baseUrl: 'http://127.0.0.1:8787/',
          token: 'runtime-secret',
          fetchImpl: fetchMock as unknown as typeof fetch,
        }),
      );

      await expect(testCase.call(client)).resolves.toEqual({ ok: true, data: testCase.data });
      const { url, init } = fetchView(fetchMock);
      expect(url).toBe(`http://127.0.0.1:8787${testCase.path}`);
      expect(init.method).toBe(testCase.body === undefined ? 'GET' : 'POST');
      expect(headerMap(init)['x-rosui-token']).toBe('runtime-secret');
      expect(headerMap(init).accept).toBe('application/json');
      if (testCase.body === undefined) {
        expect(init.body).toBeUndefined();
      } else {
        expect(headerMap(init)['content-type']).toBe('application/json');
        expect(JSON.parse(init.body as string)).toEqual(testCase.body);
      }
    }
  });

  it('maps failure envelopes from every contract error code', async () => {
    const errorCases: Array<{ code: string; status: number }> = [
      { code: 'UNAUTHORIZED', status: 401 },
      { code: 'ROOT_NOT_ALLOWED', status: 403 },
      { code: 'PATH_ESCAPE', status: 403 },
      { code: 'NOT_FOUND', status: 404 },
      { code: 'SCAN_FAILED', status: 500 },
      { code: 'VSCODE_NOT_FOUND', status: 409 },
      { code: 'PROJECT_INVALID', status: 400 },
      { code: 'WRITE_DISABLED', status: 403 },
      { code: 'BAD_REQUEST', status: 400 },
    ];
    for (const item of errorCases) {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(item.status, {
          ok: false,
          error: { code: item.code, message: `${item.code} message`, detail: { reason: 'test' } },
        }),
      );
      const client = createAgentClient(
        createHttpAgentTransport({
          baseUrl: 'http://127.0.0.1:8787',
          token: 'runtime-secret',
          fetchImpl: fetchMock as unknown as typeof fetch,
        }),
      );
      await expect(client.health()).resolves.toEqual({
        ok: false,
        error: { code: item.code, message: `${item.code} message`, detail: { reason: 'test' } },
      });
    }
  });

  it('maps non-2xx bare responses and unknown error codes conservatively', async () => {
    const bare = vi.fn().mockResolvedValue(jsonResponse(401, {}));
    const bareClient = createAgentClient(
      createHttpAgentTransport({ baseUrl: 'http://127.0.0.1:8787', token: 't', fetchImpl: bare as unknown as typeof fetch }),
    );
    await expect(bareClient.health()).resolves.toEqual({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'agent HTTP 401', detail: { status: 401 } },
    });

    const unknown = vi.fn().mockResolvedValue(
      jsonResponse(500, { ok: false, error: { code: 'WAT', message: 'unknown' } }),
    );
    const unknownClient = createAgentClient(
      createHttpAgentTransport({ baseUrl: 'http://127.0.0.1:8787', token: 't', fetchImpl: unknown as unknown as typeof fetch }),
    );
    await expect(unknownClient.health()).resolves.toEqual({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'agent response envelope is invalid', detail: { status: 500 } },
    });
  });

  it('maps network failures and JSON parse failures to BAD_REQUEST envelopes', async () => {
    const offline = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const offlineClient = createAgentClient(
      createHttpAgentTransport({ baseUrl: 'http://127.0.0.1:8787', token: 't', fetchImpl: offline as unknown as typeof fetch }),
    );
    await expect(offlineClient.health()).resolves.toEqual({
      ok: false,
      error: {
        code: 'BAD_REQUEST',
        message: 'agent network request failed',
        detail: { message: 'ECONNREFUSED' },
      },
    });

    const badJson = vi.fn().mockResolvedValue(new Response('not json', { status: 200 }));
    const badJsonClient = createAgentClient(
      createHttpAgentTransport({ baseUrl: 'http://127.0.0.1:8787', token: 't', fetchImpl: badJson as unknown as typeof fetch }),
    );
    const badJsonResult = await badJsonClient.health();
    expect(badJsonResult.ok).toBe(false);
    if (!badJsonResult.ok) {
      expect(badJsonResult.error.code).toBe('BAD_REQUEST');
      expect(badJsonResult.error.message).toBe('agent response is not valid JSON');
    }
  });

  it('links the caller AbortSignal to fetch and propagates abort errors', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      const signal = init.signal;
      if (!(signal instanceof AbortSignal)) throw new Error('missing signal');
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    const client = createAgentClient(
      createHttpAgentTransport({
        baseUrl: 'http://127.0.0.1:8787',
        token: 't',
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    );

    const request = client.openWorkspace({ root: '/tmp/ws', signal: controller.signal });
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const fetchSignal = (fetchMock.mock.calls[0]?.[1] as RequestInit).signal;
    expect(fetchSignal).toBeInstanceOf(AbortSignal);
    expect(fetchSignal).not.toBe(controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('aborts a hung HTTP request after timeoutMs and reports a BAD_REQUEST envelope', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        const signal = init.signal;
        if (!(signal instanceof AbortSignal)) throw new Error('missing signal');
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      });
      const client = createAgentClient(
        createHttpAgentTransport({
          baseUrl: 'http://127.0.0.1:8787',
          token: 'runtime-secret',
          timeoutMs: 25,
          fetchImpl: fetchMock as unknown as typeof fetch,
        }),
      );

      const request = client.openWorkspace({ root: '/tmp/ws' });
      await vi.advanceTimersByTimeAsync(25);
      await expect(request).resolves.toEqual({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'agent request timed out', detail: { timeoutMs: 25 } },
      });
      expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({
        'X-Rosui-Token': 'runtime-secret',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps token only in the injected option and never reads module-level config', () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, data: {} }));
    const transport = createHttpAgentTransport({
      baseUrl: 'http://127.0.0.1:8787',
      token: 'only-at-call-site',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(Object.keys(transport)).toEqual(['request']);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
