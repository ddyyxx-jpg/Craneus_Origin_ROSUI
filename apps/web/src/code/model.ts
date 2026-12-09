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

/** 截断提示：readFile 只在窗口之后仍有剩余行时返回 truncated=true。 */
export function truncationText(data: Pick<CodeFileReadData, 'totalLines' | 'truncated'>): string {
  return data.truncated ? `… 仅显示前 ${Math.min(data.totalLines, 400)} 行，文件共 ${data.totalLines} 行` : '';
}

/** 选中路径缺省时回退到 files[0]，找不到则空串。 */
export function resolveInitialPath(files: readonly CodeFileEntry[], defaultPath?: string): string {
  if (defaultPath && files.some((file) => file.path === defaultPath)) return defaultPath;
  return files[0]?.path ?? '';
}
