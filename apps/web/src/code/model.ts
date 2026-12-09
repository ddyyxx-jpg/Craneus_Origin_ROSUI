import type { CodeFileReadData, CodeLine } from '../services/m3Client';

export interface CodeFileEntry {
  /** 绝对路径，传给 m3Client.readFile，由 transport/后端做白名单校验。 */
  readonly path: string;
  /** 相对 label，只用于文件选择器展示。 */
  readonly label: string;
}

/** 行号宽度按总行数计算，保证多位数行号对齐。 */
export function lineNumberWidth(totalLines: number): number {
  return Math.max(2, String(Math.max(1, totalLines)).length);
}

/** 把只读行数据拼成便于测试的纯文本；不添加任何编辑语义。 */
export function formatCodeLines(lines: readonly CodeLine[]): string {
  return lines.map((line) => `${String(line.number).padStart(lineNumberWidth(lines.length), '0')} ${line.text}`).join('\n');
}

/**
 * 截断提示：readFile 只在窗口之后仍有剩余行时返回 truncated=true。
 * 展示区间按实际读取窗口 [startLine, startLine + maxLines - 1] 计算，不再硬编码 400。
 */
export function truncationText(
  data: Pick<CodeFileReadData, 'totalLines' | 'truncated'> & { startLine?: number; maxLines?: number },
): string {
  if (!data.truncated) return '';
  const startLine = data.startLine ?? 1;
  const maxLines = data.maxLines ?? 400;
  const shown = Math.max(0, Math.min(data.totalLines - startLine + 1, maxLines));
  const range = startLine > 1 ? `第 ${startLine}–${startLine + shown - 1} 行` : `前 ${shown} 行`;
  return `… 仅显示${range}，文件共 ${data.totalLines} 行`;
}

/** 选中路径缺省时回退到 files[0]，找不到则空串。 */
export function resolveInitialPath(files: readonly CodeFileEntry[], defaultPath?: string): string {
  if (defaultPath && files.some((file) => file.path === defaultPath)) return defaultPath;
  return files[0]?.path ?? '';
}
