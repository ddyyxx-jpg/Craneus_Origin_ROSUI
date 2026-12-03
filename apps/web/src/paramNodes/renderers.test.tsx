import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ParamGroupNode, ParamValueNode, ParamConsumer, attachParamSources } from './nodes';
import { ClassicPreset } from 'rete';
import { ParamGroupNodeComponent, ParamValueNodeComponent, ParamSourceList } from './renderers';
import type { ParamSourceValue } from './model';

const base: ParamSourceValue = {
  filePath: '/ws/params.yaml',
  relativePath: 'params.yaml',
  line: 8,
  column: 2,
  keyPath: 'pkg.a',
  group: 'pkg',
  valueType: 'integer',
  value: 5,
};

function fakeEmit(): never {
  throw new Error('emit should not be called in static render');
}

describe('paramNodes/renderers markup', () => {
  it('ParamValue panel renders file/line/type/current value/keyPath and open button', () => {
    const node = new ParamValueNode(base, { onOpenVscode: vi.fn() });
    const html = renderToStaticMarkup(createElement(ParamValueNodeComponent, { data: node, emit: fakeEmit }));
    expect(html).toContain('data-testid="param-value-panel"');
    expect(html).toContain('params.yaml');
    expect(html).toContain(':8:2');
    expect(html).toContain('integer');
    expect(html).toContain('pkg.a');
    expect(html).toContain('在 VSCode 打开');
  });

  it('ParamGroup panel renders all entries with current values', () => {
    const node = new ParamGroupNode('pkg', [base], { onOpenVscode: vi.fn() });
    const html = renderToStaticMarkup(createElement(ParamGroupNodeComponent, { data: node, emit: fakeEmit }));
    expect(html).toContain('data-testid="param-group-panel"');
    expect(html).toContain('pkg.a');
    expect(html).toContain('params.yaml');
    expect(html).toContain('在 VSCode 打开');
  });

  it('consumer list collapses and shows search above six entries', () => {
    const sources = Array.from({ length: 8 }, (_, index) => ({
      ...base,
      keyPath: `pkg.k${index}`,
      sourceId: `k${index}`,
    }));
    const host = new ClassicPreset.Node('Gain');
    attachParamSources(host, { sources, onOpenVscode: vi.fn() });
    const consumer = new ParamConsumer({ sources });
    const html = renderToStaticMarkup(createElement(ParamSourceList, { consumer }));
    expect(html).toContain('data-testid="param-consumer-panel"');
    expect(html).toContain('data-testid="param-consumer-toggle"');
    expect(html).toContain('aria-expanded="false"');
  });

  it('consumer list with <=6 entries is expanded and has no search', () => {
    const sources = Array.from({ length: 6 }, (_, index) => ({ ...base, keyPath: `pkg.k${index}` }));
    const html = renderToStaticMarkup(createElement(ParamSourceList, {
      consumer: new ParamConsumer({ sources }),
    }));
    expect(html).toContain('data-testid="param-consumer-list"');
    expect(html).not.toContain('data-testid="param-consumer-search"');
  });
});
