import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DriverInfo, TopicInfo } from '../services/m3Client';
import type { WorkspaceSnapshot } from '../services/agentClient';
import { createNode } from '../rete/nodes';
import { getWorkspaceData, setWorkspaceData } from '../workspace/dataStore';
import { setWorkspaceNodeStartDriver, WorkspaceDriverNode, WorkspaceParamNode, WorkspaceTopicNode } from './nodes';
import { driverCardMarkup, topicCardMarkup, WorkspaceParamNodeComponent } from './renderers';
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
