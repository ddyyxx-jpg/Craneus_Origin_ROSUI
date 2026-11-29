import { expect, test } from '@playwright/test';

/**
 * M6 Phase 2-M1 参数节点闭环 gate：
 * - 手写 graph.json 加载 ParamValue/ParamGroup（sourceRef 藏于 ParamBinding.value，IR schema 不变）。
 * - 双击 / “在 VSCode 打开” 调用注入回调，断言 path/line/column。
 * - LOD placeholder/full 切换时 socket 中心偏移 ≤2px。
 * 注意：本 spec 只写不跑（5180/9090 留给 gate）。
 */

interface VscodeRequest {
  path: string;
  line: number;
  column: number;
}

interface ParamApi {
  setParamNodeOpenVscode: (callback: (request: VscodeRequest) => void) => () => void;
}

interface DevWindow {
  __rosui?: {
    editor: {
      getNodes: () => Array<{ id: string }>;
      getConnections?: () => unknown[];
    };
  };
  __paramApi?: ParamApi;
  __openParams?: VscodeRequest[];
  __rosuiUnsubscribeParamVscode?: () => void;
}

/** Vite DEV 直接注入 WS-D 的回调注册点，不依赖 App.tsx（本任务不可写）。 */
async function injectOpenVscode(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(async () => {
    const win = window as unknown as DevWindow;
    win.__openParams = [];
    const mod = (await import('/src/paramNodes/injection.ts')) as {
      setParamNodeOpenVscode: (callback: (request: VscodeRequest) => void) => () => void;
    };
    const unsubscribe = mod.setParamNodeOpenVscode((request) => {
      win.__openParams?.push(request);
    });
    win.__paramApi = { setParamNodeOpenVscode: mod.setParamNodeOpenVscode };
    win.__rosuiUnsubscribeParamVscode = unsubscribe;
  });
}

const fixture = new URL('./fixtures/param-nodes/param-graph.json', import.meta.url);
const TYPE_SIZES = { ParamValue: { width: 199, height: 199 }, ParamGroup: { width: 192, height: 139 } };

interface SocketGeometry {
  side: string;
  dx: number;
  dy: number;
  w: number;
  h: number;
}

interface NodeGeometry {
  nodeW: number;
  nodeH: number;
  sockets: SocketGeometry[];
}

const setZoom = async (page: import('@playwright/test').Page, zoom: number): Promise<void> => {
  await page.evaluate(async (value) => {
    const handle = (window as unknown as DevWindow).__rosui as unknown as {
      setZoom?: (zoom: number) => Promise<void>;
    };
    if (!handle?.setZoom) throw new Error('window.__rosui.setZoom 未挂载（DEV only）');
    await handle.setZoom(value);
  }, zoom);
};

test('初始画布仍为 5 节点/1 连线，参数节点只通过显式加载出现', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  const counts = await page.evaluate(() => {
    const api = (window as unknown as DevWindow).__rosui;
    return { nodes: api?.editor.getNodes().length ?? -1 };
  });
  expect(counts.nodes).toBe(5);
  const edges = await page.evaluate(
    () => (window as unknown as DevWindow).__rosui?.editor.getConnections?.()?.length ?? -1,
  );
  expect(edges).toBe(1);
  await expect(page.getByTestId('param-value-panel')).toHaveCount(0);
  await expect(page.getByTestId('param-group-panel')).toHaveCount(0);
});

test('加载含 ParamValue/ParamGroup 的 GraphIR，展示来源并注入 VSCode 回调', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await injectOpenVscode(page);
  await page.getByTestId('load-graph-input').setInputFiles(fixture.pathname);
  await expect
    .poll(
      () => page.evaluate(() => (window as unknown as DevWindow).__rosui?.editor.getNodes().length ?? -1),
      { timeout: 10_000 },
    )
    .toBe(2);

  await expect(page.getByTestId('param-value-panel')).toBeVisible();
  await expect(page.getByTestId('param-group-panel')).toBeVisible();
  const valuePanel = page.getByTestId('param-value-panel');
  await expect(valuePanel.getByTestId('param-source-file')).toHaveText('config/params.yaml');
  await expect(valuePanel.getByTestId('param-source-line')).toHaveText(':12:3');
  await expect(valuePanel.getByTestId('param-source-type')).toHaveText('double');
  await expect(valuePanel.getByTestId('param-source-path')).toHaveText('nav.max_speed');
  await expect(valuePanel.getByTestId('param-source-value')).toContainText('1.2');

  await valuePanel.getByTestId('param-open-vscode').click();
  const afterButton = await page.evaluate(() => (window as unknown as DevWindow).__openParams ?? []);
  expect(afterButton).toContainEqual({ path: '/workspace/config/params.yaml', line: 12, column: 3 });

  await page.getByTestId('param-value-panel').dblclick();
  const afterDoubleClick = await page.evaluate(() => (window as unknown as DevWindow).__openParams ?? []);
  expect(afterDoubleClick.length).toBeGreaterThan(afterButton.length);

  await page.getByTestId('param-group-panel').getByTestId('param-group-open').first().click();
  const afterGroup = await page.evaluate(() => (window as unknown as DevWindow).__openParams ?? []);
  expect(afterGroup).toContainEqual({ path: '/workspace/config/params.yaml', line: 12, column: 3 });
});

test('param 节点在 full/placeholder 切换时 socket 中心偏移 ≤2px', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('canvas-status')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await page.getByTestId('load-graph-input').setInputFiles(fixture.pathname);
  await expect
    .poll(
      () => page.evaluate(() => (window as unknown as DevWindow).__rosui?.editor.getNodes().length ?? -1),
      { timeout: 10_000 },
    )
    .toBe(2);

  /** 与 lod.spec.ts 同口径：用 area 缩放比例归一化，比较节点局部坐标下的 socket 中心。 */
  const measure = (nodeKind: string, lod: boolean): Promise<NodeGeometry | undefined> =>
    page.evaluate(
      ({ nodeKind, lod }) => {
        const root = document.querySelector<HTMLElement>(
          lod
            ? `[data-testid="node-lod"][data-node-kind="${nodeKind}"]`
            : `[data-node-kind="${nodeKind}"]:not([data-testid="node-lod"])`,
        );
        if (!root) return undefined;
        const nr = root.getBoundingClientRect();
        const k = nr.width / root.offsetWidth;
        return {
          nodeW: root.offsetWidth,
          nodeH: root.offsetHeight,
          sockets: Array.from(
            root.querySelectorAll<HTMLElement>(
              '[data-testid="input-socket"], [data-testid="output-socket"]',
            ),
          ).map((socket) => {
            const sr = socket.getBoundingClientRect();
            return {
              side: socket.getAttribute('data-testid') ?? '',
              dx: (sr.left + sr.width / 2 - nr.left) / k,
              dy: (sr.top + sr.height / 2 - nr.top) / k,
              w: sr.width / k,
              h: sr.height / k,
            };
          }),
        };
      },
      { nodeKind, lod },
    );

  for (const [kind, size] of Object.entries(TYPE_SIZES)) {
    const full = await measure(kind, false);
    expect(full).toBeDefined();
    expect(Math.abs(full!.nodeW - size.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(full!.nodeH - size.height)).toBeLessThanOrEqual(2);
    await setZoom(page, 0.2);
    await expect(page.locator(`[data-testid="node-lod"][data-node-kind="${kind}"]`).first()).toBeVisible();
    const placeholder = await measure(kind, true);
    expect(placeholder).toBeDefined();
    expect(placeholder!.nodeW).toBe(full!.nodeW);
    expect(placeholder!.nodeH).toBe(full!.nodeH);
    expect(placeholder!.sockets).toHaveLength(full!.sockets.length);
    for (let i = 0; i < full!.sockets.length; i += 1) {
      const a = full!.sockets[i]!;
      const b = placeholder!.sockets[i]!;
      expect(b.side).toBe(a.side);
      expect(Math.abs(b.dx - a.dx)).toBeLessThanOrEqual(2);
      expect(Math.abs(b.dy - a.dy)).toBeLessThanOrEqual(2);
      expect(Math.abs(b.w - a.w)).toBeLessThanOrEqual(2);
      expect(Math.abs(b.h - a.h)).toBeLessThanOrEqual(2);
    }
    await setZoom(page, 1);
  }
});
