import { describe, expect, it, vi } from 'vitest';
import { createAgentClient } from './agentClient';
import { createHttpAgentTransport } from './httpAgentTransport';
import { createWorkspaceController, initialWorkspaceState, workspaceReducer } from '../workspace/store';
import { MOCK_ROOTS } from '../workspace/mockTransport';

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

interface TestHttpServer {
  listen(port: number, host: string, callback: () => void): void;
  address(): { port: number } | string | null;
  close(callback: (error?: Error) => void): void;
}

interface TestHttpRequest {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
}

interface TestHttpResponse {
  writeHead(status: number, headers: Record<string, string>): void;
  end(body: string): void;
}

interface NodeHttpModule {
  createServer(
    listener: (request: TestHttpRequest, response: TestHttpResponse) => void,
  ): TestHttpServer;
}

async function loadNodeHttp(): Promise<NodeHttpModule> {
  const moduleName = ['node', 'http'].join(':');
  return import(/* @vite-ignore */ moduleName) as Promise<NodeHttpModule>;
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

  it('accepts only http(s) loopback origins with no credentials, query, hash, or path', () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, data: {} }));
    for (const baseUrl of [
      'http://127.0.0.1:8787/',
      'http://localhost:8787/',
      'https://localhost:8787',
      'http://[::1]:8787/',
      'HTTP://LOCALHOST:8787',
    ]) {
      expect(() =>
        createHttpAgentTransport({ baseUrl, token: 'runtime-secret', fetchImpl: fetchMock as unknown as typeof fetch }),
      ).not.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-loopback, malformed, credentialed, queried, and non-http URLs before any request', () => {
    const fetchMock = vi.fn();
    for (const baseUrl of [
      'http://0.0.0.0:8787',
      'http://192.168.1.10:8787',
      'http://example.com',
      'http://user:pass@127.0.0.1:8787',
      'http://127.0.0.1:8787?token=x',
      'http://127.0.0.1:8787#frag',
      'ws://127.0.0.1:8787',
      'not a url',
    ]) {
      expect(() =>
        createHttpAgentTransport({ baseUrl, token: 'runtime-secret', fetchImpl: fetchMock as unknown as typeof fetch }),
      ).toThrow(TypeError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects path-bearing baseUrls without sending requests', () => {
    const fetchMock = vi.fn();
    for (const baseUrl of [
      'http://127.0.0.1:8787/proxy',
      'http://127.0.0.1:8787/proxy/',
      'https://localhost:8787/api',
    ]) {
      expect(() =>
        createHttpAgentTransport({ baseUrl, token: 'runtime-secret', fetchImpl: fetchMock as unknown as typeof fetch }),
      ).toThrow(TypeError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses a real fetch against an ephemeral loopback server and dispatches recent workspaces', async () => {
    const nodeHttp = await loadNodeHttp();
    const observed: Array<{ method: string; url: string; token: string | null; accept: string | null }> = [];
    const server = nodeHttp.createServer((request, response) => {
      const tokenHeader = request.headers['x-rosui-token'];
      const acceptHeader = request.headers.accept;
      observed.push({
        method: request.method ?? '',
        url: request.url ?? '',
        token: typeof tokenHeader === 'string' ? tokenHeader : null,
        accept: typeof acceptHeader === 'string' ? acceptHeader : null,
      });
      const payload = JSON.stringify({
        ok: true,
        data: {
          workspaces: [
            {
              workspaceId: 'mock-nav2027_ws',
              root: '/tmp/nav2027_ws',
              label: 'nav2027_ws',
              lastOpenedAt: '2026-12-01T00:00:00Z',
            },
          ],
          configPath: '/tmp/workspaces.json',
        },
      });
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(payload);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('missing ephemeral server address');

    let state = initialWorkspaceState(MOCK_ROOTS);
    try {
      const controller = createWorkspaceController(
        state,
        (action) => {
          state = workspaceReducer(state, action);
        },
        createAgentClient(
          createHttpAgentTransport({
            baseUrl: `http://127.0.0.1:${address.port}/`,
            token: 'runtime-secret',
          }),
        ),
        () => state,
      );
      await controller.loadRecent();
      controller.dispose();

      expect(observed).toHaveLength(1);
      expect(observed[0]).toEqual({
        method: 'GET',
        url: '/api/workspace/recent',
        token: 'runtime-secret',
        accept: 'application/json',
      });
      expect(state.recent.map((workspace) => workspace.workspaceId)).toEqual(['mock-nav2027_ws']);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });
});
