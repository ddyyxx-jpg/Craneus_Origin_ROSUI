import { expect, test } from '@playwright/test';

/**
 * S5 run panel E2E. Kept as a write-only artifact for this phase: the M2 lead
 * freezes the shared dev port, so these specs must not be executed here.
 */
test.describe('M6 Phase 2-M2 execution run panel', () => {
  test('dry-run plan previews argv without starting a process', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('run-panel')).toBeVisible();
    await expect(page.getByTestId('run-dry-run-state')).toHaveAttribute('data-dry-run', 'true');
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-phase')).toHaveText('planned');
    await expect(page.getByTestId('run-argv')).toContainText('colcon build --base-paths');
    await expect(page.getByTestId('run-process-id')).toBeEmpty();
    const calls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rosuiM2Calls?: { method: string; path: string; body?: unknown }[];
          }
        ).__rosuiM2Calls ?? [],
    );
    expect(calls.some((call) => call.path === '/api/execution/plan')).toBe(true);
    expect(calls.some((call) => call.path === '/api/execution/start')).toBe(false);
  });

  test('real execution requires settings opt-out and explicit confirmation', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('run-panel')).toBeVisible();
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await expect(page.getByTestId('run-dry-run-state')).toHaveAttribute('data-dry-run', 'false');
    await page.getByTestId('run-template').selectOption('launch');
    await page.getByTestId('run-package').fill('demo_pkg');
    await page.getByTestId('run-launch-file').fill('launch/demo.launch.py');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-argv')).toContainText('ros2 launch demo_pkg launch/demo.launch.py');
    await page.getByTestId('run-execute').click();
    await expect(page.getByTestId('run-confirm')).toBeVisible();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-phase')).toHaveText('running');
    await expect(page.getByTestId('run-process-id')).not.toBeEmpty();
    await page.getByTestId('run-stop').click();
    await expect(page.getByTestId('run-phase')).toHaveText('idle');
    await expect(page.getByTestId('run-output')).toContainText('stopped');
  });

  test('WRITE_DISABLED denial surfaces in the error region', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-phase')).toHaveText('planned');
    await page.evaluate(() => {
      const bridge = window as unknown as {
        __rosuiM2NextError?: { code: string; message: string };
      };
      bridge.__rosuiM2NextError = { code: 'WRITE_DISABLED', message: 'write disabled' };
    });
    await page.getByTestId('run-execute').click();
    await expect(page.getByTestId('run-error')).toHaveAttribute('data-code', 'WRITE_DISABLED');
    await expect(page.getByTestId('run-error')).toContainText('WRITE_DISABLED');
  });
});
