import { expect, test, type Page } from '@playwright/test';

async function ready(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 20_000,
  });
}

function readGraph(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const raw = document.querySelector('[data-testid="current-ir"]')?.textContent ?? '{}';
    return JSON.parse(raw) as {
      nodes: { type: string }[];
      edges: unknown[];
    };
  });
}

interface NodeIdsResult {
  ids: string[];
  count: number;
}

async function nodeIds(page: Page): Promise<NodeIdsResult> {
  return page.evaluate(() => {
    const handle = (
      window as unknown as { __rosui?: { editor: { getNodes: () => { id: string }[] } } }
    ).__rosui;
    if (!handle) throw new Error('window.__rosui 未挂载');
    const ids = handle.editor.getNodes().map((node) => node.id);
    return { ids, count: ids.length };
  });
}

interface NewNodeGeometry {
  nodeId: string;
  inside: boolean;
  centerVisible: boolean;
  overlap: string | null;
  rect: { left: number; top: number; right: number; bottom: number };
  canvas: { left: number; top: number; right: number; bottom: number };
  hitTag: string;
  hitClass: string;
}

/** 新增节点：id 差集取全量节点（不能用视觉选中集合），整框在画布内、不覆盖旧节点且中心可交互。 */
async function expectNewNodeVisible(page: Page, addTestId: string): Promise<string> {
  const before = await nodeIds(page);

  await page.getByTestId(addTestId).click();
  await expect
    .poll(() => nodeIds(page).then((result) => result.count), { timeout: 10_000 })
    .toBe(before.count + 1);

  const after = await nodeIds(page);
  const newIds = after.ids.filter((id) => !before.ids.includes(id));
  expect(newIds, `点击 ${addTestId} 后应恰好新增 1 个节点`).toHaveLength(1);
  const newId = newIds[0];
  if (!newId) throw new Error('新增节点 id 不存在');

  const geometry = await page.evaluate(
    ({ previousIds, newId }: { previousIds: string[]; newId: string }) => {
      const canvas = document.querySelector('.canvas');
      if (!canvas) throw new Error('.canvas 不存在');
      const canvasRect = canvas.getBoundingClientRect();
      const elements = Array.from(
        document.querySelectorAll<HTMLElement>('[data-node-id]'),
      ).filter((element) =>
        element.matches('[data-testid="node"], [data-testid="node-lod"], .node-shell'),
      );
      const node = elements.find((element) => element.getAttribute('data-node-id') === newId);
      const oldNodes = elements.filter(
        (element) => {
          const id = element.getAttribute('data-node-id');
          return id !== null && previousIds.includes(id);
        },
      );
      if (!node) throw new Error(`新增节点 ${newId} 未渲染`);
      const rect = node.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(centerX, centerY);
      const overlaps = oldNodes
        .map((element) => ({ id: element.getAttribute('data-node-id'), box: element.getBoundingClientRect() }))
        .filter(
          ({ box }) =>
            rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top,
        )
        .map(({ id }) => id);
      return {
        nodeId: newId,
        inside:
          rect.left >= canvasRect.left &&
          rect.top >= canvasRect.top &&
          rect.right <= canvasRect.right &&
          rect.bottom <= canvasRect.bottom,
        centerVisible: centerX >= canvasRect.left && centerX <= canvasRect.right && centerY >= canvasRect.top && centerY <= canvasRect.bottom,
        overlap: overlaps.length > 0 ? overlaps.join(',') : null,
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        canvas: {
          left: canvasRect.left,
          top: canvasRect.top,
          right: canvasRect.right,
          bottom: canvasRect.bottom,
        },
        hitIsNode: Boolean(hit && (node.contains(hit) || hit.contains(node))),
        hitTag: hit?.tagName ?? '',
        hitClass: hit instanceof Element ? String(hit.className) : '',
      } satisfies NewNodeGeometry;
    },
    { previousIds: before.ids, newId },
  );

  expect(geometry.inside, `node rect ${JSON.stringify(geometry.rect)} outside ${JSON.stringify(geometry.canvas)}`).toBe(true);
  expect(geometry.centerVisible, `node center outside canvas: ${JSON.stringify(geometry.rect)}`).toBe(true);
  expect(geometry.overlap, `节点 ${geometry.nodeId} 覆盖了已有节点 ${geometry.overlap ?? ''}`).toBeNull();
  expect(
    geometry.hitIsNode,
    `center hit ${geometry.hitTag}.${geometry.hitClass}, expected node ${geometry.nodeId}`,
  ).toBe(true);
  return newId;
}

test('1280×720 四类新增节点完整可见且不覆盖旧节点', async ({ page }) => {
  await ready(page);
  await expect(page.locator('[data-testid="node"]')).toHaveCount(5);

  const created: string[] = [];
  for (const testId of ['add-gain', 'add-pose', 'add-inspector', 'add-script']) {
    created.push(await expectNewNodeVisible(page, testId));
  }

  await expect(page.getByTestId('editor-tab-graph')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('editor-tab-ir').click();
  await expect(page.getByTestId('editor-tab-ir')).toHaveAttribute('aria-selected', 'true');
  const graph = await readGraph(page);
  expect(graph.nodes).toHaveLength(9);
  await page.getByTestId('editor-tab-graph').click();
  await expect(page.getByTestId('editor-tab-graph')).toHaveAttribute('aria-selected', 'true');
  for (const id of created) {
    const node = page.locator(`[data-testid="node"][data-node-id="${id}"]`);
    await expect(node).toHaveCount(1);
    await expect(node.locator('.title')).toHaveText(/Gain|Pose|Inspector|Script/);
    const box = await node.boundingBox();
    expect(box, `节点 ${id} 切换 tab 后应有可交互尺寸`).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);
  }
  expect((await nodeIds(page)).count).toBe(9);
  expect(new Set(created).size).toBe(4);
});

test.describe('M6 Phase 1 UI Shell', () => {
  test('五个面板区域存在，初始图仍是 5 节点 / 1 连线', async ({ page }) => {
    await ready(page);
    for (const id of [
      'app-shell',
      'workspace-explorer',
      'editor-tabs',
      'param-browser',
      'bottom-panel',
      'status-bar',
    ]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    await expect(page.getByTestId('workspace-scan-notice')).toContainText('Phase 2');
    await expect(page.getByTestId('bottom-panel')).toBeInViewport();
    await expect(page.getByTestId('status-bar')).toBeInViewport();
    const graph = await readGraph(page);
    expect(graph.nodes).toHaveLength(5);
    expect(graph.edges).toHaveLength(1);
    await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready');
  });

  test('EditorTabs / BottomPanel 可切换；工作区 active 状态可切换', async ({ page }) => {
    await ready(page);
    await expect(page.getByTestId('editor-tab-graph')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('editor-tab-graph').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('editor-tab-ir')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('editor-ir-note')).toContainText('右侧 Inspector');
    await expect(page.getByTestId('current-ir')).toBeVisible();
    await page.getByTestId('editor-tab-graph').click();
    await expect(page.getByTestId('editor-tab-graph')).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('bottom-tab-problems').click();
    await expect(page.getByTestId('bottom-tab-problems')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('bottom-panel-content')).toContainText('暂无诊断');

    const roots = page.getByTestId('workspace-root');
    await expect(roots).toHaveCount(3);
    await expect(roots.nth(0)).toHaveAttribute('aria-current', 'page');
    await roots.nth(1).click();
    await expect(roots.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(roots.nth(0)).not.toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('status-workspace')).toContainText('adaptive_lio_ws');
  });

  test('既有 testid 在 shell 中仍可用', async ({ page }) => {
    await ready(page);
    for (const id of [
      'canvas-status',
      'gain-readout',
      'ros-url',
      'ros-connect',
      'ros-disconnect',
      'ros-status',
      'add-gain',
      'add-pose',
      'add-inspector',
      'add-script',
      'save-graph',
      'load-graph',
      'load-graph-input',
      'current-ir',
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(1);
    }
    await expect(page.getByTestId('canvas-status')).toBeVisible();
    await expect(page.getByTestId('current-ir')).toBeVisible();
    await expect(page.getByTestId('save-graph')).toBeEnabled();
  });
});
