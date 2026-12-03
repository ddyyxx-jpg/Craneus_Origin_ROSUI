import { describe, expect, it, vi } from 'vitest';
import { ClassicPreset } from 'rete';
import { ParamSourceRef, type ParamSourceValue } from './model';
import { attachParamSources, ParamConsumer, ParamGroupNode, ParamValueNode, paramConsumerOf } from './nodes';
import { setParamNodeOpenVscode } from './injection';

const source: ParamSourceValue = {
  filePath: '/workspace/params.yaml',
  relativePath: 'params.yaml',
  line: 27,
  column: 9,
  keyPath: 'robot.speed',
  group: 'robot',
  valueType: 'double',
  value: 2.5,
};

describe('paramNodes/nodes', () => {
  it('ParamValueNode displays source metadata and calls injected VSCode callback', () => {
    const onOpenVscode = vi.fn();
    const node = new ParamValueNode(source, { onOpenVscode });
    expect(node.spec.type).toBe('ParamValue');
    expect(node.source.filePath).toBe('/workspace/params.yaml');
    expect(node.source.line).toBe(27);
    expect(node.source.column).toBe(9);
    expect(node.source.keyPath).toBe('robot.speed');
    expect(node.source.valueType).toBe('double');
    expect(node.currentValue()).toBe(2.5);
    node.openInVscode();
    expect(onOpenVscode).toHaveBeenCalledWith({ path: '/workspace/params.yaml', line: 27, column: 9 });
  });

  it('uses module injection when no callback option is provided', () => {
    const onOpenVscode = vi.fn();
    const dispose = setParamNodeOpenVscode(onOpenVscode);
    try {
      const node = new ParamValueNode(source);
      node.openInVscode();
      expect(onOpenVscode).toHaveBeenCalledWith({ path: source.filePath, line: 27, column: 9 });
    } finally {
      dispose();
    }
  });

  it('ParamGroupNode shows entries and opens the selected source', () => {
    const onOpenVscode = vi.fn();
    const onOpenWrite = vi.fn();
    const node = new ParamGroupNode('robot', [source], { onOpenVscode, onOpenWrite });
    expect(node.spec.type).toBe('ParamGroup');
    expect(node.sources).toHaveLength(1);
    expect(node.valueFor(node.sources[0]!)).toBe(2.5);
    node.openInVscode(node.sources[0]!);
    expect(onOpenVscode).toHaveBeenCalledWith({ path: source.filePath, line: 27, column: 9 });
    node.openWrite(node.sources[0]!);
    expect(onOpenWrite).toHaveBeenCalledWith({
      source: node.sources[0],
      expectedValue: source.value,
      newValue: 2.5,
    });
  });

  it('openWrite uses YAML source.value as expectedValue and runtime value as new value', () => {
    const onOpenWrite = vi.fn();
    const getValue = vi.fn(() => 9.5);
    const node = new ParamValueNode(source, { onOpenWrite, getValue });
    node.openWrite();
    expect(onOpenWrite).toHaveBeenCalledWith({
      source: node.source,
      expectedValue: source.value,
      newValue: 9.5,
    });

    const onConsumerWrite = vi.fn();
    const consumer = new ParamConsumer({ sources: [source], onOpenWrite: onConsumerWrite, getValue });
    consumer.openWrite(consumer.sources[0]!);
    expect(onConsumerWrite).toHaveBeenCalledWith({
      source: consumer.sources[0],
      expectedValue: source.value,
      newValue: 9.5,
    });
  });

  it('attaches a searchable consumer list to an existing node without changing its IR shape', () => {
    const host = new ClassicPreset.Node('Gain');
    const onOpenVscode = vi.fn();
    attachParamSources(host, { sources: [source], onOpenVscode });
    const consumer = paramConsumerOf(host);
    expect(consumer).toBeInstanceOf(ParamConsumer);
    expect(consumer?.sources.map((entry: ParamSourceRef) => entry.keyPath)).toEqual(['robot.speed']);
    consumer?.openInVscode(consumer.sources[0]!);
    expect(onOpenVscode).toHaveBeenCalledWith({ path: source.filePath, line: 27, column: 9 });
  });

  it('serializes sourceRef inside ParamBinding.value string and restores it on load', () => {
    const onOpenVscode = vi.fn();
    const node = new ParamValueNode(source, { onOpenVscode });
    node.id = 'pv1';
    const binding = node.toParamBinding();
    expect(binding.node).toBe('pv1');
    expect(binding.param).toBe('source');
    expect(binding.valueType).toBe('string');
    expect(binding.mode).toBe('static');
    expect(binding.widget).toBe('json');
    expect(typeof binding.value).toBe('string');
    const restored = new ParamValueNode(source, { onOpenVscode });
    restored.applyParamBinding(binding);
    expect(restored.source.keyPath).toBe('robot.speed');
    expect(restored.source.line).toBe(27);
    expect(restored.currentValue()).toBe(2.5);
  });
});
