import { expect, test } from '@playwright/test';

async function ready(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 20_000,
  });
}

test.describe('M6 Phase 2-M1 workspace closed loop', () => {
  test('mock scan populates Explorer/BottomPanel without changing the initial graph', async ({ page }) => {
    await ready(page);
    await expect(page.getByTestId('workspace-root')).toHaveCount(3);
    await expect(page.getByTestId('workspace-root').nth(0)).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('workspace-scan-notice')).toContainText('Phase 2');
    await expect(page.getByTestId('workspace-scan-status')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('param-source-row')).toHaveCount(2);
    await expect(page.getByTestId('workspace-file-counts')).toContainText('launch 0 / params 1');
    await page.getByTestId('bottom-tab-diagnostics').click();
    await expect(page.getByTestId('workspace-diagnostic')).toHaveCount(1);
    const currentIr = await page.locator('[data-testid="current-ir"]').textContent();
    expect(currentIr).not.toBeNull();
    const graph = JSON.parse(currentIr ?? '{}') as { nodes: unknown[]; edges: unknown[] };
    expect(graph.nodes).toHaveLength(5);
    expect(graph.edges).toHaveLength(1);
  });

  test('switching workspace roots updates status and rescans', async ({ page }) => {
    await ready(page);
    const roots = page.getByTestId('workspace-root');
    await roots.nth(1).click();
    await expect(roots.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('status-workspace')).toContainText('adaptive_lio_ws');
    await expect(page.getByTestId('workspace-scan-status')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('param-source-row')).toHaveCount(2);
  });

  test('opening a param source records a dry-run VSCode request only', async ({ page }) => {
    await ready(page);
    await expect(page.getByTestId('param-source-open').first()).toBeVisible();
    await page.getByTestId('param-source-open').first().click();
    const calls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rosuiWorkspaceCalls?: { method: string; path: string; body?: unknown }[];
          }
        ).__rosuiWorkspaceCalls ?? [],
    );
    expect(
      calls.some(
        (call) =>
          call.method === 'POST' &&
          call.path === '/api/vscode/open' &&
          (call.body as { dryRun?: boolean } | undefined)?.dryRun !== false,
      ),
    ).toBe(true);
  });
});
