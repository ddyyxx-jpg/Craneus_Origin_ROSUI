import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentClient, ApiEnvelope, ScanResult, WorkspaceSnapshot } from '../services/agentClient';
import {
  PARAM_WATCHER_DEBOUNCE_MS,
  paramSourcesSignature,
  useParamWatcher,
} from './useParamWatcher';

interface WatcherHarness {
  stop(): void;
}

let activeHarness: WatcherHarness | null = null;

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useEffect(effect: () => void | (() => void)): void {
      const cleanup = effect();
      activeHarness = {
        stop: () => {
          if (typeof cleanup === 'function') cleanup();
        },
      };
    },
    useRef<T>(initial: T): { current: T } {
      return { current: initial };
    },
  };
});

type ScanClient = Pick<AgentClient, 'scanWorkspace'>;

function snapshot(value: number): WorkspaceSnapshot {
  return {
    workspaceId: 'ws-1',
    root: '/tmp/ws',
    packages: [],
    launchFiles: [],
    parameterFiles: [],
    paramSources: [{
      sourceId: 'src-1',
      filePath: '/tmp/ws/params.yaml',
      relativePath: 'params.yaml',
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
  };
}

function scanEnvelope(value: number): ApiEnvelope<ScanResult> {
  return {
    ok: true,
    data: {
      workspaceId: 'ws-1',
      root: '/tmp/ws',
      snapshot: snapshot(value),
      durationMs: 1,
      indexedFiles: 1,
    },
  };
}

interface FakeClient {
  client: ScanClient;
  readonly calls: number;
  readonly signals: (AbortSignal | undefined)[];
}

function fakeClient(values: (number | null | 'pending')[]): FakeClient {
  const queue = [...values];
  let calls = 0;
  const signals: (AbortSignal | undefined)[] = [];
  return {
    get calls() {
      return calls;
    },
    signals,
    client: {
      scanWorkspace: (req) => {
        const value = queue.shift() ?? null;
        calls += 1;
        signals.push(req.signal);
        if (value === 'pending') return new Promise(() => undefined);
        return Promise.resolve(value === null ? scanEnvelope(0) : scanEnvelope(value));
      },
    },
  };
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('useParamWatcher', () => {
  afterEach(() => {
    activeHarness?.stop();
    activeHarness = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('debounces changed paramSources signatures by 250ms and ignores unchanged scans', async () => {
    vi.useFakeTimers();
    const fake = fakeClient([1, 1, 2]);
    const onSnapshot = vi.fn();
    useParamWatcher({
      enabled: true,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: fake.client,
      onSnapshot,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(fake.calls).toBe(1);
    expect(onSnapshot).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(2);
    expect(onSnapshot).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(3);
    expect(onSnapshot).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PARAM_WATCHER_DEBOUNCE_MS);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(onSnapshot.mock.calls[0]?.[0].paramSources[0]?.value).toBe(2);
  });

  it('keeps polling after consecutive changes and never stalls on a debounced callback', async () => {
    vi.useFakeTimers();
    const fake = fakeClient([1, 2, 3, 4, null]);
    const onSnapshot = vi.fn();
    useParamWatcher({
      enabled: true,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: fake.client,
      onSnapshot,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(fake.calls).toBe(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(2);
    expect(onSnapshot).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PARAM_WATCHER_DEBOUNCE_MS);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(onSnapshot.mock.calls[0]?.[0].paramSources[0]?.value).toBe(2);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(3);
    await vi.advanceTimersByTimeAsync(PARAM_WATCHER_DEBOUNCE_MS);
    expect(onSnapshot).toHaveBeenCalledTimes(2);
    expect(onSnapshot.mock.calls[1]?.[0].paramSources[0]?.value).toBe(3);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(4);
    await vi.advanceTimersByTimeAsync(PARAM_WATCHER_DEBOUNCE_MS);
    expect(onSnapshot).toHaveBeenCalledTimes(3);
    expect(onSnapshot.mock.calls[2]?.[0].paramSources[0]?.value).toBe(4);
  });

  it('does not scan when disabled and stops polling after cleanup', async () => {
    vi.useFakeTimers();
    const disabled = fakeClient([1]);
    useParamWatcher({
      enabled: false,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: disabled.client,
      onSnapshot: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(disabled.calls).toBe(0);

    const enabled = fakeClient([1]);
    useParamWatcher({
      enabled: true,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: enabled.client,
      onSnapshot: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(enabled.calls).toBe(1);
    activeHarness?.stop();
    activeHarness = null;
    await vi.advanceTimersByTimeAsync(5000);
    expect(enabled.calls).toBe(1);
  });

  it('keeps a stable signature for equivalent param source snapshots', () => {
    const left = snapshot(1).paramSources;
    const right = snapshot(1).paramSources;
    expect(paramSourcesSignature(left)).toBe(paramSourcesSignature(right));
    expect(paramSourcesSignature(left)).not.toBe(paramSourcesSignature(snapshot(2).paramSources));
  });

  it('clamps polling intervals to the 300–5000ms range', async () => {
    vi.useFakeTimers();
    const fake = fakeClient([1]);
    useParamWatcher({
      enabled: true,
      intervalMs: 1,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: fake.client,
      onSnapshot: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(299);
    expect(fake.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.calls).toBe(2);
  });

  it('aborts the in-flight scan when the watcher is cleaned up', async () => {
    vi.useFakeTimers();
    const fake = fakeClient(['pending']);
    useParamWatcher({
      enabled: true,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: fake.client,
      onSnapshot: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(0);
    const signal = fake.signals[0];
    expect(signal?.aborted).toBe(false);

    activeHarness?.stop();
    activeHarness = null;
    expect(signal?.aborted).toBe(true);
  });

  it('skips scans while the document is hidden but keeps polling', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { visibilityState: 'visible' });
    const fake = fakeClient([1, 2, 3]);
    useParamWatcher({
      enabled: true,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client: fake.client,
      onSnapshot: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.calls).toBe(1);

    vi.stubGlobal('document', { visibilityState: 'hidden' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(1);

    vi.stubGlobal('document', { visibilityState: 'visible' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toBe(2);
  });

  it('survives a scan rejection with no callback', async () => {
    const onSnapshot = vi.fn();
    const client: ScanClient = {
      scanWorkspace: () => Promise.reject(new Error('network')),
    };
    useParamWatcher({
      enabled: true,
      intervalMs: 1000,
      root: '/tmp/ws',
      workspaceId: 'ws-1',
      client,
      onSnapshot,
    });
    await nextTick();
    await delay(10);
    expect(onSnapshot).not.toHaveBeenCalled();
  });
});
