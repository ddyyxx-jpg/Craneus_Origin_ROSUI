import { ClassicPreset } from 'rete';
import type { ParamBinding } from '@rosui/ir';
import {
  BooleanControl,
  NumberControl,
  TextControl,
  type RosuiControl,
} from '../controls';
import {
  decodeGroupPayload,
  decodeParamPayload,
  encodeGroupPayload,
  encodeParamPayload,
  ParamSourceRef,
  resolveSourceValue,
  type OpenParamWrite,
  type OpenVscode,
  type ParamGroupPayload,
  type ParamPayload,
  type ParamSourceValue,
} from './model';
import { getParamNodeOpenVscode, getParamNodeOpenWrite, getParamNodeValue } from './injection';

const SOCKET_TYPE = 'string';

export interface ParamNodeOptions {
  readonly onOpenVscode?: OpenVscode;
  /** 可选单键写回入口；未给出时走 paramNodes/injection 的 App 注入回调。 */
  readonly onOpenWrite?: OpenParamWrite;
  /** 当前值由 App 订阅 ROS 后注入；未给出时走 paramNodes/injection 的解析器。 */
  readonly getValue?: (source: ParamSourceRef) => unknown;
  /** 消费节点绑定了哪些来源；按顺序展示。 */
  readonly sources?: readonly ParamSourceValue[];
}

function openVscodeFor(options: ParamNodeOptions): OpenVscode {
  return (request) => (options.onOpenVscode ?? getParamNodeOpenVscode())(request);
}

function openWriteFor(options: ParamNodeOptions): OpenParamWrite {
  return (request) => (options.onOpenWrite ?? getParamNodeOpenWrite())(request);
}

function currentValueOf(source: ParamSourceRef, getValue?: (source: ParamSourceRef) => unknown): string | number | boolean {
  const resolved = getValue ? getValue(source) : getParamNodeValue(source);
  const value = resolveSourceValue(source, resolved);
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value;
  return JSON.stringify(value);
}

/** 参数来源节点：展示单一 YAML key 的位置、类型、当前值和 keyPath。 */
export class ParamValueNode extends ClassicPreset.Node {
  readonly spec = {
    type: 'ParamValue',
    label: 'ParamValue',
    inputKey: 'source',
    inputLabel: 'source',
    widget: 'text',
    valueType: 'string',
    initial: '',
  } as const;
  source: ParamSourceRef;
  readonly onOpenVscode: OpenVscode;
  readonly onOpenWrite: OpenParamWrite;
  readonly getValue?: (source: ParamSourceRef) => unknown;
  readonly control: RosuiControl;
  restoredBinding?: ParamBinding;

  constructor(source: ParamSourceValue, options: ParamNodeOptions = {}) {
    const ref = source instanceof ParamSourceRef ? source : new ParamSourceRef(source);
    super(ref.name || 'ParamValue');
    this.source = ref;
    this.onOpenVscode = openVscodeFor(options);
    this.onOpenWrite = openWriteFor(options);
    this.getValue = options.getValue;
    const current = currentValueOf(this.source, this.getValue);
    if (typeof current === 'number') {
      this.control = new NumberControl({ initial: current });
    } else if (typeof current === 'boolean') {
      this.control = new BooleanControl({ initial: current });
    } else {
      this.control = new TextControl({ initial: current });
    }
    const socket = new ClassicPreset.Socket(SOCKET_TYPE);
    const input = new ClassicPreset.Input(socket, this.spec.inputLabel);
    input.addControl(this.control);
    this.addInput(this.spec.inputKey, input);
    this.addOutput('out', new ClassicPreset.Output(socket, 'out'));
  }

  currentValue(): string | number | boolean {
    return currentValueOf(this.source, this.getValue);
  }

  openInVscode(): void {
    this.onOpenVscode(this.source.openRequest());
  }

  openWrite(): void {
    const current = this.currentValue();
    this.onOpenWrite({
      source: this.source,
      expectedValue: this.source.value,
      newValue: current,
    });
  }

  private payload(): ParamPayload {
    return { version: 1, source: this.source, currentValue: this.currentValue() };
  }

  toParamBinding(): ParamBinding {
    const encoded = encodeParamPayload(this.payload());
    if (this.restoredBinding) return { ...this.restoredBinding, value: encoded };
    return {
      node: this.id,
      param: this.spec.inputKey,
      valueType: 'string',
      mode: 'static',
      widget: 'json',
      value: encoded,
    };
  }

  /**
   * GraphIR 不携带 sourceRef 字段：source DTO 以字符串载荷藏在 ParamBinding.value，
   * 这里严格按 GraphIR v1 字段解码，不修改 packages/ir 的 schema。
   */
  applyParamBinding(binding: ParamBinding): void {
    this.restoredBinding = binding;
    const payload = decodeParamPayload(binding.value);
    if (!payload) return;
    this.source = new ParamSourceRef(payload.source);
    const value = payload.currentValue ?? this.source.value;
    if (typeof value === 'number' && this.control.kind === 'number') {
      this.control.setValue(value);
    } else if (typeof value === 'boolean' && this.control.kind === 'boolean') {
      this.control.setValue(value);
    } else if ((typeof value === 'string' || typeof value === 'number') && this.control.kind === 'text') {
      this.control.setValue(String(value));
    }
  }
}

/** 参数组节点：按 ROS 命名空间/YAML 顶层组展示来源集合。 */
export class ParamGroupNode extends ClassicPreset.Node {
  readonly spec = {
    type: 'ParamGroup',
    label: 'ParamGroup',
    inputKey: 'group',
    inputLabel: 'group',
    widget: 'text',
    valueType: 'string',
    initial: '',
  } as const;
  group: string | null;
  sources: readonly ParamSourceRef[];
  readonly onOpenVscode: OpenVscode;
  readonly onOpenWrite: OpenParamWrite;
  readonly getValue?: (source: ParamSourceRef) => unknown;
  restoredBinding?: ParamBinding;

  constructor(group: string | null, sources: readonly ParamSourceValue[], options: ParamNodeOptions = {}) {
    super(group ?? '(root)');
    this.group = group;
    this.sources = sources.map((source) =>
      source instanceof ParamSourceRef ? source : new ParamSourceRef(source),
    );
    this.onOpenVscode = openVscodeFor(options);
    this.onOpenWrite = openWriteFor(options);
    this.getValue = options.getValue;
    const socket = new ClassicPreset.Socket(SOCKET_TYPE);
    this.addInput(this.spec.inputKey, new ClassicPreset.Input(socket, this.spec.inputLabel));
    this.addOutput('out', new ClassicPreset.Output(socket, 'out'));
  }

  openInVscode(source: ParamSourceRef): void {
    this.onOpenVscode(source.openRequest());
  }

  openWrite(source: ParamSourceRef): void {
    const current = this.valueFor(source);
    this.onOpenWrite({ source, expectedValue: source.value, newValue: current });
  }

  valueFor(source: ParamSourceRef): string | number | boolean {
    return currentValueOf(source, this.getValue);
  }

  private payload(): ParamGroupPayload {
    return { version: 1, group: this.group, sources: this.sources };
  }

  toParamBinding(): ParamBinding {
    const encoded = encodeGroupPayload(this.payload());
    if (this.restoredBinding) return { ...this.restoredBinding, value: encoded };
    return {
      node: this.id,
      param: this.spec.inputKey,
      valueType: 'string',
      mode: 'static',
      widget: 'json',
      value: encoded,
    };
  }

  applyParamBinding(binding: ParamBinding): void {
    this.restoredBinding = binding;
    const payload = decodeGroupPayload(binding.value);
    if (!payload) return;
    this.group = payload.group;
    this.sources = payload.sources.map((source) => new ParamSourceRef(source));
  }
}

/** 消费节点可附着的来源清单；节点本身保持 IR 可序列化，不修改 packages/ir。 */
export interface ParamConsumerData {
  readonly sources: readonly ParamSourceValue[];
  readonly onOpenVscode?: OpenVscode;
  readonly onOpenWrite?: OpenParamWrite;
  readonly getValue?: (source: ParamSourceRef) => unknown;
}

/** 把来源清单附加到任意现有节点；仅存数据，不改变节点的 sockets/IR 形态。 */
export function attachParamSources<T extends ClassicPreset.Node>(
  node: T,
  data: ParamConsumerData,
): T & { paramConsumer: ParamConsumer } {
  const consumer = new ParamConsumer(data);
  Object.defineProperty(node, 'paramConsumer', { value: consumer, configurable: true });
  return node as T & { paramConsumer: ParamConsumer };
}

export function paramConsumerOf(node: ClassicPreset.Node): ParamConsumer | undefined {
  return (node as ClassicPreset.Node & { paramConsumer?: ParamConsumer }).paramConsumer;
}

/** 消费节点参数清单：超过 6 条可折叠/搜索，点击条目调用注入的 VSCode 回调。 */
export class ParamConsumer {
  readonly sources: readonly ParamSourceRef[];
  readonly onOpenVscode: OpenVscode;
  readonly onOpenWrite: OpenParamWrite;
  readonly getValue?: (source: ParamSourceRef) => unknown;

  constructor(data: ParamConsumerData) {
    this.sources = data.sources.map((source) =>
      source instanceof ParamSourceRef ? source : new ParamSourceRef(source),
    );
    this.onOpenVscode = data.onOpenVscode ?? getParamNodeOpenVscode();
    this.onOpenWrite = data.onOpenWrite ?? getParamNodeOpenWrite();
    this.getValue = data.getValue;
  }

  valueFor(source: ParamSourceRef): string | number | boolean {
    return currentValueOf(source, this.getValue);
  }

  openInVscode(source: ParamSourceRef): void {
    this.onOpenVscode(source.openRequest());
  }

  openWrite(source: ParamSourceRef): void {
    const current = this.valueFor(source);
    this.onOpenWrite({ source, expectedValue: source.value, newValue: current });
  }
}
