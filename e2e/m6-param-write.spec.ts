import { expect, test, type Page } from '@playwright/test';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { M2Client } from '../apps/web/src/services/m2Client';
import type { M2Settings } from '../apps/web/src/settings';
import { ParamWriteDialog } from '../apps/web/src/paramWrite';
import { ParamSourceRef } from '../apps/web/src/paramNodes';

/**
 * M6 S3 写回 UI 契约（只写不跑；5180/9090 留给统一 gate）。
 * 用真实组件 + 真实 M2Client 路由映射，验证预览/逐项确认/门禁/失败不改文件提示。
 */

interface AgentCall {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

interface Harness {
  calls(): AgentCall[];
  setSettings(settings: M2Settings): void;
  setError(error?: { code: string; message: string }): void;
  close(): void;
}

async function mountDialog(page: Page, settings: M2Settings): Promise<Harness> {
  await page.goto('/');
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'param-write-e2e-host';
    document.body.appendChild(host);
    (window as unknown as { __paramWriteCalls: unknown[] }).__paramWriteCalls = [];
  });

  await page.evaluate(async (initialSettings) => {
    const [react, reactDom, m2, settingsMod, dialogMod, nodeMod] = await Promise.all([
      import('/node_modules/.vite/deps/react.js'),
      import('/node_modules/.vite/deps/react-dom_client.js'),
      import('/src/services/m2Client.ts'),
      import('/src/settings/store.ts'),
      import('/src/paramWrite/index.ts'),
      import('/src/paramNodes/index.ts'),
    ]);
    const calls: unknown[] = (window as unknown as { __paramWriteCalls: unknown[] }).__paramWriteCalls;
    const bridge = window as unknown as {
      __paramWriteNextError?: { code: string; message: string };
    };
    const transport = {
      request: async (method: string, path: string, body?: unknown) => {
        calls.push({ method, path, body });
        if (bridge.__paramWriteNextError) {
          const error = bridge.__paramWriteNextError;
          delete bridge.__paramWriteNextError;
          return { ok: false, error };
        }
        if (path === '/api/param/write/preview') {
          return {
            ok: true,
            data: {
              protocol: 2,
              sourceId: (body as { sourceId: string }).sourceId,
              keyPath: (body as { keyPath: string }).keyPath,
              line: 12,
              column: 3,
              before: 'nav:\n  max_speed: 1.2\n',
              after: 'nav:\n  max_speed: 3.5\n',
              unifiedDiff: [
                '--- config/params.yaml',
                '+++ config/params.yaml',
                '@@ -10,3 +10,3 @@',
                ' nav:',
                '-  max_speed: 1.2',
                '+  max_speed: 3.5',
              ].join('\n'),
              wouldWrite: true,
            },
          };
        }
        if (path === '/api/param/write') {
          return {
            ok: true,
            data: {
              protocol: 2,
              sourceId: (body as { sourceId: string }).sourceId,
              rewrittenPath: '/workspace/config/params.yaml',
              backupPath: '/workspace/.rosui/backups/params.yaml.bak',
              bytesWritten: 24,
              wouldWrite: !(body as { dryRun?: boolean }).dryRun,
            },
          };
        }
        return { ok: false, error: { code: 'NOT_FOUND', message: path } };
      },
    };
    const client = (m2 as { createM2Client: (t: typeof transport) => M2Client }).createM2Client(transport);
    const source = new (nodeMod as { ParamSourceRef: typeof ParamSourceRef }).ParamSourceRef({
      sourceId: 'src-1',
      filePath: '/workspace/config/params.yaml',
      relativePath: 'config/params.yaml',
      line: 12,
      column: 3,
      keyPath: 'nav.max_speed',
      valueType: 'double',
      value: 1.2,
    });
    const host = document.getElementById('param-write-e2e-host')!;
    const dom = reactDom as {
      default?: { createRoot: (node: HTMLElement) => { render(node: unknown): void; unmount(): void } };
      createRoot?: (node: HTMLElement) => { render(node: unknown): void; unmount(): void };
    };
    const createRootFn = dom.default?.createRoot ?? dom.createRoot;
    if (!createRootFn) throw new Error('react-dom createRoot missing');
    const root = createRootFn(host);
    const ReactNs = react as {
      default?: { createElement: typeof createElement };
      createElement?: typeof createElement;
    };
    const createElementFn = ReactNs.default?.createElement ?? ReactNs.createElement;
    if (!createElementFn) throw new Error('react createElement missing');
    const Dialog = (dialogMod as { ParamWriteDialog: typeof ParamWriteDialog }).ParamWriteDialog;
    let currentSettings = initialSettings;
    const render = () => {
      root.render(
        createElementFn(Dialog, {
          open: true,
          source: { source, expectedValue: 1.2, newValue: 2.5 },
          settings: currentSettings,
          client,
          onClose: () => undefined,
          openInVscode: (request: unknown) => calls.push({ method: 'VSCODE', path: '/api/vscode/open', body: request as Record<string, unknown> }),
        }),
      );
    };
    render();
    (window as unknown as { __paramWriteRender: (s: M2Settings) => void }).__paramWriteRender = (next) => {
      currentSettings = next;
      render();
    };
    void settingsMod;
    (window as unknown as { __paramWriteHarnessReady: boolean }).__paramWriteHarnessReady = true;
  }, settings);
  await page.waitForFunction(
    () => (window as unknown as { __paramWriteHarnessReady?: boolean }).__paramWriteHarnessReady === true,
  );
  await expect(page.getByTestId('param-write-dialog')).toBeVisible();

  return {
    calls: () => page.evaluate(() => (window as unknown as { __paramWriteCalls: AgentCall[] }).__paramWriteCalls),
    setSettings: (next) => page.evaluate((s) => (window as unknown as { __paramWriteRender: (v: M2Settings) => void }).__paramWriteRender(s), next),
    setError: (error) => page.evaluate((value) => {
      const bridge = window as unknown as { __paramWriteNextError?: { code: string; message: string } };
      if (value) bridge.__paramWriteNextError = value;
      else delete bridge.__paramWriteNextError;
    }, error),
    close: () => page.evaluate(() => {
      const el = document.getElementById('param-write-e2e-host');
      if (el) el.remove();
    }),
  };
}

const settings: M2Settings = {
  allowProductionWrite: true,
  vscodeDryRun: true,
  watcherEnabled: false,
  watcherIntervalMs: 1000,
  executionDryRun: true,
};

test('S3 预览只发 preview；逐项确认后才发 dryRun:false 写回', async ({ page }) => {
  const harness = await mountDialog(page, settings);
  await page.getByTestId('param-write-new-value').fill('3.5');
  await page.getByTestId('param-write-preview').click();
  await expect(page.getByTestId('param-write-diff')).toContainText('+  max_speed: 3.5');
  await expect(page.getByTestId('param-write-after')).toContainText('3.5');
  expect(await harness.calls()).toEqual([
    {
      method: 'POST',
      path: '/api/param/write/preview',
      body: {
        sourceId: 'src-1',
        filePath: '/workspace/config/params.yaml',
        keyPath: 'nav.max_speed',
        expectedValue: 1.2,
        newValue: 3.5,
      },
    },
  ]);

  await expect(page.getByTestId('param-write-apply')).toBeDisabled();
  expect(await harness.calls()).toHaveLength(1);

  await page.getByTestId('param-write-confirm').check();
  await page.getByTestId('param-write-apply').click();
  await expect(page.getByTestId('param-write-status')).toHaveText('已写回');
  const calls = await harness.calls();
  expect(calls.at(-1)).toEqual({
    method: 'POST',
    path: '/api/param/write',
    body: {
      sourceId: 'src-1',
      filePath: '/workspace/config/params.yaml',
      keyPath: 'nav.max_speed',
      expectedValue: 1.2,
      newValue: 3.5,
      dryRun: false,
      allowWrite: true,
    },
  });
  harness.close();
});

test('S3 内容 stale 导致 BAD_REQUEST 时显示错误且文件未改动', async ({ page }) => {
  const harness = await mountDialog(page, settings);
  await harness.setError({
    code: 'BAD_REQUEST',
    message: 'expectedValue does not match the current YAML value',
  });
  await page.getByTestId('param-write-preview').click();
  await expect(page.getByTestId('param-write-item-error')).toContainText('expectedValue');
  await expect(page.getByTestId('param-write-file-unchanged')).toContainText('文件未改动');
  expect((await harness.calls()).filter((call) => call.path === '/api/param/write')).toHaveLength(0);
  harness.close();
});

test('S3 VSCode 按钮复用 openInVscode，dryRun 来自 settings.vscodeDryRun', async ({ page }) => {
  const harness = await mountDialog(page, { ...settings, vscodeDryRun: false });
  await page.getByTestId('param-write-open-vscode').click();
  expect(await harness.calls()).toContainEqual({
    method: 'VSCODE',
    path: '/api/vscode/open',
    body: { path: '/workspace/config/params.yaml', line: 1, column: 1, dryRun: false },
  });
  harness.close();
});
