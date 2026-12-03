import { expect, test } from '@playwright/test';

/**
 * M6 Phase2-M1 生产接线断言（只写不跑；5180/9090 留给 gate）。
 * 覆盖真实 App 注册的 setParamNodeOpenVscode 回调：ParamValue 按钮/双击
 * 必须经当前 workspace 的 AgentClient 发出 /api/vscode/open dry-run 请求。
 */
const fixture = new URL('./fixtures/param-nodes/param-graph.json', import.meta.url);

interface AgentCall {
  method: string;
  path: string;
  body?: { path?: string; line?: number; column?: number; dryRun?: boolean };
}

test('ParamValue 打开按钮走 App 生产接线，经 AgentClient dry-run 调用', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await page.getByTestId('load-graph-input').setInputFiles(fixture.pathname);
  await expect(page.getByTestId('param-value-panel')).toBeVisible({ timeout: 10_000 });

  await page.getByTestId('param-open-vscode').click();
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          ((window as unknown as { __rosuiWorkspaceCalls?: AgentCall[] }).__rosuiWorkspaceCalls ?? []).filter(
            (call) =>
              call.method === 'POST' &&
              call.path === '/api/vscode/open' &&
              call.body?.path === '/workspace/config/params.yaml' &&
              call.body?.line === 12 &&
              call.body?.column === 3,
          ).length,
        ),
      { timeout: 5_000 },
    )
    .toBeGreaterThan(0);
});

test('ParamValue 双击同样走 AgentClient，且默认 dry-run（不显式设 dryRun=false）', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await page.getByTestId('load-graph-input').setInputFiles(fixture.pathname);
  await expect(page.getByTestId('param-value-panel')).toBeVisible({ timeout: 10_000 });

  const before = await page.evaluate(
    () => (window as unknown as { __rosuiWorkspaceCalls?: AgentCall[] }).__rosuiWorkspaceCalls?.length ?? 0,
  );
  await page.getByTestId('param-value-panel').dblclick();
  await expect
    .poll(
      () =>
        page.evaluate(
          (offset) =>
            ((window as unknown as { __rosuiWorkspaceCalls?: AgentCall[] }).__rosuiWorkspaceCalls ?? []).slice(offset),
          before,
        ),
      { timeout: 5_000 },
    )
    .toContainEqual({
      method: 'POST',
      path: '/api/vscode/open',
      body: {
        path: '/workspace/config/params.yaml',
        line: 12,
        column: 3,
      },
    });
});
