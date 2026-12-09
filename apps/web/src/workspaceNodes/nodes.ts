import { ClassicPreset } from 'rete';
import type { ParamBinding } from '@rosui/ir';
import type { DriverInfo, TopicInfo } from '../services/m3Client';
import type { ParamSourceRef } from '../services/agentClient';

const SOCKET_TYPE = 'string';

export type WorkspaceNodePayload =
  | { kind: 'param'; sources: ParamSourceRef[] }
  | { kind: 'driver'; driver: DriverInfo }
  | { kind: 'topic'; topic: TopicInfo };

export type StartDriver = (driver: DriverInfo) => void;

let startDriver: StartDriver = () => undefined;

/** App 注入驱动启动入口；节点层不直接发网络请求，默认 no-op 保持 dry-run 安全。 */
export function setWorkspaceNodeStartDriver(callback: StartDriver): () => void {
  startDriver = callback;
  return () => {
    if (startDriver === callback) startDriver = () => undefined;
  };
}

export function getWorkspaceNodeStartDriver(): StartDriver {
  return (driver) => startDriver(driver);
}

export interface WorkspaceNodeOptions {
  readonly onStartDriver?: StartDriver;
}

interface WorkspaceNodeSpec {
  readonly type: 'WorkspaceParam' | 'WorkspaceDriver' | 'WorkspaceTopic';
  readonly label: string;
  readonly inputKey: string;
}

abstract class WorkspaceNode extends ClassicPreset.Node {
  readonly spec: WorkspaceNodeSpec;
  restoredBinding?: ParamBinding;

  protected constructor(spec: WorkspaceNodeSpec) {
    super(spec.label);
    this.spec = spec;
    const socket = new ClassicPreset.Socket(SOCKET_TYPE);
    this.addInput(spec.inputKey, new ClassicPreset.Input(socket, spec.inputKey));
    this.addOutput('out', new ClassicPreset.Output(socket, 'out'));
  }

  protected toBinding(param: string, payload: WorkspaceNodePayload): ParamBinding {
    const value = JSON.stringify(payload);
    if (this.restoredBinding) return { ...this.restoredBinding, value };
    return {
      node: this.id,
      param,
      valueType: 'string',
      mode: 'static',
      widget: 'json',
      value,
    };
  }

  protected applyPayloadBinding(binding: ParamBinding): WorkspaceNodePayload | null {
    this.restoredBinding = binding;
    if (typeof binding.value !== 'string') return null;
    try {
      const parsed: unknown = JSON.parse(binding.value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const record = parsed as Record<string, unknown>;
      if (record.kind === 'param' && Array.isArray(record.sources)) return { kind: 'param', sources: record.sources as ParamSourceRef[] };
      if (record.kind === 'driver' && record.driver) return { kind: 'driver', driver: record.driver as DriverInfo };
      if (record.kind === 'topic' && record.topic) return { kind: 'topic', topic: record.topic as TopicInfo };
      return null;
    } catch {
      return null;
    }
  }
}

/** 参数树节点：来源来自 workspace/dataStore 的 snapshot，IR 只存 JSON payload。 */
export class WorkspaceParamNode extends WorkspaceNode {
  sources: ParamSourceRef[];

  constructor(sources: ParamSourceRef[] = []) {
    super({ type: 'WorkspaceParam', label: 'WorkspaceParam', inputKey: 'param' });
    this.sources = sources;
  }

  toParamBinding(): ParamBinding {
    return this.toBinding(this.spec.inputKey, { kind: 'param', sources: this.sources });
  }

  applyParamBinding(binding: ParamBinding): void {
    const payload = this.applyPayloadBinding(binding);
    if (payload?.kind === 'param') this.sources = payload.sources;
  }
}

/** 驱动卡片节点：启动走 App 注入回调，未注入时 no-op。 */
export class WorkspaceDriverNode extends WorkspaceNode {
  driver: DriverInfo;
  readonly onStartDriver: StartDriver;

  constructor(driver: DriverInfo, options: WorkspaceNodeOptions = {}) {
    super({ type: 'WorkspaceDriver', label: 'WorkspaceDriver', inputKey: 'driver' });
    this.driver = driver;
    this.onStartDriver = options.onStartDriver ?? getWorkspaceNodeStartDriver();
  }

  start(): void {
    if (!this.driver.enabled) return;
    this.onStartDriver(this.driver);
  }

  toParamBinding(): ParamBinding {
    return this.toBinding(this.spec.inputKey, { kind: 'driver', driver: this.driver });
  }

  applyParamBinding(binding: ParamBinding): void {
    const payload = this.applyPayloadBinding(binding);
    if (payload?.kind === 'driver') this.driver = payload.driver;
  }
}

/** 话题卡片节点：只展示 scanTopics 快照与 QoS 警告。 */
export class WorkspaceTopicNode extends WorkspaceNode {
  topic: TopicInfo;

  constructor(topic: TopicInfo) {
    super({ type: 'WorkspaceTopic', label: 'WorkspaceTopic', inputKey: 'topic' });
    this.topic = topic;
  }

  toParamBinding(): ParamBinding {
    return this.toBinding(this.spec.inputKey, { kind: 'topic', topic: this.topic });
  }

  applyParamBinding(binding: ParamBinding): void {
    const payload = this.applyPayloadBinding(binding);
    if (payload?.kind === 'topic') this.topic = payload.topic;
  }
}
