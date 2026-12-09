import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DriverInfo, TopicInfo } from '../services/m3Client';
import type { WorkspaceSnapshot } from '../services/agentClient';
import { createNode } from '../rete/nodes';
import { nextToolbarTopic } from '../App';
import { getWorkspaceData, setWorkspaceData } from '../workspace/dataStore';
import { setWorkspaceNodeStartDriver, WorkspaceDriverNode, WorkspaceParamNode, WorkspaceTopicNode } from './nodes';
import { driverCardMarkup, resolveParamSources, topicCardMarkup, WorkspaceDriverNodeComponent, WorkspaceParamNodeComponent, WorkspaceTopicNodeComponent } from './renderers';
import type { ParamSourceRef } from '../services/agentClient';

const driver: DriverInfo = {
  id: 'rm_serial',
  name: 'rm_serial',
  packageName: 'rm_serial',
  executable: 'rm_serial_node',
  launchFile: 'launch/rm_serial.launch.py',
  enabled: true,
  sourcePath: 'nav2027_ws/src/rm_serial/launch/rm_serial.launch.py',
  sourceLine: 8,
};

const topic: TopicInfo = {
  name: 'TopoPlanner/connector_debug_markers',
  messageType: 'visualization_msgs/msg/MarkerArray',
  publishers: [{ node: 'topo_planner', namespace: '/', gid: 'gid://fixture/topo_planner' }],
  subscribers: [{ node: 'rviz2', namespace: '/', gid: 'gid://fixture/rviz2' }],
  qos: { reliability: 'best_effort', durability: 'volatile', history: 'keep_last', depth: 5 },
  compatible: false,
  warnings: ['pub/sub QoS 不兼容：reliability=best_effort 与 reliable 不匹配；仅展示警告，不改写数据'],
};

const testSnapshot: WorkspaceSnapshot = {
  workspaceId: 'test-workspace',
  root: '/test',
  packages: [],
  launchFiles: [],
  parameterFiles: [],
  paramSources: [],
  diagnostics: [],
  scannedAt: '2026-12-03T00:00:00Z',
};

function driverFor(id: string, enabled = true): DriverInfo {
  return { ...driver, id, name: id, enabled };
}

function topicFor(name: string): TopicInfo {
  return { ...topic, name };
}

afterEach(() => {
  setWorkspaceData({ snapshot: null, drivers: [], topics: [] });
});

describe('workspaceNodes', () => {
  it('createNode returns the three custom classes', () => {
    expect(createNode('workspaceParam').spec.type).toBe('WorkspaceParam');
    expect(createNode('workspaceDriver')).toBeInstanceOf(WorkspaceDriverNode);
    expect(createNode('workspaceTopic')).toBeInstanceOf(WorkspaceTopicNode);
  });

  it('driver start is injected and disabled drivers never start', () => {
    const onStart = vi.fn();
    const dispose = setWorkspaceNodeStartDriver(onStart);
    try {
      const node = new WorkspaceDriverNode(driver);
      node.start();
      expect(onStart).toHaveBeenCalledWith(driver);
      onStart.mockClear();
      new WorkspaceDriverNode({ ...driver, enabled: false }).start();
      expect(onStart).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('renders required testids and QoS warning', () => {
    const started = vi.fn();
    const driverHtml = renderToStaticMarkup(driverCardMarkup(driver, started));
    expect(driverHtml).toContain('data-testid="driver-start"');
    const topicHtml = renderToStaticMarkup(topicCardMarkup(topic));
    expect(topicHtml).toContain('data-testid="topic-qos"');
    expect(topicHtml).toContain('data-testid="topic-warning"');
  });

  it('disabled driver renders an inert enable-in-launch link', () => {
    const html = renderToStaticMarkup(driverCardMarkup({ ...driver, enabled: false }, vi.fn()));
    expect(html).toContain('data-testid="driver-enable-link"');
    expect(html).toContain('在 launch 中启用');
    expect(html).not.toContain('data-testid="driver-start"');
  });

  it('topic card shows namespace and gid for endpoints', () => {
    const html = renderToStaticMarkup(topicCardMarkup(topic));
    expect(html).toContain('topo_planner @ / (gid://fixture/topo_planner)');
    expect(html).toContain('rviz2 @ / (gid://fixture/rviz2)');
  });

  it('param rows show default value (or fallback to value) and launch_arg badge', () => {
    const source: ParamSourceRef = {
      sourceId: 's-launch',
      filePath: '/test/config.yaml',
      relativePath: 'config.yaml',
      line: 1,
      column: 1,
      keyPath: 'gain',
      group: null,
      name: 'gain',
      valueType: 'double',
      value: 1.25,
      editableInVscode: true,
      defaultValue: 1,
      launchArg: true,
    };
    const plain: ParamSourceRef = {
      ...source,
      sourceId: 's-plain',
      keyPath: 'tolerance',
      value: 0.05,
      defaultValue: undefined,
      launchArg: false,
    };
    const node = new WorkspaceParamNode([source, plain]);
    const html = renderToStaticMarkup(
      createElement(WorkspaceParamNodeComponent, { data: node, emit: (() => undefined) as never }),
    );
    expect(html).toContain('data-testid="param-default-value"');
    expect(html).toContain('>1<');
    expect(html).toContain('data-testid="param-launch-arg"');
    expect(html).toContain('launch_arg');
    // 无 defaultValue 时回退显示 value=0.05（plain 的 value）
    expect(html).toContain('>0.05<');
    expect(html).toContain('data-testid="param-tree-value"');
  });

  it('workspaceDriver 连续创建时按 dataStore 顺序循环分配', () => {
    const drivers = [driverFor('d1'), driverFor('d2'), driverFor('d3'), driverFor('d4', false)];
    setWorkspaceData({ drivers });
    const nodes = Array.from({ length: 4 }, () => createNode('workspaceDriver')) as unknown as WorkspaceDriverNode[];
    expect(nodes.map((n) => n.driver.id)).toEqual(['d1', 'd2', 'd3', 'd4']);
    expect(nodes.map((n) => n.driver.enabled)).toEqual([true, true, true, false]);
    expect(createNode('workspaceDriver')).toBeInstanceOf(WorkspaceDriverNode);
    expect((createNode('workspaceDriver') as unknown as WorkspaceDriverNode).driver.id).toBe('d2');
  });

  it('+Topic 工具栏用独立游标循环分配，且不影响 +Driver 的循环', () => {
    const topics = [topicFor('/t1'), topicFor('/t2'), topicFor('/t3')];
    const drivers = [driverFor('d1'), driverFor('d2')];
    setWorkspaceData({ topics, drivers });
    const cursor = { index: 0 };
    expect(Array.from({ length: 5 }, () => nextToolbarTopic(topics, cursor)?.name)).toEqual([
      '/t1', '/t2', '/t3', '/t1', '/t2',
    ]);
    expect(nextToolbarTopic([], cursor)).toBeNull();
    expect(cursor.index).toBe(5);
    // +Driver 游标在 App 之外，仍按自身顺序推进。
    const driverNodes = Array.from({ length: 3 }, () => createNode('workspaceDriver')) as unknown as WorkspaceDriverNode[];
    expect(driverNodes.map((n) => n.driver.id)).toEqual(['d1', 'd2', 'd1']);
  });

  it('workspaceTopic 连续创建时按 dataStore 顺序循环分配', () => {
    const topics = [topicFor('/t1'), topicFor('/t2'), topicFor('/t3')];
    setWorkspaceData({ topics });
    const names = Array.from({ length: 5 }, () => createNode('workspaceTopic')).map(
      (n) => (n as unknown as WorkspaceTopicNode).topic.name,
    );
    expect(names).toEqual(['/t1', '/t2', '/t3', '/t1', '/t2']);
  });

  it('workspaceParam 使用 snapshot.paramSources 初始化 sources', () => {
    const source = testSnapshot.paramSources[0] ?? {
      sourceId: 's1',
      filePath: '/test/config.yaml',
      relativePath: 'config.yaml',
      line: 1,
      column: 1,
      keyPath: 'gain',
      group: null,
      name: 'gain',
      valueType: 'double' as const,
      value: 1,
      editableInVscode: true,
    };
    setWorkspaceData({ snapshot: { ...testSnapshot, paramSources: [source] } });
    const node = createNode('workspaceParam') as unknown as { sources: typeof testSnapshot.paramSources };
    expect(node.sources).toEqual([source]);
  });

  it('applyPayloadBinding 字段级校验：畸形/旧 JSON 返回 null 且不改写节点', () => {
    const original = { ...driver };
    const paramNode = new WorkspaceParamNode([]);
    const driverNode = new WorkspaceDriverNode(driver);
    const topicNode = new WorkspaceTopicNode(topic);
    const binding = (value: unknown) => ({ node: 'n', param: 'p', valueType: 'string' as const, mode: 'static' as const, widget: 'json' as const, value: value as string });
    // 合法 payload 往返
    driverNode.applyParamBinding(binding(JSON.stringify({ kind: 'driver', driver })));
    expect(driverNode.driver).toEqual(original);
    paramNode.applyParamBinding(binding(JSON.stringify({ kind: 'param', sources: [{ sourceId: 's1', filePath: '/a', relativePath: 'a', line: 1, column: 1, keyPath: 'gain', group: null, name: 'gain', valueType: 'double', value: 1, editableInVscode: true }] })));
    expect(paramNode.sources).toHaveLength(1);
    topicNode.applyParamBinding(binding(JSON.stringify({ kind: 'topic', topic })));
    expect(topicNode.topic).toEqual(topic);
    // 畸形：缺字段、类型错、旧版 JSON
    for (const bad of [
      JSON.stringify({ kind: 'param', sources: [{ sourceId: 's' }] }),
      JSON.stringify({ kind: 'param', sources: 'not-array' }),
      JSON.stringify({ kind: 'driver', driver: { id: 'd' } }),
      JSON.stringify({ kind: 'driver', driver: { ...driver, enabled: 'yes' } }),
      JSON.stringify({ kind: 'topic', topic: { name: '/t', messageType: 'x' } }),
      JSON.stringify({ kind: 'topic', topic: { ...topic, qos: null } }),
      JSON.stringify({ kind: 'legacy', data: [] }),
      '[]', 'not-json',
    ]) {
      paramNode.applyParamBinding(binding(bad));
      driverNode.applyParamBinding(binding(bad));
      topicNode.applyParamBinding(binding(bad));
    }
    expect(paramNode.sources).toHaveLength(1);
    expect(driverNode.driver).toEqual(original);
    expect(topicNode.topic).toEqual(topic);
  });

  it('renderers 对畸形 payload 降级为空态，不抛错', () => {
    const emit = (() => undefined) as never;
    const badDriver = { id: 'd' } as never;
    const badTopic = { name: '/t' } as never;
    const driverHtml = renderToStaticMarkup(createElement(WorkspaceDriverNodeComponent, { data: badDriver, emit }));
    expect(driverHtml).toContain('data-testid="driver-card-empty"');
    const topicHtml = renderToStaticMarkup(createElement(WorkspaceTopicNodeComponent, { data: badTopic, emit }));
    expect(topicHtml).toContain('data-testid="topic-card-empty"');
    const malformedSource = { ...topic, publishers: undefined } as never;
    expect(() => renderToStaticMarkup(createElement(WorkspaceTopicNodeComponent, { data: malformedSource, emit }))).not.toThrow();
  });

  it('param 来源每次从最新 snapshot 读取，为空才回退 data.sources；testid 不变', () => {
    const oldSource: ParamSourceRef = {
      sourceId: 'old', filePath: '/old.yaml', relativePath: 'old.yaml', line: 1, column: 1,
      keyPath: 'old_param', group: null, name: 'old', valueType: 'double', value: 1, editableInVscode: true,
    };
    const newSource: ParamSourceRef = { ...oldSource, sourceId: 'new', keyPath: 'new_param', name: 'new' };
    const rescan: ParamSourceRef = { ...newSource, sourceId: 'rescan', keyPath: 'rescan_param' };
    expect(resolveParamSources([oldSource], [newSource]).map((s) => s.keyPath)).toEqual(['new_param']);
    expect(resolveParamSources([oldSource], [rescan]).map((s) => s.keyPath)).toEqual(['rescan_param']);
    expect(resolveParamSources([oldSource], []).map((s) => s.keyPath)).toEqual(['old_param']);
    expect(resolveParamSources([oldSource], undefined).map((s) => s.keyPath)).toEqual(['old_param']);
    // 畸形快照条目被过滤，不把 undefined 交给 paramGroups。
    expect(resolveParamSources([], [{ sourceId: 'bad' } as never])).toEqual([]);
    const node = new WorkspaceParamNode([oldSource]);
    const html = renderToStaticMarkup(createElement(WorkspaceParamNodeComponent, { data: node, emit: (() => undefined) as never }));
    expect(html).toContain('data-testid="param-tree"');
    expect(html).toContain('data-testid="param-tree-row"');
    expect(html).toContain('data-key-path="old_param"');
  });

  it('dataStore 清空后回退到安全默认且不抛错', () => {
    expect(getWorkspaceData()).toEqual({ snapshot: null, drivers: [], topics: [] });
    const driver = createNode('workspaceDriver') as unknown as WorkspaceDriverNode;
    const topic = createNode('workspaceTopic') as unknown as WorkspaceTopicNode;
    const param = createNode('workspaceParam') as unknown as { sources: unknown[] };
    expect(driver.driver).toEqual({
      id: '(未指定)', name: '(未指定)', packageName: '', executable: '', launchFile: '',
      enabled: false, sourcePath: '', sourceLine: 1,
    });
    expect(topic.topic.name).toBe('(未指定)');
    expect(topic.topic.publishers).toEqual([]);
    expect(param.sources).toEqual([]);
  });
});
