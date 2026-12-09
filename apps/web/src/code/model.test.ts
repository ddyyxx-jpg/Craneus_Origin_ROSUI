import { describe, expect, it } from 'vitest';
import type { CodeLine } from '../services/m3Client';
import { formatCodeLines, lineNumberWidth, resolveInitialPath, truncationText } from './model';

const lines: CodeLine[] = [
  { number: 1, text: 'from launch import LaunchDescription' },
  { number: 2, text: '' },
  { number: 3, text: 'def generate_launch_description():' },
];

describe('code model', () => {
  it('pads line numbers and keeps source text verbatim', () => {
    expect(lineNumberWidth(3)).toBe(2);
    expect(lineNumberWidth(1234)).toBe(4);
    expect(formatCodeLines(lines)).toBe(
      '01 from launch import LaunchDescription\n02 \n03 def generate_launch_description():',
    );
  });

  it('formats truncation hints from the actual line window, not a hard-coded 400', () => {
    expect(truncationText({ totalLines: 900, truncated: true })).toContain('前 400 行');
    expect(truncationText({ totalLines: 900, truncated: true })).toContain('文件共 900 行');
    expect(truncationText({ totalLines: 12, truncated: false })).toBe('');
    expect(truncationText({ totalLines: 900, truncated: true, startLine: 401, maxLines: 120 })).toContain('第 401–520 行');
    expect(truncationText({ totalLines: 450, truncated: true, startLine: 401, maxLines: 120 })).toContain('第 401–450 行');
    expect(truncationText({ totalLines: 900, truncated: true, startLine: 1, maxLines: 25 })).toContain('前 25 行');
    expect(truncationText({ totalLines: 900, truncated: true, startLine: 1, maxLines: 25 })).not.toContain('400');
  });

  it('falls back to the first file when defaultPath is absent', () => {
    const files = [
      { path: '/ws/a.launch.py', label: 'a.launch.py' },
      { path: '/ws/b.yaml', label: 'b.yaml' },
    ];
    expect(resolveInitialPath(files)).toBe('/ws/a.launch.py');
    expect(resolveInitialPath(files, '/ws/b.yaml')).toBe('/ws/b.yaml');
    expect(resolveInitialPath(files, '/not/in/list')).toBe('/ws/a.launch.py');
  });
});
