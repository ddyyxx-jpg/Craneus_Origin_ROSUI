import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { getParamNodeOpenVscode } from '../paramNodes/injection';
import type { ApiEnvelope } from '../services/agentClient';
import type { WriteParamData } from '../services/m2Client';
import type { M2Settings } from '../settings';
import {
  INITIAL_PARAM_WRITE_STATE,
  applyConfirmed,
  createWriteItems,
  exceptionMessage,
  extractUnifiedDiff,
  paramWriteInputKind,
  parseNewValue,
  previewAll,
  type OpenInVscode,
  type ParamWriteClient,
  type ParamWriteEntry,
  type ParamWriteItemState,
  type ParamWriteState,
} from './model';

export interface ParamWriteDialogProps {
  open: boolean;
  source: ParamWriteEntry | readonly ParamWriteEntry[];
  settings: M2Settings;
  client: ParamWriteClient;
  onClose: () => void;
  onApplied?: (envelope: ApiEnvelope<WriteParamData>, item: ParamWriteItemState) => void;
  /** 注入点，供测试/宿主覆盖；默认复用 paramNodes 的 App→AgentClient openInVscode 接线。 */
  openInVscode?: OpenInVscode;
}

function formatJson(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function statusLabel(status: ParamWriteItemState['status']): string {
  switch (status) {
    case 'applied':
      return '已写回';
    case 'applying':
      return '写回中';
    case 'error':
      return '失败';
    case 'previewed':
      return '待确认';
    case 'previewing':
      return '预览中';
    case 'pending':
      return '待预览';
  }
}

export function ParamWriteDialog({
  open,
  source,
  settings,
  client,
  onClose,
  onApplied,
  openInVscode,
}: ParamWriteDialogProps): ReactElement | null {
  const entries = useMemo(
    () => (Array.isArray(source) ? source : [source]),
    [source],
  );
  const [state, setState] = useState<ParamWriteState>(() => ({
    ...INITIAL_PARAM_WRITE_STATE,
    items: createWriteItems(entries),
  }));
  const [requestedPreview, setRequestedPreview] = useState(false);

  useEffect(() => {
    if (!open) return;
    setState({ ...INITIAL_PARAM_WRITE_STATE, items: createWriteItems(entries) });
    setRequestedPreview(false);
  }, [open, entries]);

  if (!open) return null;

  async function startPreview(): Promise<void> {
    if (requestedPreview || state.phase === 'previewing' || state.phase === 'applying') return;
    setRequestedPreview(true);
    setState((current) => ({
      ...current,
      phase: 'previewing',
      error: null,
      fileUnchanged: false,
      items: current.items.map((item) => ({ ...item, status: 'previewing', error: null })),
    }));
    try {
      setState(await previewAll(client, state.items));
    } catch (error) {
      setState((current) => ({
        ...current,
        phase: 'error',
        error: exceptionMessage(error, '预览失败'),
        fileUnchanged: true,
      }));
    }
  }

  let applying = false;

  async function handleApply(): Promise<void> {
    if (applying || state.phase === 'applying') return;
    const confirmed = state.items.filter((item) => item.confirmed && item.status === 'previewed');
    if (confirmed.length === 0) return;
    applying = true;
    setState((current) => ({ ...current, phase: 'applying', error: null }));
    try {
      const next = await applyConfirmed(client, state, settings);
      setState(next);
      if (next.phase === 'applied') {
        for (const item of next.items) {
          if (item.status !== 'applied' || !item.result) continue;
          onApplied?.({ ok: true, data: item.result }, item);
        }
      }
    } catch (error) {
      setState((current) => ({
        ...current,
        phase: 'error',
        error: exceptionMessage(error, '写回失败'),
        fileUnchanged: true,
      }));
    } finally {
      applying = false;
    }
  }

  function toggleConfirmed(key: string, checked: boolean): void {
    setState((current) => ({
      ...current,
      items: current.items.map((item) => (item.key === key ? { ...item, confirmed: checked } : item)),
    }));
  }

  function resetItemAfterEdit(key: string, newValue: ParamWriteItemState['newValue']): void {
    setRequestedPreview(false);
    setState((current) => ({
      ...current,
      phase: 'idle',
      error: null,
      fileUnchanged: false,
      items: current.items.map((item) =>
        item.key === key
          ? { ...item, newValue, status: 'pending', confirmed: false, preview: null, error: null, result: null }
          : item,
      ),
    }));
  }

  function handleOpenInVscode(item: ParamWriteItemState): void {
    const callback = openInVscode ?? getParamNodeOpenVscode();
    callback({
      path: item.filePath,
      line: item.preview?.line ?? 1,
      column: item.preview?.column ?? 1,
      dryRun: settings.vscodeDryRun,
    });
  }

  const selectedCount = state.items.filter((item) => item.confirmed && item.status === 'previewed').length;
  const inFlight = state.phase === 'previewing' || state.phase === 'applying';
  const disabledWrite = state.phase === 'idle' || !state.items.some((item) => item.preview) || inFlight;

  return (
    <div className="param-write-dialog" data-testid="param-write-dialog" role="dialog" aria-label="参数写回">
      <div className="param-write-header">
        <strong>参数写回（单键）</strong>
        <button type="button" data-testid="param-write-close" onClick={onClose}>关闭</button>
      </div>
      <p className="param-write-note">
        预览与逐项确认；未勾选的条目不会写回。写回失败时该文件保持未改动。
      </p>
      {state.phase === 'applied' ? (
        <div className="param-write-restart-note" data-testid="param-write-restart-note" role="status">
          成功提示：运行中节点需重启/重载才生效。
        </div>
      ) : null}
      <div className="param-write-actions">
        <button
          type="button"
          data-testid="param-write-preview"
          disabled={inFlight}
          onClick={() => void startPreview()}
        >
          预览差异
        </button>
        <button
          type="button"
          data-testid="param-write-apply"
          disabled={disabledWrite || selectedCount === 0}
          onClick={() => void handleApply()}
        >
          写回 {selectedCount} 项
        </button>
      </div>
      {state.error ? (
        <div className="param-write-error" data-testid="param-write-error" role="alert">
          {state.error}
        </div>
      ) : null}
      {state.fileUnchanged ? (
        <div className="param-write-file-unchanged" data-testid="param-write-file-unchanged" role="status">
          失败提示：失败项文件未改动。
        </div>
      ) : null}
      {!settings.allowProductionWrite ? (
        <div className="param-write-write-disabled" data-testid="param-write-write-disabled">
          WRITE_DISABLED：设置未开启生产写回；只能预览，不会发送真实写回。
        </div>
      ) : null}
      <div className="param-write-items" data-testid="param-write-items">
        {state.items.map((item) => {
          const diffLines = item.preview ? extractUnifiedDiff(item.preview.unifiedDiff) : [];
          return (
            <section className="param-write-item" data-testid="param-write-item" key={item.key}>
              <header>
                <span data-testid="param-write-key-path">{item.keyPath}</span>
                <span data-testid="param-write-status">{statusLabel(item.status)}</span>
              </header>
              <div className="param-write-values">
                <span data-testid="param-write-before">当前值：{formatJson(item.expectedValue)}</span>
                {(() => {
                  const index = state.items.findIndex((candidate) => candidate.key === item.key);
                  const valueType = entries[index]?.source.valueType ?? 'unknown';
                  const kind = paramWriteInputKind(valueType);
                  if (kind === 'readonly') {
                    return (
                      <span data-testid="param-write-after">
                        新值：{formatJson(item.newValue)}（数组/嵌套参数请在 VSCode 中编辑）
                      </span>
                    );
                  }
                  if (kind === 'boolean') {
                    return (
                      <label>
                        新值：
                        <input
                          type="checkbox"
                          data-testid="param-write-new-value"
                          checked={item.newValue === true}
                          onChange={(event) =>
                            resetItemAfterEdit(item.key, parseNewValue(String(event.target.checked), 'boolean', item.newValue))
                          }
                        />
                        <span data-testid="param-write-after">{formatJson(item.newValue)}</span>
                      </label>
                    );
                  }
                  return (
                    <label>
                      新值：
                      <input
                        type={kind}
                        data-testid="param-write-new-value"
                        value={typeof item.newValue === 'number' || typeof item.newValue === 'string' ? String(item.newValue) : ''}
                        onChange={(event) =>
                          resetItemAfterEdit(item.key, parseNewValue(event.target.value, kind, item.newValue, valueType))
                        }
                      />
                      <span data-testid="param-write-after" hidden>{formatJson(item.newValue)}</span>
                    </label>
                  );
                })()}
              </div>
              <button
                type="button"
                data-testid="param-write-open-vscode"
                onClick={() => handleOpenInVscode(item)}
              >
                在 VSCode 打开
              </button>
              {item.preview ? (
                <div>
                  <div data-testid="param-write-line" data-line={item.preview.line}>
                    行 {item.preview.line}
                  </div>
                  <pre className="param-write-diff" data-testid="param-write-diff">
                    {diffLines.map((line, index) => (
                      <code
                        className={`param-write-diff-line param-write-diff-${line.kind}`}
                        data-testid="param-write-diff-line"
                        data-kind={line.kind}
                        key={`${index}-${line.text}`}
                      >
                        {line.text || ' '}
                      </code>
                    ))}
                  </pre>
                  <label className="param-write-confirm">
                    <input
                      type="checkbox"
                      data-testid="param-write-confirm"
                      checked={item.confirmed}
                      disabled={inFlight || item.status !== 'previewed' || !settings.allowProductionWrite}
                      onChange={(event) => toggleConfirmed(item.key, event.target.checked)}
                    />
                    确认写回该键
                  </label>
                </div>
              ) : null}
              {item.error ? (
                <div className="param-write-item-error" data-testid="param-write-item-error" role="alert">
                  {item.error}
                </div>
              ) : null}
              {item.result ? (
                <div className="param-write-result" data-testid="param-write-result">
                  已写回 {item.result.rewrittenPath}（{item.result.bytesWritten} 字节）
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default ParamWriteDialog;
