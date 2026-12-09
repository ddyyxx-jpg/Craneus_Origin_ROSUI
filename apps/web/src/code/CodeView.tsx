import { useEffect, useState, type ReactElement } from 'react';
import type { M3Client } from '../services/m3Client';
import { formatCodeLines, resolveInitialPath, truncationText, type CodeFileEntry } from './model';

export interface CodeViewProps {
  client: M3Client;
  files: readonly CodeFileEntry[];
  defaultPath?: string;
}

interface CodeState {
  readonly path: string;
  readonly text: string;
  readonly totalLines: number;
  readonly truncated: boolean;
  readonly startLine: number;
  readonly maxLines: number;
  readonly error: string;
}

const EMPTY_STATE: CodeState = { path: '', text: '', totalLines: 0, truncated: false, startLine: 1, maxLines: 400, error: '' };

/** 只读代码 Tab：选择文件 → m3Client.readFile → 行号 + 文本；不内置编辑器。 */
export function CodeView({ client, files, defaultPath }: CodeViewProps): ReactElement {
  const initial = resolveInitialPath(files, defaultPath);
  const [selectedPath, setSelectedPath] = useState(initial);
  const [state, setState] = useState<CodeState>(EMPTY_STATE);

  // 首次渲染时 workspace snapshot 尚未到，files 为空 → selectedPath 一直是 ''。
  // snapshot 到达后 select 会靠浏览器回退显示首项，但 state 不会跟着变，readFile 永远不会发出；
  // 因此这里在文件列表就绪且当前 path 失效时，显式切到解析出的初始路径。
  useEffect(() => {
    if (initial && initial !== selectedPath && !files.some((file) => file.path === selectedPath)) {
      setSelectedPath(initial);
    }
  }, [files, initial, selectedPath]);

  useEffect(() => {
    let active = true;
    if (!selectedPath) {
      setState(EMPTY_STATE);
      return () => {
        active = false;
      };
    }
    void client
      .readFile({ path: selectedPath })
      .then((envelope) => {
        if (!active) return;
        if (!envelope.ok) {
          setState({ ...EMPTY_STATE, path: selectedPath, error: envelope.error.message });
          return;
        }
        const { lines, truncated, totalLines } = envelope.data;
        setState({
          path: selectedPath,
          text: formatCodeLines(lines),
          totalLines,
          truncated,
          startLine: lines[0]?.number ?? 1,
          maxLines: lines.length,
          error: '',
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState({
          ...EMPTY_STATE,
          path: selectedPath,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    return () => {
      active = false;
    };
  }, [client, selectedPath]);

  return (
    <section className="code-view" data-testid="code-view">
      <header className="code-view-header">
        <label htmlFor="code-file-select">文件</label>
        <select
          id="code-file-select"
          data-testid="code-file-select"
          value={selectedPath}
          onChange={(event) => setSelectedPath(event.target.value)}
        >
          {files.map((file) => (
            <option key={file.path} value={file.path}>
              {file.label}
            </option>
          ))}
        </select>
      </header>
      {state.error ? (
        <div className="code-error" data-testid="code-error" role="alert">
          {state.error}
        </div>
      ) : null}
      {state.truncated ? (
        <div className="code-truncated" data-testid="code-truncated">
          {truncationText({
            totalLines: state.totalLines,
            truncated: true,
            startLine: state.startLine,
            maxLines: state.maxLines,
          })}
        </div>
      ) : null}
      <pre className="code-content" data-testid="code-content" data-path={state.path}>
        {state.text.split('\n').map((line, index) => {
          const [number = '', ...rest] = line.split(' ');
          return (
            <span className="code-line" data-testid="code-line" key={`${index}-${number}`}>
              <span className="code-line-number" data-testid="code-line-number">
                {number}
              </span>
              <span className="code-line-text">{rest.join(' ')}</span>
            </span>
          );
        })}
      </pre>
    </section>
  );
}

export default CodeView;
