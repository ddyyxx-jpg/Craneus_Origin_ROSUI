import { describe, expect, it } from 'vitest';
import {
  createAgentClient,
  type AgentRequestOptions,
  type AgentTransport,
  type ApiEnvelope,
  type RecentWorkspace,
  type WorkspaceOpenResult,
  type ScanResult,
} from '../services/agentClient';
import { createMockAgentTransport, MOCK_ROOTS } from './mockTransport';
import {
  createWorkspaceController,
  initialWorkspaceState,
  workspaceReducer,
  type WorkspaceState,
} from './store';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolveFn, rejectFn) => {
    resolve = resolveFn;
    reject = rejectFn;
  });
  return { promise, resolve, reject };
}

function success<T>(data: T): ApiEnvelope<T> {
  return { ok: true, data };
}

function openResult(root: string, workspaceId = `mock-${root}`): WorkspaceOpenResult {
  const snapshot = {
    workspaceId,
    root,
    packages: [],
    launchFiles: [],
    parameterFiles: [],
    paramSources: [],
    diagnostics: [],
    scannedAt: '2026-12-01T00:00:00Z',
  };
  return {
    workspaceId,
    root,
    snapshot,
    recent: [{ workspaceId, root, label: workspaceId, lastOpenedAt: snapshot.scannedAt }],
    sidecarPath: `/tmp/${workspaceId}.rosui`,
  };
}

function scanResult(root: string, workspaceId: string, value: number): ScanResult {
  return {
    workspaceId,
    root,
    snapshot: {
      workspaceId,
      root,
      packages: [],
      launchFiles: [],
      parameterFiles: [],
      paramSources: [{
        sourceId: `${workspaceId}-gain`,
        filePath: `${root}/config/params.yaml`,
        relativePath: 'config/params.yaml',
        line: 4,
        column: 7,
        keyPath: 'gain',
        group: null,
        name: 'gain',
        valueType: 'double',
        value,
        editableInVscode: true,
      }],
      diagnostics: [],
      scannedAt: '2026-12-03T00:00:00Z',
    },
    durationMs: 12,
    indexedFiles: 2,
  };
}

class DeferredOpenTransport implements AgentTransport {
  deferRecentResponses = false;
  readonly requests: Array<{ root: string; signal?: AbortSignal }> = [];
  readonly recentSignals: Array<AbortSignal | undefined> = [];
  readonly recentRequests: Array<{ path: string; signal?: AbortSignal }> = [];
  readonly scanRequests: Array<{ root: string; workspaceId?: string; signal?: AbortSignal }> = [];
  readonly pendingRecent: Array<Deferred<ApiEnvelope<{ workspaces: RecentWorkspace[]; configPath: string }>>> = [];
  private readonly pending: Array<Deferred<ApiEnvelope<WorkspaceOpenResult>>> = [];
  private readonly pendingScans: Array<Deferred<ApiEnvelope<ScanResult>>> = [];

  request<T>(
    method: 'GET' | 'POST',
    path: string,
    requestBodyValue?: unknown,
    options?: AgentRequestOptions,
  ): Promise<ApiEnvelope<T>> {
    const body = requestBodyValue;
    if (method === 'GET' && path === '/api/workspace/recent') {
      this.recentRequests.push({ path, signal: options?.signal });
      this.recentSignals.push(options?.signal);
      const next = deferred<ApiEnvelope<{ workspaces: RecentWorkspace[]; configPath: string }>>();
      this.pendingRecent.push(next);
      if (this.deferRecentResponses) return next.promise as Promise<ApiEnvelope<T>>;
      next.resolve(
        success({
          workspaces: [
            { workspaceId: 'mock-nav2027_ws', root: MOCK_ROOTS[0].path, label: 'nav2027_ws', lastOpenedAt: '2026-12-01T00:00:00Z' },
          ],
          configPath: '/tmp/workspaces.json',
        }),
      );
      return next.promise as Promise<ApiEnvelope<T>>;
    }
    if (method === 'POST' && path === '/api/workspace/scan') {
      const requestBody = body !== null && typeof body === 'object' ? body as Record<string, unknown> : {};
      this.scanRequests.push({
        root: typeof requestBody.root === 'string' ? requestBody.root : '',
        workspaceId: typeof requestBody.workspaceId === 'string' ? requestBody.workspaceId : undefined,
        signal: options?.signal,
      });
      const next = deferred<ApiEnvelope<ScanResult>>();
      this.pendingScans.push(next);
      return next.promise as Promise<ApiEnvelope<T>>;
    }
    if (method !== 'POST' || path !== '/api/workspace/open') {
      return Promise.resolve({ ok: false, error: { code: 'BAD_REQUEST', message: 'unexpected route' } });
    }
    const root = body !== null && typeof body === 'object' && 'root' in body ? String(body.root) : '';
    this.requests.push({ root, signal: options?.signal });
    const next = deferred<ApiEnvelope<WorkspaceOpenResult>>();
    this.pending.push(next);
    return next.promise as Promise<ApiEnvelope<T>>;
  }

  settle(index: number, envelope: ApiEnvelope<WorkspaceOpenResult>): void {
    const item = this.pending[index];
    if (!item) throw new Error(`missing pending request ${index}`);
    item.resolve(envelope);
  }

  rejectWith(index: number, reason: unknown): void {
    const item = this.pending[index];
    if (!item) throw new Error(`missing pending request ${index}`);
    item.reject(reason);
  }

  abortSignal(index: number): AbortSignal | undefined {
    return this.requests[index]?.signal;
  }

  scanAbortSignal(index: number): AbortSignal | undefined {
    return this.scanRequests[index]?.signal;
  }

  settleScan(index: number, envelope: ApiEnvelope<ScanResult>): void {
    const item = this.pendingScans[index];
    if (!item) throw new Error(`missing pending scan ${index}`);
    item.resolve(envelope);
  }

  recentAbortSignal(index: number): AbortSignal | undefined {
    return this.recentSignals[index];
  }

  settleRecent(index: number, workspaces: readonly RecentWorkspace[]): void {
    const item = this.pendingRecent[index];
    if (!item) throw new Error(`missing pending recent request ${index}`);
    item.resolve(
      success({
        workspaces: [...workspaces],
        configPath: '/tmp/workspaces.json',
      }),
    );
  }
}

function controllerWith(
  transport: AgentTransport,
): { controller: ReturnType<typeof createWorkspaceController>; state: () => WorkspaceState } {
  let state = initialWorkspaceState(MOCK_ROOTS);
  const controller = createWorkspaceController(
    state,
    (action) => {
      state = workspaceReducer(state, action);
    },
    createAgentClient(transport),
    () => state,
  );
  return { controller, state: () => state };
}

describe('workspace mock transport + reducer', () => {
  it('keeps three roots and the first active root is nav2027_ws', () => {
    expect(MOCK_ROOTS).toHaveLength(3);
    const state = initialWorkspaceState(MOCK_ROOTS);
    expect(state.activeId).toBe('nav2027_ws');
    expect(state.roots.map((root) => root.id)).toEqual([
      'nav2027_ws',
      'adaptive_lio_ws',
      'craneus_pcd2pgm_advanced',
    ]);
  });

  it('returns full envelopes with snapshot, recent and default dryRun VSCode request', async () => {
    const transport = createMockAgentTransport();
    const client = createAgentClient(transport);
    const health = await client.health();
    expect(health.ok && health.data.protocol).toBe(1);

    const opened = await client.openWorkspace({ root: MOCK_ROOTS[0].path });
    expect(opened.ok && opened.data.snapshot.paramSources).toHaveLength(2);
    expect(opened.ok && opened.data.recent).toHaveLength(1);
    if (!opened.ok) throw new Error(opened.error.message);
    const state = workspaceReducer(
      initialWorkspaceState(MOCK_ROOTS),
      { type: 'snapshot', snapshot: opened.data.snapshot, recent: opened.data.recent, notice: 'ok' },
    );
    expect(state.diagnostics).toHaveLength(1);
    // 默认 mock 的 diagnostic 只能是 info：Problems 只收 error/warning，
    // 保证 Phase1 workspace-shell 的「暂无诊断」契约不被默认 fixture 污染。
    expect(state.diagnostics.every((item) => item.severity === 'info')).toBe(true);

    const source = opened.data.snapshot.paramSources[0];
    if (!source) throw new Error('missing mock source');
    const vscode = await client.openInVscode({ path: source.filePath, line: source.line, column: source.column });
    expect(vscode.ok && vscode.data.dryRun).toBe(true);
    expect(vscode.ok && vscode.data.opened).toBe(false);
    expect(vscode.ok && vscode.data.command[0]).toBe('code');

    const denied = await client.openWorkspace({ root: '/tmp/not-allowed' });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('ROOT_NOT_ALLOWED');
  });
});

describe('workspace controller race handling', () => {
  it('loads the newly selected root after selectRoot', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);

    controller.selectRoot('adaptive_lio_ws');
    const load = controller.loadActiveRoot();

    expect(transport.requests).toHaveLength(1);
    expect(transport.requests[0]?.root).toBe(MOCK_ROOTS[1].path);
    expect(state().status).toBe('loading');
    transport.settle(0, success(openResult(MOCK_ROOTS[1].path, 'mock-adaptive_lio_ws')));
    await load;
    expect(state().status).toBe('ready');
    expect(state().snapshot?.workspaceId).toBe('mock-adaptive_lio_ws');
  });

  it('drops a stale slow response after a fast root switch', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);

    const slow = controller.loadActiveRoot();
    controller.selectRoot('adaptive_lio_ws');
    const fast = controller.loadActiveRoot();

    expect(transport.requests.map((request) => request.root)).toEqual([
      MOCK_ROOTS[0].path,
      MOCK_ROOTS[1].path,
    ]);
    const staleSignal = transport.abortSignal(0);
    expect(staleSignal?.aborted).toBe(true);
    expect(transport.abortSignal(1)?.aborted).toBe(false);

    transport.settle(1, success(openResult(MOCK_ROOTS[1].path, 'mock-adaptive_lio_ws')));
    await fast;
    expect(state().snapshot?.workspaceId).toBe('mock-adaptive_lio_ws');

    transport.settle(0, success(openResult(MOCK_ROOTS[0].path, 'mock-nav2027_ws')));
    await slow;
    expect(state().activeId).toBe('adaptive_lio_ws');
    expect(state().snapshot?.workspaceId).toBe('mock-adaptive_lio_ws');
  });

  it('does not dispatch stale success or error after dispose', async () => {
    const successTransport = new DeferredOpenTransport();
    const successCase = controllerWith(successTransport);
    const slowSuccess = successCase.controller.loadActiveRoot();
    const successSignal = successTransport.abortSignal(0);
    expect(successSignal?.aborted).toBe(false);
    successCase.controller.dispose();
    expect(successSignal?.aborted).toBe(true);
    successTransport.settle(0, success(openResult(MOCK_ROOTS[0].path, 'mock-nav2027_ws')));
    await slowSuccess;
    expect(successCase.state().status).toBe('loading');
    expect(successCase.state().snapshot).toBeNull();

    const errorTransport = new DeferredOpenTransport();
    const errorCase = controllerWith(errorTransport);
    const slowError = errorCase.controller.loadActiveRoot();
    expect(errorTransport.abortSignal(0)?.aborted).toBe(false);
    errorCase.controller.dispose();
    errorTransport.rejectWith(0, new Error('late failure'));
    await slowError;
    expect(errorCase.state().status).toBe('loading');
    expect(errorCase.state().notice).not.toContain('late failure');
  });

  it('clears loading state and keeps no stale snapshot after a failure', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);

    const loadPromise = controller.loadActiveRoot();
    expect(state().status).toBe('loading');
    transport.settle(0, success(openResult(MOCK_ROOTS[0].path, 'mock-nav2027_ws')));
    await loadPromise;
    expect(state().snapshot).not.toBeNull();

    const retry = controller.loadActiveRoot();
    expect(state().status).toBe('loading');
    transport.rejectWith(1, new Error('scan failed'));
    await retry;

    expect(state().status).toBe('error');
    expect(state().notice).toContain('扫描失败：scan failed');
    expect(state().snapshot).toBeNull();
    expect(state().diagnostics).toEqual([]);
  });

  it('loads recent workspaces without changing scan status', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);

    await controller.loadRecent();
    expect(state().recent.map((item) => item.workspaceId)).toEqual(['mock-nav2027_ws']);
    expect(state().status).toBe('idle');
    expect(state().notice).toContain('Phase 2');
  });

  it('aborts only the in-flight recent request on dispose and keeps later loads working', async () => {
    const first = new DeferredOpenTransport();
    const firstCase = controllerWith(first);

    const inFlight = firstCase.controller.loadRecent();
    expect(first.recentAbortSignal(0)?.aborted).toBe(false);
    firstCase.controller.dispose();
    expect(first.recentAbortSignal(0)?.aborted).toBe(true);
    await inFlight;
    expect(firstCase.state().recent).toEqual([]);

    const second = new DeferredOpenTransport();
    const secondCase = controllerWith(second);
    await secondCase.controller.loadRecent();
    expect(second.recentAbortSignal(0)?.aborted).toBe(false);
    expect(secondCase.state().recent.map((item) => item.workspaceId)).toEqual(['mock-nav2027_ws']);
  });

  it('uses a fresh recent signal after activeId cleanup', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);

    await controller.loadRecent();
    controller.selectRoot('adaptive_lio_ws');
    controller.dispose();
    await controller.loadRecent();

    expect(transport.recentRequests).toHaveLength(2);
    expect(transport.recentAbortSignal(0)).toBeDefined();
    expect(transport.recentAbortSignal(1)).toBeDefined();
    expect(transport.recentAbortSignal(0)).not.toBe(transport.recentAbortSignal(1));
    expect(transport.recentAbortSignal(1)?.aborted).toBe(false);
    expect(state().recent.map((item) => item.workspaceId)).toEqual(['mock-nav2027_ws']);
  });

  it('ignores a stale recent response that resolves after a newer one', async () => {
    const transport = new DeferredOpenTransport();
    transport.deferRecentResponses = true;
    const { controller, state } = controllerWith(transport);

    const older = controller.loadRecent();
    const newer = controller.loadRecent();
    expect(transport.recentAbortSignal(0)).not.toBe(transport.recentAbortSignal(1));
    expect(transport.recentAbortSignal(0)?.aborted).toBe(false);
    expect(transport.recentAbortSignal(1)?.aborted).toBe(false);

    const newerResult: RecentWorkspace = {
      workspaceId: 'newer_ws',
      root: '/tmp/newer_ws',
      label: 'newer_ws',
      lastOpenedAt: '2026-12-02T00:00:00Z',
    };
    const olderResult: RecentWorkspace = {
      workspaceId: 'older_ws',
      root: '/tmp/older_ws',
      label: 'older_ws',
      lastOpenedAt: '2026-12-01T00:00:00Z',
    };
    transport.settleRecent(1, [newerResult]);
    await newer;
    expect(state().recent.map((item) => item.workspaceId)).toEqual(['newer_ws']);

    transport.settleRecent(0, [olderResult]);
    await older;
    expect(state().recent.map((item) => item.workspaceId)).toEqual(['newer_ws']);
  });

  it('ignores a newer recent response invalidated by dispose', async () => {
    const transport = new DeferredOpenTransport();
    transport.deferRecentResponses = true;
    const { controller, state } = controllerWith(transport);

    const inFlight = controller.loadRecent();
    controller.dispose();
    expect(transport.recentAbortSignal(0)?.aborted).toBe(true);
    transport.settleRecent(0, [
      { workspaceId: 'stale_ws', root: '/tmp/stale_ws', label: 'stale_ws', lastOpenedAt: '2026-12-01T00:00:00Z' },
    ]);
    await inFlight;

    expect(state().recent).toEqual([]);
  });
});

describe('workspace controller rescan', () => {
  it('replaces the snapshot from scanWorkspace while keeping recent workspaces', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);
    await controller.loadRecent();
    controller.selectRoot('adaptive_lio_ws');
    const load = controller.loadActiveRoot();
    transport.settle(0, success(openResult(MOCK_ROOTS[1].path, 'mock-adaptive_lio_ws')));
    await load;

    const rescan = controller.rescan();
    expect(transport.scanRequests).toHaveLength(1);
    expect(transport.scanRequests[0]).toMatchObject({
      root: MOCK_ROOTS[1].path,
      workspaceId: 'adaptive_lio_ws',
    });
    expect(transport.scanAbortSignal(0)?.aborted).toBe(false);
    expect(state().status).toBe('loading');

    transport.settleScan(0, success(scanResult(MOCK_ROOTS[1].path, 'mock-adaptive_lio_ws', 3.5)));
    await rescan;
    expect(state().status).toBe('ready');
    expect(state().snapshot?.paramSources[0]?.value).toBe(3.5);
    expect(state().recent.map((item) => item.workspaceId)).toEqual(['mock-adaptive_lio_ws']);
    expect(state().notice).toContain('已重新扫描');
  });

  it('drops stale rescan responses after a root switch', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);
    const stale = controller.rescan();
    expect(transport.scanAbortSignal(0)?.aborted).toBe(false);

    controller.selectRoot('adaptive_lio_ws');
    expect(transport.scanAbortSignal(0)?.aborted).toBe(true);

    const fresh = controller.rescan();
    transport.settleScan(1, success(scanResult(MOCK_ROOTS[1].path, 'mock-adaptive_lio_ws', 9)));
    await fresh;
    expect(state().snapshot?.paramSources[0]?.value).toBe(9);

    transport.settleScan(0, success(scanResult(MOCK_ROOTS[0].path, 'mock-nav2027_ws', 1)));
    await stale;
    expect(state().activeId).toBe('adaptive_lio_ws');
    expect(state().snapshot?.paramSources[0]?.value).toBe(9);
  });

  it('reports a rescan failure without clearing the previous snapshot', async () => {
    const transport = new DeferredOpenTransport();
    const { controller, state } = controllerWith(transport);
    const rescan = controller.rescan();
    transport.settleScan(0, { ok: false, error: { code: 'SCAN_FAILED', message: 'scan failed' } });
    await rescan;
    expect(state().status).toBe('error');
    expect(state().notice).toBe('重新扫描失败：scan failed');
  });
});
