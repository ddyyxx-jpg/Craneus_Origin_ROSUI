import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { EditorTabs } from './EditorTabs';

describe('EditorTabs', () => {
  const html = renderToStaticMarkup(
    createElement(EditorTabs, {
      graph: createElement('div', { 'data-testid': 'graph-content' }),
      ir: createElement('div', { 'data-testid': 'ir-content' }),
      topic: createElement('div', { 'data-testid': 'topic-content' }),
      code: createElement('div', { 'data-testid': 'code-content' }),
    }),
  );

  it('keeps graph/ir testids and adds topic/code tabs', () => {
    for (const testId of [
      'editor-tab-graph',
      'editor-tab-ir',
      'editor-pane-graph',
      'editor-pane-ir',
      'editor-tab-topic',
      'editor-tab-code',
      'editor-pane-topic',
      'editor-pane-code',
    ]) {
      expect(html).toContain(`data-testid="${testId}"`);
    }
  });

  it('defaults to graph and does not hide the ir pane', () => {
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('data-testid="editor-pane-ir" data-active="false"');
    expect(html).not.toContain('data-testid="editor-pane-ir" hidden');
  });

  it('renders a custom code label', () => {
    const labelled = renderToStaticMarkup(
      createElement(EditorTabs, {
        graph: null,
        ir: null,
        codeLabel: 'config/params.yaml',
      }),
    );
    expect(labelled).toContain('config/params.yaml');
  });
});
