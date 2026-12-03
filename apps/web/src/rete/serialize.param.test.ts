import { describe, expect, it } from 'vitest';
import { serializeGraph, loadGraph } from './serialize';
import { createNode, NODE_REGISTRY, type RosuiNode } from './nodes';
import { kindForType } from './serialize';
import type { EditorHandle } from './editor';
import type { ParamSourceValue } from '../paramNodes/model';

const source: ParamSourceValue = {
  filePath: '/cfg/params.yaml',
  relativePath: 'cfg/params.yaml',
  line: 3,
  column: 7,
  keyPath: 'nav.speed',
  group: 'nav',
  valueType: 'double',
  value: 2.0,
};

function fakeHandle(): EditorHandle {
  const nodes: RosuiNode[] = [];
  return {
    editor: {
      getNodes: () => nodes,
      addNode: (node: RosuiNode) => { nodes.push(node); return Promise.resolve(node); },
      getConnections: () => [],
      clear: () => { nodes.length = 0; return Promise.resolve(); },
    },
    area: { nodeViews: new Map() },
  } as unknown as EditorHandle;
}

describe('rete/serialize ParamValue/ParamGroup', () => {
  it('registers both kinds but keeps them out of the default graph', () => {
    expect(kindForType('ParamValue')).toBe('paramValue');
    expect(kindForType('ParamGroup')).toBe('paramGroup');
    expect(Object.keys(NODE_REGISTRY)).toContain('gain');
    expect(Object.keys(NODE_REGISTRY)).toContain('paramValue');
    expect(Object.keys(NODE_REGISTRY)).toContain('paramGroup');
  });

  it('round-trips param nodes through GraphIR v1 without extending the schema', async () => {
    const { ParamValueNode, ParamGroupNode } = await import('../paramNodes/nodes');
    const value = new ParamValueNode(source, { onOpenVscode: () => undefined });
    value.id = 'pv1';
    const group = new ParamGroupNode('nav', [source], { onOpenVscode: () => undefined });
    group.id = 'pg1';
    const handle = fakeHandle();
    await handle.editor.addNode(value as unknown as RosuiNode);
    await handle.editor.addNode(group as unknown as RosuiNode);
    const ir = serializeGraph(handle);
    expect(ir.version).toBe(1);
    expect(ir.nodes.map((node) => node.type)).toEqual(['ParamValue', 'ParamGroup']);
    expect(Object.keys(ir.nodes[0]!.params)).toEqual(['source']);
    expect(typeof ir.nodes[0]!.params.source!.value).toBe('string');
    expect(Object.keys(ir.nodes[1]!.params)).toEqual(['group']);

    const restoredHandle = fakeHandle();
    const result = await loadGraph(restoredHandle, ir);
    expect(result.nodes).toHaveLength(2);
    const restoredValue = result.nodes[0] as unknown as InstanceType<typeof ParamValueNode>;
    const restoredGroup = result.nodes[1] as unknown as InstanceType<typeof ParamGroupNode>;
    expect(restoredValue.source.keyPath).toBe('nav.speed');
    expect(restoredValue.source.relativePath).toBe('cfg/params.yaml');
    expect(restoredValue.source.filePath).toBe('/cfg/params.yaml');
    expect(restoredValue.source.line).toBe(3);
    expect(restoredValue.source.column).toBe(7);
    expect(restoredValue.currentValue()).toBe(2);
    expect(restoredGroup.group).toBe('nav');
    expect(restoredGroup.sources).toHaveLength(1);
    expect(restoredGroup.sources[0]!.keyPath).toBe('nav.speed');
  });

  it('loads the exact e2e fixture so the displayed source file is not "(未指定)"', async () => {
    const { ParamValueNode, ParamGroupNode } = await import('../paramNodes/nodes');
    // Same payload as e2e/fixtures/param-nodes/param-graph.json (fixture is outside Vite root).
    const fixtureIR = {
      version: 1,
      nodes: [
        {
          id: 'pv-open',
          type: 'ParamValue',
          position: { x: 120, y: 80 },
          params: {
            source: {
              node: 'pv-open',
              param: 'source',
              valueType: 'string',
              mode: 'static',
              widget: 'json',
              value: JSON.stringify({
                version: 1,
                source: {
                  sourceId: 's1',
                  filePath: '/workspace/config/params.yaml',
                  relativePath: 'config/params.yaml',
                  line: 12,
                  column: 3,
                  keyPath: 'nav.max_speed',
                  group: 'nav',
                  name: 'max_speed',
                  valueType: 'double',
                  value: 1.2,
                  editableInVscode: true,
                },
                currentValue: 1.2,
              }),
            },
          },
        },
        {
          id: 'pg-open',
          type: 'ParamGroup',
          position: { x: 460, y: 80 },
          params: {
            group: {
              node: 'pg-open',
              param: 'group',
              valueType: 'string',
              mode: 'static',
              widget: 'json',
              value: JSON.stringify({
                version: 1,
                group: 'nav',
                sources: [
                  {
                    sourceId: 's1',
                    filePath: '/workspace/config/params.yaml',
                    relativePath: 'config/params.yaml',
                    line: 12,
                    column: 3,
                    keyPath: 'nav.max_speed',
                    valueType: 'double',
                    value: 1.2,
                  },
                  {
                    sourceId: 's2',
                    filePath: '/workspace/config/params.yaml',
                    relativePath: 'config/params.yaml',
                    line: 18,
                    column: 5,
                    keyPath: 'nav.enabled',
                    valueType: 'boolean',
                    value: true,
                  },
                ],
              }),
            },
          },
        },
      ],
      edges: [],
    };
    const handle = fakeHandle();
    const seenOnAdd: unknown[] = [];
    const originalAddNode = handle.editor.addNode;
    handle.editor.addNode = (node: RosuiNode) => {
      seenOnAdd.push((node as unknown as InstanceType<typeof ParamValueNode>).source?.relativePath);
      return originalAddNode(node);
    };
    const result = await loadGraph(handle, fixtureIR);
    expect(result.nodes).toHaveLength(2);
    // 绑定必须在 addNode 前写回：Rete React 在 addNode 时首次渲染，
    // 之后 mutate node.source 不触发重渲染，面板会一直显示 "(未指定)"。
    expect(seenOnAdd).toEqual(['config/params.yaml', undefined]);
    const value = result.nodes[0] as unknown as InstanceType<typeof ParamValueNode>;
    const group = result.nodes[1] as unknown as InstanceType<typeof ParamGroupNode>;
    expect(value.source.relativePath).toBe('config/params.yaml');
    expect(value.source.filePath).toBe('/workspace/config/params.yaml');
    expect(value.source.line).toBe(12);
    expect(value.source.column).toBe(3);
    expect(value.source.valueType).toBe('double');
    expect(value.source.keyPath).toBe('nav.max_speed');
    expect(value.currentValue()).toBe(1.2);
    expect(group.sources.map((entry) => entry.keyPath)).toEqual(['nav.max_speed', 'nav.enabled']);
    expect(group.sources[0]!.openRequest()).toEqual({ path: '/workspace/config/params.yaml', line: 12, column: 3 });
  });

  it('createNode returns placeholder param nodes with matching socket keys', () => {
    const value = createNode('paramValue');
    const group = createNode('paramGroup');
    expect(Object.keys(value.inputs)).toEqual(['source']);
    expect(Object.keys(value.outputs)).toEqual(['out']);
    expect(Object.keys(group.inputs)).toEqual(['group']);
    expect(Object.keys(group.outputs)).toEqual(['out']);
  });
});
