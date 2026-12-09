import { expect, test, type Page } from '@playwright/test';

/**
 * M6 Phase 3 / AC-5/6/7 e2e（本任务只写 spec，不运行）。
 * 使用 App 默认内存 mock transport（无 __rosuiAgentTransport 注入），
 * 断言初始 5 节点/1 连线、参数树 3 层、驱动 dry-run、话题图 QoS/警告、代码行号。
 */

interface DevWindow {
  __rosui?: {
    editor: {
      getNodes: () => Array<{ id: string }>;
      getConnections?: () => unknown[];
    };
    addNodeKind?: (kind: string, x: number, y: number) => Promise<unknown>;
  };
  __rosuiWorkspaceCalls?: Array<{ method: string; path: string; body?: unknown }>;
}

async function ready(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 20_000,
  });
  // M3 驱动/话题扫描是 snapshot 成功后的异步请求；所有视图用例都等两者落定。
  await expect(page.getByTestId('workspace-scan-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 20_000,
  });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const calls = (window as unknown as DevWindow).__rosuiWorkspaceCalls ?? [];
          return [
            '/api/v3/drivers/scan',
            '/api/v3/topics/scan',
          ].every((path) => calls.some((call) => call.path === path));
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
}

async function addDynamicNode(page: Page, kind: string): Promise<void> {
  const before = await page.evaluate(
    () => (window as unknown as DevWindow).__rosui?.editor.getNodes().length ?? -1,
  );
  await page.evaluate(async (nodeKind) => {
    const api = (window as unknown as DevWindow).__rosui;
    if (!api?.addNodeKind) throw new Error('window.__rosui.addNodeKind 未挂载（DEV only）');
    await api.addNodeKind(nodeKind, 40, 40);
  }, kind);
  await expect
    .poll(
      () => page.evaluate(() => (window as unknown as DevWindow).__rosui?.editor.getNodes().length ?? -1),
      { timeout: 10_000 },
    )
    .toBe(before + 1);
}

test.describe('M6 Phase 3 views (AC-5/6/7, mock agent)', () => {
  test('初始 current-ir 仍为 5 节点/1 连线，新增三类节点不改变初始快照', async ({ page }) => {
    await ready(page);
    const currentIr = await page.locator('[data-testid="current-ir"]').textContent();
    expect(currentIr).not.toBeNull();
    const graph = JSON.parse(currentIr ?? '{}') as { nodes: unknown[]; edges: unknown[] };
    expect(graph.nodes).toHaveLength(5);
    expect(graph.edges).toHaveLength(1);

    await page.getByTestId('add-workspace-param').click();
    await page.getByTestId('add-workspace-driver').click();
    await page.getByTestId('add-workspace-topic').click();
    const nodes = await page.evaluate(
      () => (window as unknown as DevWindow).__rosui?.editor.getNodes().length ?? -1,
    );
    expect(nodes).toBe(8);
  });

  test('AC-5 参数树至少 3 层，group/row/toggle 可见', async ({ page }) => {
    await ready(page);
    await addDynamicNode(page, 'workspaceParam');
    const tree = page.getByTestId('param-tree').first();
    await expect(tree).toBeVisible();
    await expect(tree.getByTestId('param-tree-group').first()).toBeVisible();
    await expect(tree.getByTestId('param-tree-row').first()).toBeVisible();
    const depths = await tree.getByTestId('param-tree-group').evaluateAll((groups) =>
      groups.map((group) => Number(group.getAttribute('data-depth') ?? -1)),
    );
    expect(Math.max(...depths)).toBeGreaterThanOrEqual(2); // 根 group 的 children 构成第 3 层
    await expect(tree.getByTestId('param-tree-toggle').first()).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  test('AC-6 四个 driver-card，禁用态不参与启动，启动只走 dry-run plan', async ({ page }) => {
    await ready(page);
    await addDynamicNode(page, 'workspaceDriver');
    // core createNode 自动循环分配 drivers；四张卡片必须错开坐标，
    // 否则后加的 node-shell 覆盖前一张卡片的启动按钮，click 会被 interception。
    await page.evaluate(async () => {
      const api = (window as unknown as DevWindow).__rosui;
      if (!api?.addNodeKind) throw new Error('window.__rosui.addNodeKind 未挂载（DEV only）');
      const positions = [
        [320, 40],
        [600, 40],
        [880, 40],
      ] as const;
      for (const [x, y] of positions) await api.addNodeKind('workspaceDriver', x, y);
    });
    await expect.poll(() => page.getByTestId('driver-card').count()).toBe(4);
    await expect(page.getByTestId('driver-disabled')).toHaveCount(1);
    await expect(page.getByTestId('driver-start')).toHaveCount(3);

    const callsBefore = await page.evaluate(
      () => (window as unknown as DevWindow).__rosuiWorkspaceCalls ?? [],
    );
    await page.getByTestId('driver-start').first().click();
    await expect(page.getByTestId('ros-toast')).toContainText('dry-run argv: ros2 run');
    const callsAfter = await page.evaluate(
      () => (window as unknown as DevWindow).__rosuiWorkspaceCalls ?? [],
    );
    const newCalls = callsAfter.slice(callsBefore.length);
    expect(newCalls.some((call) => call.path === '/api/execution/plan')).toBe(true);
    expect(newCalls.some((call) => call.path === '/api/execution/start')).toBe(false);

    await page.getByTestId('driver-card').first().click();
    await expect(page.getByTestId('inspector-pane')).toBeVisible();
    for (const testId of [
      'inspector-driver-command',
      'inspector-driver-cwd',
      'inspector-driver-env',
      'inspector-driver-log',
    ]) {
      await expect(page.getByTestId(testId)).toBeVisible();
    }
    await expect(page.getByTestId('inspector-driver-command-output')).toContainText('ros2 run');
  });

  test('AC-7 Topic Graph 三个话题、QoS 四元组与不兼容 warning', async ({ page }) => {
    await ready(page);
    await page.getByTestId('editor-tab-topic').click();
    await expect(page.getByTestId('editor-pane-topic')).toBeVisible();
    await expect(page.getByTestId('topic-graph')).toBeVisible();
    await expect(page.getByTestId('topic-graph-topic')).toHaveCount(3);
    await expect(page.getByTestId('topic-graph-edge')).toHaveCount(3);
    await expect(page.getByTestId('topic-qos')).toHaveCount(4);
    await expect(page.getByTestId('topic-qos').first()).toContainText('reliable');
    // 初始只选中首个兼容话题：列表里 1 条 warning。点不兼容项后详情再出现 1 条。
    await expect(page.getByTestId('topic-warning')).toHaveCount(1);
    await page.locator('[data-testid="topic-graph-topic"][data-compatible="false"]').click();
    await expect(page.getByTestId('topic-warning')).toHaveCount(2);
    await expect(page.getByTestId('topic-warning').last()).toContainText('QoS 不兼容');
  });

  test('连续点击 +Topic 三次得到三个互不相同的 topic-node', async ({ page }) => {
    await ready(page);
    for (let index = 0; index < 3; index += 1) {
      await page.getByTestId('add-workspace-topic').click();
      await expect
        .poll(() => page.getByTestId('topic-node').count(), { timeout: 10_000 })
        .toBe(index + 1);
    }
    const names = await page.getByTestId('topic-node').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-name') ?? ''),
    );
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
  });

  test('畸形 .rosui.json 降级为空卡片且无 uncaught error', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await ready(page);
    await page.getByTestId('add-workspace-driver').click();
    await expect(page.getByTestId('driver-card').first()).toBeVisible();
    await page.getByTestId('add-workspace-topic').click();
    await expect(page.getByTestId('topic-node').first()).toBeVisible();

    const malformed = JSON.stringify({
      version: 1,
      nodes: [
        {
          id: 'bad-driver',
          type: 'WorkspaceDriver',
          position: { x: 20, y: 20 },
          params: {
            driver: {
              node: 'bad-driver',
              param: 'driver',
              valueType: 'string',
              mode: 'static',
              widget: 'json',
              value: JSON.stringify({ kind: 'driver', driver: { id: 'd' } }),
            },
          },
        },
        {
          id: 'bad-topic',
          type: 'WorkspaceTopic',
          position: { x: 300, y: 20 },
          params: {
            topic: {
              node: 'bad-topic',
              param: 'topic',
              valueType: 'string',
              mode: 'static',
              widget: 'json',
              value: JSON.stringify({ kind: 'topic', topic: { name: '/t' } }),
            },
          },
        },
      ],
      edges: [],
    });
    await page.getByTestId('load-graph-input').setInputFiles({
      name: 'malformed.rosui.json',
      mimeType: 'application/json',
      buffer: Buffer.from(malformed),
    });
    await expect(page.getByTestId('current-ir')).toContainText('bad-driver');
    await expect(page.getByTestId('node').filter({ hasText: 'WorkspaceDriver' })).toHaveCount(1);
    await expect(page.getByTestId('node').filter({ hasText: 'WorkspaceTopic' })).toHaveCount(1);
    await expect(page.getByTestId('driver-card').first()).toBeVisible();
    await expect(page.getByTestId('topic-node').first()).toBeVisible();
    await expect(page.getByTestId('driver-name').first()).not.toBeEmpty();
    await expect(page.getByTestId('topic-name').first()).not.toBeEmpty();
    expect(errors).toEqual([]);
  });

  test('Code Tab 只读展示行号与文本，来自 snapshot launch/param 文件', async ({ page }) => {
    await ready(page);
    await page.getByTestId('editor-tab-code').click();
    await expect(page.getByTestId('editor-pane-code')).toBeVisible();
    await expect(page.getByTestId('code-file-select')).toBeVisible();
    // readFile 是异步请求：空 text 也会先挂载一个空 code-line，
    // 必须等首个行号真的填上行号文本，而不是只等节点可见。
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            document.querySelector('[data-testid="code-line-number"]')?.textContent?.trim() ?? '',
          ),
        { timeout: 10_000 },
      )
      .toMatch(/^\d+$/);
    await expect(page.getByTestId('code-content')).toContainText('gain');
    await page.getByTestId('code-file-select').selectOption({ label: 'config/params.yaml' });
    await expect(page.getByTestId('code-content')).toContainText('gain');
  });
});
