import type {
  ApiEnvelope,
  ErrorCode,
} from '../services/agentClient';
import type {
  M2Client,
  PlanExecutionData,
  ProcessInfo,
  StartExecutionData,
} from '../services/m2Client';
import type { M2Settings } from '../settings';

export type RunTemplateId = 'build' | 'launch' | 'node' | 'visualizer';
export type VisualizerId = 'rviz' | 'gazebo' | 'none';

/** 前端只保留并展示最近 500 行日志；后端环形缓冲仍为 2000 行。 */
export const LOG_DISPLAY_LIMIT = 500;

export const RUN_TEMPLATES: ReadonlyArray<{
  id: RunTemplateId;
  label: string;
}> = [
  { id: 'build', label: 'Build (colcon)' },
  { id: 'launch', label: 'Launch (ros2 launch)' },
  { id: 'node', label: 'Node (ros2 run)' },
  { id: 'visualizer', label: 'Visualizer' },
];

export const RUN_VISUALIZERS: ReadonlyArray<{
  id: VisualizerId;
  label: string;
}> = [
  { id: 'rviz', label: 'rviz' },
  { id: 'gazebo', label: 'gazebo' },
  { id: 'none', label: 'None' },
];

export type RunPhase =
  | 'idle'
  | 'planning'
  | 'planned'
  | 'confirming'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'error';

export interface RunFormValues {
  templateId: RunTemplateId;
  packageName: string;
  launchFile: string;
  nodeName: string;
  visualizer: VisualizerId;
}

export const DEFAULT_RUN_FORM: RunFormValues = Object.freeze({
  templateId: 'build',
  packageName: '',
  launchFile: '',
  nodeName: '',
  visualizer: 'rviz',
});

export interface RunPlanView {
  argv: string[];
  cwd: string;
  warnings: string[];
  effectiveDryRun: boolean;
}

export interface RunProcessView {
  processId: string;
  templateId: string;
  argv: string[];
  cwd: string;
  pid: number;
  startedAt: string;
}

export interface ExecutionLogView {
  seq: number;
  stream: string;
  text: string;
  at: string;
}

export interface RunSnapshot {
  phase: RunPhase;
  form: RunFormValues;
  plan: RunPlanView | null;
  process: RunProcessView | null;
  processes: RunProcessView[];
  output: string;
  logs: ExecutionLogView[];
  logCursor: number;
  logTruncated: boolean;
  exitCode: number | null;
  error: string | null;
  errorCode: ErrorCode | null;
}

export const INITIAL_RUN_SNAPSHOT: RunSnapshot = Object.freeze({
  phase: 'idle',
  form: DEFAULT_RUN_FORM,
  plan: null,
  process: null,
  processes: [],
  output: '',
  logs: [],
  logCursor: 0,
  logTruncated: false,
  exitCode: null,
  error: null,
  errorCode: null,
});

export interface RunCapabilities {
  planEnabled: boolean;
  executeEnabled: boolean;
  stopEnabled: boolean;
  confirmRequired: boolean;
  writeDisabled: boolean;
}

export function effectiveDryRun(settings: M2Settings): boolean {
  return settings.executionDryRun !== false;
}

export function buildPlanRequest(root: string, form: RunFormValues) {
  const base = { workspaceRoot: root, templateId: form.templateId };
  if (form.templateId === 'launch') {
    return {
      ...base,
      packageName: form.packageName.trim(),
      launchFile: form.launchFile.trim(),
    };
  }
  if (form.templateId === 'node') {
    return { ...base, packageName: form.packageName.trim(), nodeName: form.nodeName.trim() };
  }
  if (form.templateId === 'visualizer') {
    return { ...base, visualizer: form.visualizer };
  }
  return base;
}

export type PlanPreviewData = Pick<PlanExecutionData, 'argv' | 'cwd'> &
  Partial<Pick<PlanExecutionData, 'warnings'>>;

export function planView(data: PlanPreviewData, settings: M2Settings): RunPlanView {
  return {
    argv: [...data.argv],
    cwd: data.cwd,
    warnings: [...(data.warnings ?? [])],
    effectiveDryRun: effectiveDryRun(settings),
  };
}

export function processView(process: ProcessInfo): RunProcessView {
  return {
    processId: process.processId,
    templateId: process.templateId,
    argv: [...process.argv],
    cwd: process.cwd,
    pid: process.pid,
    startedAt: process.startedAt,
  };
}

export function startedView(data: Extract<StartExecutionData, { dryRun: false }>): RunProcessView {
  return {
    processId: data.processId,
    templateId: data.templateId,
    argv: [...data.argv],
    cwd: data.cwd,
    pid: data.pid,
    startedAt: data.startedAt,
  };
}

export function capabilities(
  phase: RunPhase,
  settings: M2Settings,
  hasPlan: boolean,
  hasProcess: boolean,
): RunCapabilities {
  const dryRun = effectiveDryRun(settings);
  const busy = phase === 'planning' || phase === 'starting' || phase === 'stopping';
  return {
    planEnabled: !busy,
    executeEnabled: hasPlan && !busy && phase !== 'running',
    stopEnabled: hasProcess && !busy && phase === 'running',
    confirmRequired: hasPlan && !dryRun,
    // dryRun=false 与 settings.executionDryRun=true 互斥，因此主动选择 live 时 never 命中。
    writeDisabled: false,
  };
}

export function processExited(
  snapshot: RunSnapshot,
  processes: readonly ProcessInfo[],
): Partial<RunSnapshot> | null {
  if (snapshot.phase !== 'running' || !snapshot.process) return null;
  const current = processes.find((item) => item.processId === snapshot.process?.processId);
  if (current?.running) return null;
  return {
    phase: 'idle',
    process: null,
    output: appendOutput(snapshot.output, [
      `process ${snapshot.process.processId} exited exitCode=${String(current?.exitCode ?? null)}`,
    ]),
  };
}

/** 后端 nextSeq 是“下一条待分配序号”；最后已消费 seq 是 nextSeq - 1。 */
export function nextLogCursor(currentCursor: number, nextSeq: number): number {
  return Math.max(currentCursor, nextSeq - 1);
}

/** 追加日志并按 seq 去重：只接收 seq 大于当前最后 seq 的行，再统一截断到展示上限。 */
export function appendLogs(previous: readonly ExecutionLogView[], added: readonly ExecutionLogView[]): ExecutionLogView[] {
  const lastSeq = previous.reduce((max, line) => Math.max(max, line.seq), 0);
  const result = [...previous];
  for (const line of added) {
    const currentLast = result.reduce((max, item) => Math.max(max, item.seq), lastSeq);
    if (line.seq <= currentLast) continue;
    result.push({ ...line });
  }
  return result.slice(-LOG_DISPLAY_LIMIT);
}

export interface LogScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

/** 距底部 threshold 内视为跟随模式；新日志到达时只有该模式才自动滚到底。 */
export function shouldFollowLogs(
  { scrollHeight, scrollTop, clientHeight }: LogScrollMetrics,
  threshold = 40,
): boolean {
  return scrollHeight - scrollTop - clientHeight <= threshold;
}

/** 单个运行面板的日志轮询门：在途请求未 settle 前拒绝重复触发。 */
export function createLogPollGate<T>() {
  let busy = false;
  return {
    get busy(): boolean {
      return busy;
    },
    async run(task: () => Promise<T>): Promise<T | null> {
      if (busy) return null;
      busy = true;
      try {
        return await task();
      } finally {
        busy = false;
      }
    },
  };
}

export function appendOutput(previous: string, lines: string[]): string {
  const next = [...previous.split('\n').filter((line) => line.length > 0), ...lines];
  return next.slice(-200).join('\n');
}

export function describeEnvelopeError<T>(
  envelope: ApiEnvelope<T>,
  fallback: string,
): { message: string; code: ErrorCode | null } {
  if (envelope.ok) return { message: fallback, code: null };
  const code = envelope.error.code;
  const message = code === 'WRITE_DISABLED'
    ? 'WRITE_DISABLED: real execution is locked by settings (executionDryRun=false and explicit confirmation required)'
    : `${code}: ${envelope.error.message}`;
  return { message, code };
}

export interface ExecutionClient {
  planExecution: M2Client['planExecution'];
  startExecution: M2Client['startExecution'];
  stopExecution: M2Client['stopExecution'];
  listProcesses: M2Client['listProcesses'];
  executionLogs: M2Client['executionLogs'];
}
