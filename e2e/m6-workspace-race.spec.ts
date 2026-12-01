import { expect, test } from '@playwright/test';

const NAV_ROOT = '/home/ddyyxx/ROSWORK/nav2027_ws';
const LIO_ROOT = '/home/ddyyxx/ROSWORK/adaptive_lio_ws';

async function installControlledTransport(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => {
    type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
    type OpenResult = {
      workspaceId: string;
      root: string;
      snapshot: unknown;
      recent: unknown[];
      sidecarPath: string;
    };
    const calls: Array<{ method: string; path: string; body?: unknown; headers?: unknown }> = [];
    const waits: Array<{
      root: string;
      signal?: AbortSignal;
      resolve: (value: Envelope<OpenResult>) => void;
      reject: (reason: unknown) => void;
    }> = [];

    function envelopeFor(root: string): Envelope<OpenResult> {
      const workspaceId = `mock-${root.split('/').at(-1)}`;
      return {
        ok: true,
        data: {
          workspaceId,
          root,
          snapshot: {
            workspaceId,
            root,
            packages: [],
            launchFiles: [],
            parameterFiles: [],
            paramSources: [],
            diagnostics: [],
            scannedAt: '2026-12-01T00:00:00Z',
          },
          recent: [{ workspaceId, root, label: workspaceId, lastOpenedAt: '2026-12-01T00:00:00Z' }],
          sidecarPath: `/tmp/${workspaceId}.rosui`,
        },
      };
    }

    const globals = window as unknown as {
      __rosuiWorkspaceCalls: typeof calls;
      __rosuiWorkspaceTest: {
        count(): number;
        settle(index: number): void;
        roots(): string[];
        signals(): (AbortSignal | undefined)[];
      };
      __rosuiWorkspaceTransport: {
        calls: typeof calls;
        request<T>(
          method: string,
          path: string,
          body?: unknown,
          options?: { signal?: AbortSignal },
        ): Promise<Envelope<T>>;
      };
    };
    globals.__rosuiWorkspaceCalls = calls;

    globals.__rosuiWorkspaceTransport = {
      calls,
      request<T>(
        method: string,
        path: string,
        body?: unknown,
        options?: { signal?: AbortSignal },
      ): Promise<Envelope<T>> {
        calls.push({
          method,
          path,
          body,
          headers: { 'X-Rosui-Token': 'host-secret' },
        });
        if (method === 'GET' && path === '/api/workspace/recent') {
          return Promise.resolve({
            ok: true,
            data: {
              workspaces: [
                {
                  workspaceId: 'mock-nav2027_ws',
                  root: NAV_ROOT,
                  label: 'nav2027_ws',
                  lastOpenedAt: '2026-12-01T00:00:00Z',
                },
              ],
              configPath: '/tmp/workspaces.json',
            },
          } as Envelope<T>);
        }
        if (method === 'POST' && path === '/api/workspace/open') {
          const root =
            body !== null && typeof body === 'object' && 'root' in body ? String(body.root) : '';
          return new Promise<Envelope<T>>((resolve, reject) => {
            waits.push({
              root,
              signal: options?.signal,
              resolve: (value) => resolve(value as Envelope<T>),
              reject,
            });
          });
        }
        if (method === 'POST' && path === '/api/vscode/open') {
          return Promise.resolve({
            ok: true,
            data: {
              path: '/tmp/ws/a.yaml',
              line: 1,
              column: 1,
              dryRun: true,
              command: ['code', '-g', '/tmp/ws/a.yaml:1:1'],
              displayCommand: 'code -g /tmp/ws/a.yaml:1:1',
              opened: false,
            },
          } as Envelope<T>);
        }
        return Promise.resolve({ ok: false, error: { code: 'BAD_REQUEST', message: `unsupported ${path}` } });
      },
    };
    globals.__rosuiWorkspaceTest = {
      count: () => waits.length,
      roots: () => waits.map((wait) => wait.root),
      signals: () => waits.map((wait) => wait.signal),
      settle: (index) => {
        const wait = waits[index];
        if (!wait) throw new Error(`missing wait ${index}`);
        wait.resolve(envelopeFor(wait.root) as Envelope<never>);
      },
    };
  });
}

test.describe('M6 workspace root switching race', () => {
  test('uses the new root and ignores a stale slow response', async ({ page }) => {
    await installControlledTransport(page);
    await page.goto('/');
    await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', {
      timeout: 20_000,
    });

    const probe = await page.evaluate(async () => {
      const test = (
        window as unknown as {
          __rosuiWorkspaceTest: {
            count(): number;
            settle(index: number): void;
            roots(): string[];
            signals(): (AbortSignal | undefined)[];
          };
        }
      ).__rosuiWorkspaceTest;
      const flush = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));
      while (test.count() === 0) await flush();
      const roots = document.querySelectorAll<HTMLElement>('[data-testid="workspace-root"]');
      const adaptive = roots[1];
      if (!adaptive) throw new Error('missing adaptive root');
      adaptive.click();
      while (test.count() < 2) await flush();
      test.settle(1);
      while (
        document.querySelector('[data-testid="workspace-scan-status"]')?.getAttribute('data-state') !==
        'ready'
      ) {
        await flush();
      }
      const detailAfterFast = document.querySelector('[data-testid="status-workspace-detail"]')?.textContent ?? '';
      test.settle(0);
      await flush();
      await flush();
      return {
        roots: test.roots(),
        firstSignalAborted: test.signals()[0]?.aborted ?? false,
        secondSignalAborted: test.signals()[1]?.aborted ?? false,
        rootText: document.querySelector('[data-testid="workspace-root"]')?.textContent ?? '',
        detailAfterFast,
        detailAfterStale:
          document.querySelector('[data-testid="status-workspace-detail"]')?.textContent ?? '',
        current:
          document.querySelector('[data-testid="workspace-root"][aria-current="page"]')?.textContent ?? '',
      };
    });

    expect(probe.roots).toEqual([NAV_ROOT, LIO_ROOT]);
    await expect
      .poll(() => page.locator('[data-testid="workspace-recent-item"]').count())
      .toBeGreaterThan(0);
    expect(probe.firstSignalAborted).toBe(true);
    expect(probe.secondSignalAborted).toBe(false);
    expect(probe.rootText).not.toContain(NAV_ROOT);
    const calls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rosuiWorkspaceCalls: Array<{ method: string; path: string; body?: unknown; headers?: unknown }>;
          }
        ).__rosuiWorkspaceCalls,
    );
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/api/workspace/open',
      body: { root: NAV_ROOT },
      headers: { 'X-Rosui-Token': 'host-secret' },
    });
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/api/workspace/open',
      body: { root: LIO_ROOT },
      headers: { 'X-Rosui-Token': 'host-secret' },
    });
    expect(probe.detailAfterFast).toContain('mock-adaptive_lio_ws');
    expect(probe.detailAfterStale).toContain('mock-adaptive_lio_ws');
    expect(probe.current).toContain('adaptive_lio_ws');
  });
});
