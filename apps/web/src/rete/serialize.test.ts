import { afterEach, describe, expect, it } from 'vitest';
import { parseGraph } from '@rosui/ir';
import { createNode, NODE_REGISTRY } from './nodes';
import { setWorkspaceData } from '../workspace/dataStore';
import { bindingForNode, collectBindings, kindForType } from './serialize';

afterEach(() => {
  setWorkspaceData({ snapshot: null, drivers: [], topics: [] });
});

describe('loadGraph 入参校验', () => {
  it('非法 IR 直接抛错，交给调用方 toast', () => {
    expect(() => parseGraph({ version: 2, nodes: [], edges: [] })).toThrow(/Invalid GraphIR/);
    expect(() => parseGraph({ version: 1, nodes: [{ id: 'a' }], edges: [] })).toThrow();
  });
});

describe('kindForType 覆盖 NODE_REGISTRY 全部条目', () => {
  it('每个 type 都能大小写不敏感地反查回 kind', () => {
    for (const [kind, spec] of Object.entries(NODE_REGISTRY)) {
      expect(kindForType(spec.type)).toBe(kind);
      expect(kindForType(spec.type.toLowerCase())).toBe(kind);
    }
    expect(kindForType('Unknown')).toBeUndefined();
  });

  it('M3 三类工作区节点只登记，不进入初始 5 节点', () => {
    expect(kindForType('WorkspaceParam')).toBe('workspaceParam');
    expect(kindForType('WorkspaceDriver')).toBe('workspaceDriver');
    expect(kindForType('WorkspaceTopic')).toBe('workspaceTopic');
    expect(Object.keys(NODE_REGISTRY).slice(0, 5)).toEqual(['gain', 'threshold', 'label', 'mode', 'switch']);
  });
});

describe('M3 工作区节点 payload 序列化', () => {
  const driver = {
    id: 'rm_serial',
    name: 'rm_serial',
    packageName: 'rm_serial',
    executable: 'rm_serial_node',
    launchFile: 'launch/rm_serial.launch.py',
    enabled: true,
    sourcePath: 'nav2027_ws/src/rm_serial/launch/rm_serial.launch.py',
    sourceLine: 8,
  };
  const topic = {
    name: '/cmd_vel_chassis',
    messageType: 'geometry_msgs/msg/Twist',
    publishers: [{ node: 'nav_executor', namespace: '/', gid: 'gid://fixture/nav_executor' }],
    subscribers: [{ node: 'chassis_driver', namespace: '/', gid: 'gid://fixture/chassis_driver' }],
    qos: { reliability: 'reliable', durability: 'volatile', history: 'keep_last', depth: 10 },
    compatible: true,
    warnings: [],
  };

  it('driver / topic 的 ParamBinding.value 保存 kind 前缀的 JSON', () => {
    const driverNode = createNode('workspaceDriver');
    const topicNode = createNode('workspaceTopic');
    const driverBinding = driverNode.toParamBinding();
    const topicBinding = topicNode.toParamBinding();
    expect(driverBinding.param).toBe('driver');
    expect(JSON.parse(String(driverBinding.value))).toMatchObject({ kind: 'driver' });
    expect(topicBinding.param).toBe('topic');
    expect(JSON.parse(String(topicBinding.value))).toMatchObject({ kind: 'topic' });
  });

  it('applyParamBinding 从 JSON payload 恢复 DTO 且不改 GraphIR 字段', () => {
    const driverNode = createNode('workspaceDriver');
    const topicNode = createNode('workspaceTopic');
    driverNode.applyParamBinding({
      node: driverNode.id,
      param: 'driver',
      valueType: 'string',
      mode: 'static',
      widget: 'json',
      value: JSON.stringify({ kind: 'driver', driver }),
    });
    topicNode.applyParamBinding({
      node: topicNode.id,
      param: 'topic',
      valueType: 'string',
      mode: 'static',
      widget: 'json',
      value: JSON.stringify({ kind: 'topic', topic }),
    });
    expect((driverNode as unknown as { driver: typeof driver }).driver).toEqual(driver);
    expect((topicNode as unknown as { topic: typeof topic }).topic).toEqual(topic);
    expect(driverNode.toParamBinding().valueType).toBe('string');
    expect(topicNode.toParamBinding().widget).toBe('json');
  });
});

describe('collectBindings / bindingForNode', () => {
  const ir = {
    id: 'p1',
    type: 'Pose',
    position: { x: 0, y: 0 },
    params: {
      pose: {
        node: 'p1',
        param: 'pose',
        valueType: 'double_array' as const,
        mode: 'static' as const,
        widget: 'pose' as const,
        value: [4.5, 0, 0, 0, 0, 0, 1],
      },
    },
  };

  it('抽取值用于恢复控件', () => {
    expect(collectBindings(ir)).toHaveLength(1);
    expect(bindingForNode(ir)?.value).toEqual([4.5, 0, 0, 0, 0, 0, 1]);
  });

  it('空 params 时保留节点默认绑定结构，后续交给控件默认值', () => {
    const empty = { ...ir, params: {} };
    expect(collectBindings(empty)).toHaveLength(1);
    expect(bindingForNode(empty)?.value).toBeUndefined();
  });

  it('Script 节点优先 code 绑定', () => {
    const script = {
      id: 's1',
      type: 'Script',
      position: { x: 0, y: 0 },
      params: {
        x: { node: 's1', param: 'x', valueType: 'double' as const, mode: 'static' as const, widget: 'number' as const, value: 1 },
        code: { node: 's1', param: 'code', valueType: 'string' as const, mode: 'static' as const, widget: 'text' as const, value: 'return x * 3;' },
      },
    };
    expect(bindingForNode(script)?.param).toBe('code');
  });
});
