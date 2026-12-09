import { expect, test } from '@playwright/test';

/**
 * S5 run panel E2E. These specs run in the default suite.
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

  test('visualizer offers None and previews an empty argv', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('run-template').selectOption('visualizer');
    await expect(page.getByTestId('run-visualizer')).toContainText('None');
    await page.getByTestId('run-visualizer').selectOption('none');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-argv')).toBeEmpty();
    await expect(page.getByTestId('run-warnings')).toContainText('none');
    const calls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rosuiM2Calls?: { method: string; path: string; body?: unknown }[];
          }
        ).__rosuiM2Calls ?? [],
    );
    expect(calls.some((call) => call.path === '/api/execution/plan')).toBe(true);
  });

  test('visualizer rviz and gazebo previews plan argv', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('run-template').selectOption('visualizer');
    await page.getByTestId('run-visualizer').selectOption('rviz');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-argv')).toHaveAttribute('data-argv', 'rviz2');
    await expect(page.getByTestId('run-argv')).toContainText('rviz2');

    await page.getByTestId('run-visualizer').selectOption('gazebo');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-argv')).toHaveAttribute('data-argv', 'gazebo');
    await expect(page.getByTestId('run-argv')).toContainText('gazebo');
  });

  test('toolbar-run focuses and reveals the run panel', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('run-panel')).toBeAttached();
    await page.getByTestId('toolbar-run').click();
    await expect(page.getByTestId('run-panel')).toBeVisible();
    const focused = await page.evaluate(() => document.activeElement?.contains(
      document.querySelector('[data-testid="run-panel"]'),
    ) ?? false);
    expect(focused).toBe(true);
  });

  test('polled execution logs render lines and stop records exitCode', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-phase')).toHaveText('running');
    await expect(page.getByTestId('run-log')).toBeVisible();
    await expect(page.getByTestId('run-log-line').first()).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('run-log-line').first()).toContainText('mock:');
    await page.getByTestId('run-stop').click();
    await expect(page.getByTestId('run-phase')).toHaveText('idle');
    await expect(page.getByTestId('run-log')).toHaveAttribute('data-exit-code', '0');
    await expect(page.getByTestId('run-log')).toContainText('exitCode=0');
    const calls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rosuiM2Calls?: { method: string; path: string; body?: unknown }[];
          }
        ).__rosuiM2Calls ?? [],
    );
    expect(calls.filter((call) => call.path === '/api/execution/logs').length).toBeGreaterThan(0);
  });

  test('one-shot truncated log flag surfaces the run-log-truncated notice', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-phase')).toHaveText('running');

    await page.evaluate(() => {
      const bridge = window as unknown as { __rosuiM2NextTruncated?: boolean };
      bridge.__rosuiM2NextTruncated = true;
    });
    await expect(page.getByTestId('run-log-truncated')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('run-log-truncated')).toContainText('日志已截断，仅保留最近部分');
    await page.getByTestId('run-stop').click();
    await expect(page.getByTestId('run-log-truncated')).toBeVisible();
  });

  test('600-line burst renders at most 500 log lines with the display-limit notice', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await page.evaluate(() => {
      const bridge = window as unknown as { __rosuiM2LogBurst?: number };
      bridge.__rosuiM2LogBurst = 600;
    });
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-log-line').first()).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('run-log-line')).toHaveCount(500, { timeout: 5_000 });
    await expect(page.getByTestId('run-log-line-seq').first()).toHaveText('101');
    await expect(page.getByTestId('run-log-line-seq').last()).toHaveText('600');
    await expect(page.getByTestId('run-log-limit')).toBeVisible();
    const count = await page.getByTestId('run-log-line').count();
    expect(count).toBeLessThanOrEqual(500);
    await page.evaluate(() => {
      delete (window as unknown as { __rosuiM2LogBurst?: number }).__rosuiM2LogBurst;
    });
  });

  test('2100-line burst reports persistent ring-buffer truncation', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await page.evaluate(() => {
      const bridge = window as unknown as { __rosuiM2LogBurst?: number };
      bridge.__rosuiM2LogBurst = 2100;
    });
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-log-truncated')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('run-log-line')).toHaveCount(500, { timeout: 5_000 });
    // ring buffer 保留 seq 101..2100；UI 再截到最近 500 行 => 1601..2100。
    await expect(page.getByTestId('run-log-line-seq').first()).toHaveText('1601');
    await expect(page.getByTestId('run-log-line-seq').last()).toHaveText('2100');
    await expect(page.getByTestId('run-log-limit')).toBeVisible();
    await page.evaluate(() => {
      delete (window as unknown as { __rosuiM2LogBurst?: number }).__rosuiM2LogBurst;
    });
  });

  test('scrolling to top stops auto-follow until the container returns to bottom', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await page.evaluate(() => {
      const bridge = window as unknown as { __rosuiM2LogBurst?: number };
      bridge.__rosuiM2LogBurst = 600;
    });
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-log-line')).toHaveCount(500, { timeout: 5_000 });

    const log = page.getByTestId('run-log');
    await log.evaluate((element) => { element.scrollTop = 0; });
    await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBe(0);
    const beforeTop = await log.evaluate((element) => element.scrollTop);
    await expect(page.getByTestId('run-log-line').first()).toContainText('mock: burst line 101', { timeout: 5_000 });
    expect(await log.evaluate((element) => element.scrollTop)).toBe(beforeTop);

    await log.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect.poll(() => log.evaluate((element) => {
      return element.scrollHeight - element.scrollTop - element.clientHeight <= 40;
    })).toBe(true);
    const beforeFollow = await log.evaluate((element) => ({
      scrollTop: element.scrollTop,
      scrollHeight: element.scrollHeight,
    }));
    await expect.poll(() => log.evaluate((element) => element.scrollHeight > 0
      && element.scrollHeight - element.scrollTop - element.clientHeight <= 40
      && (element.scrollTop > 0 || element.scrollHeight === beforeFollow.scrollHeight)
    )).toBe(true);
    const afterFollow = await log.evaluate((element) => ({
      scrollTop: element.scrollTop,
      scrollHeight: element.scrollHeight,
    }));
    expect(afterFollow.scrollHeight).toBeGreaterThanOrEqual(beforeFollow.scrollHeight);
    await page.evaluate(() => {
      delete (window as unknown as { __rosuiM2LogBurst?: number }).__rosuiM2LogBurst;
    });
  });

  test('starting a new process follows its first log even after scrolling up on the previous one', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('settings-execution-dry-run').uncheck();
    await page.evaluate(() => {
      const bridge = window as unknown as { __rosuiM2LogBurst?: number };
      bridge.__rosuiM2LogBurst = 600;
    });
    await page.getByTestId('run-template').selectOption('build');
    await page.getByTestId('run-plan').click();
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-log-line')).toHaveCount(500, { timeout: 5_000 });
    const log = page.getByTestId('run-log');
    await log.evaluate((element) => { element.scrollTop = 0; });

    await page.getByTestId('run-stop').click();
    await expect(page.getByTestId('run-phase')).toHaveText('idle');
    await page.getByTestId('run-plan').click();
    await expect(page.getByTestId('run-phase')).toHaveText('planned');
    await page.getByTestId('run-execute').click();
    await page.getByTestId('run-confirm-accept').click();
    await expect(page.getByTestId('run-process-id')).toHaveText('mock-process-2');
    await expect.poll(() => log.evaluate((element) => {
      return element.scrollHeight - element.scrollTop - element.clientHeight <= 40;
    }), { timeout: 5_000 }).toBe(true);
    await page.evaluate(() => {
      delete (window as unknown as { __rosuiM2LogBurst?: number }).__rosuiM2LogBurst;
    });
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
