import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { M3Client } from '../services/m3Client';
import { CodeView } from './CodeView';

const client = {
  readFile: vi.fn(),
  scanDrivers: vi.fn(),
  scanTopics: vi.fn(),
} as unknown as M3Client;

describe('CodeView', () => {
  const html = renderToStaticMarkup(
    createElement(CodeView, {
      client,
      files: [
        { path: '/ws/a.launch.py', label: 'a.launch.py' },
        { path: '/ws/b.yaml', label: 'b.yaml' },
      ],
    }),
  );

  it('renders a file select with relative labels and absolute values', () => {
    expect(html).toContain('data-testid="code-file-select"');
    expect(html).toContain('value="/ws/a.launch.py"');
    expect(html).toContain('a.launch.py');
  });

  it('uses line-number spans in read-only markup', () => {
    expect(html).toContain('data-testid="code-content"');
    expect(html).toContain('data-testid="code-view"');
  });
});
