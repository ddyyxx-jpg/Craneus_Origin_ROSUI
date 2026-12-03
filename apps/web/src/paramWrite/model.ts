import type { ApiEnvelope, ErrorCode, ParamJsonValue } from '../services/agentClient';
import type {
  M2Client,
  PreviewParamWriteData,
  WriteParamData,
  WriteParamRequest,
} from '../services/m2Client';
import type { ParamSourceRef } from '../paramNodes';

/** 写回预览只接受单键调用；批量入口也逐键发送 preview/write，不做多行编辑器。 */
export interface ParamWriteEntry {
  readonly source: ParamSourceRef;
  readonly expectedValue: ParamJsonValue;
  readonly newValue: ParamJsonValue;
}

export type ParamWriteInputKind = 'number' | 'boolean' | 'text' | 'readonly';

export function paramWriteInputKind(valueType: ParamSourceRef['valueType']): ParamWriteInputKind {
  switch (valueType) {
    case 'double':
    case 'integer':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'string':
      return 'text';
    default:
      return 'readonly';
  }
}

export function parseNewValue(
  raw: string,
  kind: Exclude<ParamWriteInputKind, 'readonly'>,
  fallback: ParamJsonValue,
  valueType?: ParamSourceRef['valueType'],
): ParamJsonValue {
  if (kind === 'boolean') return raw === 'true';
  if (kind === 'number') {
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) return fallback;
    if (valueType === 'integer' && !Number.isInteger(parsed)) return fallback;
    return parsed;
  }
  return raw;
}

export type ParamWritePhase = 'idle' | 'previewing' | 'previewed' | 'applying' | 'applied' | 'error';

export interface ParamWriteItemState {
  readonly key: string;
  readonly sourceId: string;
  readonly filePath: string;
  readonly keyPath: string;
  readonly expectedValue: ParamJsonValue;
  readonly newValue: ParamJsonValue;
  readonly status: 'pending' | 'previewing' | 'previewed' | 'applying' | 'applied' | 'error';
  readonly confirmed: boolean;
  readonly preview: PreviewParamWriteData | null;
  readonly error: string | null;
  readonly result: WriteParamData | null;
}

export interface ParamWriteState {
  readonly phase: ParamWritePhase;
  readonly items: readonly ParamWriteItemState[];
  readonly error: string | null;
  readonly fileUnchanged: boolean;
}

export const INITIAL_PARAM_WRITE_STATE: ParamWriteState = Object.freeze({
  phase: 'idle',
  items: [],
  error: null,
  fileUnchanged: false,
});

export interface ParamWriteClient {
  readonly previewParamWrite: M2Client['previewParamWrite'];
  readonly writeParam: M2Client['writeParam'];
}

export interface ParamWriteSettings {
  readonly allowProductionWrite: boolean;
  readonly vscodeDryRun: boolean;
}

export interface OpenInVscodeRequest {
  path: string;
  line: number;
  column?: number;
  dryRun?: boolean;
}

export type OpenInVscode = (request: OpenInVscodeRequest) => unknown;

export function createWriteItems(
  entries: readonly ParamWriteEntry[],
  previous: readonly ParamWriteItemState[] = INITIAL_PARAM_WRITE_STATE.items,
): ParamWriteItemState[] {
  return entries.map((entry, index) => {
    const key = writeItemKey(entry.source, index);
    const old = previous.find((item) => item.key === key);
    return {
      key,
      sourceId: entry.source.sourceId ?? '',
      filePath: entry.source.filePath,
      keyPath: entry.source.keyPath,
      expectedValue: entry.expectedValue,
      newValue: entry.newValue,
      status: old?.status ?? 'pending',
      confirmed: old?.confirmed ?? false,
      preview: old?.preview ?? null,
      error: old?.error ?? null,
      result: old?.result ?? null,
    };
  });
}

export function writeItemKey(source: ParamSourceRef, index: number): string {
  return `${source.sourceId ?? ''}|${source.filePath}|${source.keyPath}|${index}`;
}

export function previewRequestFor(item: ParamWriteItemState): PreviewParamWriteRequestValue {
  return {
    sourceId: item.sourceId,
    filePath: item.filePath,
    keyPath: item.keyPath,
    expectedValue: item.expectedValue,
    newValue: item.newValue,
  };
}

interface PreviewParamWriteRequestValue {
  sourceId: string;
  filePath: string;
  keyPath: string;
  expectedValue: ParamJsonValue;
  newValue: ParamJsonValue;
}

export function writeRequestFor(
  item: ParamWriteItemState,
  settings: ParamWriteSettings,
): WriteParamRequest {
  return {
    ...previewRequestFor(item),
    dryRun: false,
    allowWrite: settings.allowProductionWrite,
  };
}

/** SHOW_UNCHANGED：只展示 diff 中实际变化的 YAML 键行，不渲染整份文件编辑器。 */
export const PARAM_WRITE_DIFF_CONTEXT_LINES = 3;

export interface DiffLine {
  readonly kind: 'context' | 'added' | 'removed' | 'meta';
  readonly text: string;
}

/**
 * 从服务端 unifiedDiff 提取有限上下文（前后 3 行），保留 +/- 标记。
 * 服务端 diff 已经是预览文本，这里只做裁剪，不自行解析 YAML。
 */
export function extractUnifiedDiff(unifiedDiff: string, context = PARAM_WRITE_DIFF_CONTEXT_LINES): DiffLine[] {
  const lines = unifiedDiff.replace(/\r\n/g, '\n').split('\n');
  if (lines.length === 0 || lines.every((line) => line.length === 0)) return [];
  const changeIndexes = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.startsWith('+') || line.startsWith('-'))
    .filter(({ line }) => !line.startsWith('+++') && !line.startsWith('---'))
    .map(({ index }) => index);
  if (changeIndexes.length === 0) return [];
  const included = new Set<number>();
  for (const index of changeIndexes) {
    for (let offset = -context; offset <= context; offset += 1) {
      const candidate = index + offset;
      if (candidate >= 0 && candidate < lines.length) included.add(candidate);
    }
  }
  return [...included]
    .sort((a, b) => a - b)
    .map((index) => {
      const text = lines[index] ?? '';
      const kind: DiffLine['kind'] = text.startsWith('+++') || text.startsWith('---') || text.startsWith('@@')
        ? 'meta'
        : text.startsWith('+')
          ? 'added'
          : text.startsWith('-')
            ? 'removed'
            : 'context';
      return { kind, text };
    })
    .filter((line): line is DiffLine => line !== null);
}

function envelopeError(envelope: ApiEnvelope<unknown>, fallback: string): string {
  if (envelope.ok) return fallback;
  const code: ErrorCode = envelope.error.code;
  if (code === 'WRITE_DISABLED') {
    return 'WRITE_DISABLED：未开启生产写回，或当前 workspace root 未开放写权限。文件未改动。';
  }
  return `${code}: ${envelope.error.message}。文件未改动。`;
}

export function exceptionMessage(error: unknown, fallback: string): string {
  const detail = error instanceof Error ? error.message : String(error);
  return `${fallback}：${detail}。文件未改动。`;
}

export async function previewAll(
  client: ParamWriteClient,
  items: readonly ParamWriteItemState[],
): Promise<ParamWriteState> {
  const next: ParamWriteItemState[] = items.map((item) => ({
    ...item,
    status: 'previewing',
    error: null,
    preview: null,
    confirmed: false,
    result: null,
  }));
  const results = await Promise.all(
    next.map(async (item) => {
      try {
        const envelope = await client.previewParamWrite(previewRequestFor(item));
        if (!envelope.ok) {
          return {
            ...item,
            status: 'error' as const,
            error: envelopeError(envelope, '预览失败'),
            preview: null,
          };
        }
        const data = envelope.data;
        if (data.protocol !== 2 || data.wouldWrite !== true) {
          return {
            ...item,
            status: 'error' as const,
            error: '预览响应协议不匹配（需要 protocol:2 且 wouldWrite:true）。文件未改动。',
          };
        }
        return { ...item, status: 'previewed' as const, preview: data };
      } catch (error) {
        return { ...item, status: 'error' as const, error: exceptionMessage(error, '预览失败') };
      }
    }),
  );
  const failed = results.some((item) => item.status === 'error');
  return {
    phase: failed ? 'error' : 'previewed',
    items: results,
    error: failed ? '部分参数预览失败，请检查错误后重试；任何写回都未发送。' : null,
    fileUnchanged: failed,
  };
}

/**
 * 逐项确认后才写回：只提交 confirmed 且已预览成功的条目；
 * 未确认项保持 previewed，不会发送 write 请求。
 */
export async function applyConfirmed(
  client: ParamWriteClient,
  state: ParamWriteState,
  settings: ParamWriteSettings,
): Promise<ParamWriteState> {
  const selected = state.items.filter((item) => item.confirmed && item.status === 'previewed' && item.preview);
  if (selected.length === 0) return state;
  const marked: ParamWriteItemState[] = state.items.map((item) =>
    selected.some((candidate) => candidate.key === item.key)
      ? { ...item, status: 'applying', error: null }
      : item,
  );
  const results = await Promise.all(
    marked.map(async (item) => {
      if (!selected.some((candidate) => candidate.key === item.key)) return item;
      if (!settings.allowProductionWrite) {
        return {
          ...item,
          status: 'error' as const,
          confirmed: false,
          error: 'WRITE_DISABLED：设置中未开启允许生产写回；文件未改动。',
        };
      }
      try {
        const envelope = await client.writeParam(writeRequestFor(item, settings));
        if (!envelope.ok) {
          return {
            ...item,
            status: 'error' as const,
            confirmed: false,
            error: envelopeError(envelope, '写回失败'),
          };
        }
        if (envelope.data.protocol !== 2 || envelope.data.wouldWrite !== true) {
          return {
            ...item,
            status: 'error' as const,
            confirmed: false,
            error: '写回响应协议不匹配（需要 protocol:2 且 wouldWrite:true）。文件可能未改动，请检查。',
          };
        }
        return {
          ...item,
          status: 'applied' as const,
          confirmed: false,
          result: envelope.data,
        };
      } catch (error) {
        return {
          ...item,
          status: 'error' as const,
          confirmed: false,
          error: exceptionMessage(error, '写回失败'),
        };
      }
    }),
  );
  const anyFailure = results.some((item) => item.status === 'error');
  return {
    phase: anyFailure ? 'error' : 'applied',
    items: results,
    error: anyFailure
      ? '写回失败：失败项文件未改动；成功项已落盘，请查看每项状态。'
      : null,
    fileUnchanged: anyFailure,
  };
}
