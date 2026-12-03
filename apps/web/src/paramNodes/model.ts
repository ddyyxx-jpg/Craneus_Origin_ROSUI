import type { ParamValueType } from '@rosui/ir';

/** M6 Phase 2-M1：与 workspace-agent `ParamSourceRef` DTO 一致的只读参数来源描述。 */
export interface ParamSourceValue {
  readonly sourceId?: string;
  readonly filePath: string;
  readonly relativePath?: string;
  readonly line: number;
  readonly column: number;
  readonly keyPath: string;
  readonly group?: string | null;
  readonly name?: string;
  readonly valueType: ParamSourceValueType;
  readonly value: ParamSourceJsonValue;
  readonly editableInVscode?: boolean;
}

export type ParamSourceValueType =
  | 'double'
  | 'integer'
  | 'boolean'
  | 'string'
  | 'string_array'
  | 'double_array'
  | 'nested'
  | 'unknown';

export type ParamSourceJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly ParamSourceJsonValue[]
  | { readonly [key: string]: ParamSourceJsonValue };

/** GraphIR 兼容的编码载荷：字段与 ParamBinding 静态值保持一一对应。 */
export interface ParamPayload {
  readonly version: 1;
  readonly source: ParamSourceValue;
  readonly currentValue?: number | string | boolean | readonly (number | string)[];
}

export interface ParamGroupPayload {
  readonly version: 1;
  readonly group: string | null;
  readonly sources: readonly ParamSourceValue[];
}

export function encodeParamPayload(payload: ParamPayload): string {
  return JSON.stringify(payload);
}

export function decodeParamPayload(value: unknown): ParamPayload | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.source)) return undefined;
    const source = parsed.source as unknown as ParamSourceValue;
    if (typeof source.filePath !== 'string' || typeof source.keyPath !== 'string') return undefined;
    const currentValue = parsed.currentValue;
    return {
      version: 1,
      source,
      currentValue:
        typeof currentValue === 'number' || typeof currentValue === 'string' || typeof currentValue === 'boolean'
          ? currentValue
          : Array.isArray(currentValue) && currentValue.every((item) => typeof item === 'number' || typeof item === 'string')
            ? (currentValue as readonly (number | string)[])
            : undefined,
    };
  } catch {
    return undefined;
  }
}

export function encodeGroupPayload(payload: ParamGroupPayload): string {
  return JSON.stringify(payload);
}

export function decodeGroupPayload(value: unknown): ParamGroupPayload | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.sources)) return undefined;
    return {
      version: 1,
      group: typeof parsed.group === 'string' ? parsed.group : null,
      sources: parsed.sources as unknown as ParamSourceValue[],
    };
  } catch {
    return undefined;
  }
}

/** VSCode 打开请求；由 App 集成注入实现，节点层不触碰 HTTP/token。 */
export interface OpenVscodeRequest {
  readonly path: string;
  readonly line: number;
  readonly column: number;
}

export type OpenVscode = (request: OpenVscodeRequest) => void;

/** M2 S3：单键写回入口由宿主/App 注入，节点层只持有回调，不做 IO。 */
export interface ParamWriteRequest {
  readonly source: ParamSourceRef;
  readonly expectedValue: ParamSourceJsonValue;
  readonly newValue: ParamSourceJsonValue;
}

export type OpenParamWrite = (request: ParamWriteRequest) => void;

export interface ParamGroupEntry {
  readonly group: string | null;
  readonly sources: readonly ParamSourceRef[];
}

const VALUE_TYPES = new Set<ParamSourceValueType>([
  'double',
  'integer',
  'boolean',
  'string',
  'string_array',
  'double_array',
  'nested',
  'unknown',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 校验并规范化来源；非法 DTO（行/列 <1、路径空、类型未知）直接拒绝。 */
export function normalizeParamSource(input: ParamSourceValue): ParamSourceValue {
  const filePath = input.filePath.trim();
  const keyPath = input.keyPath.trim();
  if (!filePath || !keyPath || !Number.isInteger(input.line) || input.line < 1) {
    throw new Error('参数来源需要 filePath、keyPath 与 1-based line');
  }
  if (!Number.isInteger(input.column) || input.column < 1) {
    throw new Error('参数来源 column 必须是 1-based 整数');
  }
  if (!VALUE_TYPES.has(input.valueType)) {
    throw new Error(`未知参数来源类型：${String(input.valueType)}`);
  }
  return {
    sourceId: input.sourceId?.trim() || undefined,
    filePath,
    relativePath: input.relativePath?.trim() || undefined,
    line: input.line,
    column: input.column,
    keyPath,
    group: input.group ?? null,
    name: input.name?.trim() || keyPath.split('.').pop() || keyPath,
    valueType: input.valueType,
    value: input.value,
    editableInVscode: input.editableInVscode ?? true,
  };
}

/** 只读参数来源值对象；供 ParamValueNode/ParamGroupNode 展示并生成 VSCode 请求。 */
export class ParamSourceRef {
  readonly sourceId?: string;
  readonly filePath: string;
  readonly relativePath?: string;
  readonly line: number;
  readonly column: number;
  readonly keyPath: string;
  readonly group: string | null;
  readonly name: string;
  readonly valueType: ParamSourceValueType;
  readonly value: ParamSourceJsonValue;
  readonly editableInVscode: boolean;

  constructor(input: ParamSourceValue) {
    const normalized = normalizeParamSource(input);
    this.sourceId = normalized.sourceId;
    this.filePath = normalized.filePath;
    this.relativePath = normalized.relativePath;
    this.line = normalized.line;
    this.column = normalized.column;
    this.keyPath = normalized.keyPath;
    this.group = normalized.group ?? null;
    this.name = normalized.name ?? this.keyPath.split('.').pop() ?? this.keyPath;
    this.valueType = normalized.valueType;
    this.value = normalized.value ?? null;
    this.editableInVscode = normalized.editableInVscode ?? true;
  }

  /** 给注入回调的请求；1-based 行列原样透传，不拼接 shell 命令。 */
  openRequest(): OpenVscodeRequest {
    return { path: this.filePath, line: this.line, column: this.column };
  }

  /** GraphIR 不承载 sourceRef：只序列化可在 IR 中表达的静态预览值。 */
  previewValue(): number | string | boolean | readonly (number | string)[] {
    const value = this.value;
    if (value === null) return '';
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) {
      return value
        .filter((item): item is number | string => typeof item === 'number' || typeof item === 'string')
        .slice();
    }
    return JSON.stringify(value);
  }

  previewValueType(): ParamValueType {
    switch (this.valueType) {
      case 'double':
        return 'double';
      case 'integer':
        return 'integer';
      case 'boolean':
        return 'boolean';
      case 'string':
        return 'string';
      case 'string_array':
      case 'double_array':
      case 'nested':
      case 'unknown':
        return 'string';
    }
  }

  previewWidget(): 'number' | 'text' | 'boolean' {
    if (this.valueType === 'double' || this.valueType === 'integer') return 'number';
    if (this.valueType === 'boolean') return 'boolean';
    return 'text';
  }
}

/** 按 group 聚合来源；用 Map 保留首次出现顺序，空组统一为 null。 */
export function groupParamSources(sources: readonly ParamSourceValue[]): ParamGroupEntry[] {
  const groups = new Map<string | null, ParamSourceRef[]>();
  for (const input of sources) {
    const source = input instanceof ParamSourceRef ? input : new ParamSourceRef(input);
    const key = source.group;
    const list = groups.get(key) ?? [];
    list.push(source);
    groups.set(key, list);
  }
  return [...groups].map(([group, list]) => ({ group, sources: list }));
}

/** 消费节点参数清单的过滤：超过 6 条时面板默认折叠，仍可按 keyPath/文件/类型搜索。 */
export function filterParamSources(sources: readonly ParamSourceRef[], query: string): ParamSourceRef[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...sources];
  return sources.filter((source) =>
    [source.keyPath, source.name, source.relativePath ?? '', source.filePath, source.valueType]
      .some((field) => field.toLowerCase().includes(needle)),
  );
}

/** 分组清单的扁平展示顺序，供 e2e 与 React 渲染共享同一份可见结果。 */
export function flattenGroups(groups: readonly ParamGroupEntry[]): ParamSourceRef[] {
  return groups.flatMap((entry) => entry.sources);
}

/** 运行时按 keyPath 读取当前值：未连接 ROS 时保持来源索引里的值。 */
export function resolveSourceValue(source: ParamSourceRef, current: unknown): ParamSourceJsonValue {
  if (typeof current === 'number' || typeof current === 'string' || typeof current === 'boolean' || current === null) {
    return current;
  }
  if (Array.isArray(current) && current.every((item) => typeof item === 'number' || typeof item === 'string')) {
    return current;
  }
  if (isRecord(current) && current.value !== undefined) {
    const nested = current.value;
    if (typeof nested === 'number' || typeof nested === 'string' || typeof nested === 'boolean' || nested === null) {
      return nested;
    }
  }
  return source.value;
}

/** 面板折叠阈值（超出 6 条显示搜索框并默认折叠）。 */
export const PARAM_LIST_COLLAPSE_THRESHOLD = 6;
