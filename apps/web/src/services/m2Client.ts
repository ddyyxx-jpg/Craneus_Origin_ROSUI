import type { AgentTransport, ApiEnvelope, ParamJsonValue } from './agentClient';

export type M2ProtocolData = { protocol: 2 };

export interface PreviewParamWriteRequest {
  sourceId: string;
  filePath: string;
  keyPath: string;
  expectedValue: ParamJsonValue;
  newValue: ParamJsonValue;
}

export interface PreviewParamWriteData extends M2ProtocolData {
  sourceId: string;
  keyPath: string;
  line: number;
  column: number;
  before: ParamJsonValue;
  after: ParamJsonValue;
  unifiedDiff: string;
  wouldWrite: true;
}

export interface WriteParamRequest extends PreviewParamWriteRequest {
  dryRun?: boolean;
  allowWrite?: boolean;
}

export interface WriteParamData extends M2ProtocolData {
  sourceId: string;
  rewrittenPath: string;
  backupPath: string | null;
  bytesWritten: number;
  wouldWrite: boolean;
}

export interface PlanExecutionRequest {
  workspaceRoot: string;
  templateId: string;
  packageName?: string;
  launchFile?: string;
  nodeName?: string;
  visualizer?: string;
}

export interface PlanExecutionData extends M2ProtocolData {
  templateId: string;
  argv: string[];
  cwd: string;
  env: Record<string, string>;
  dryRun: true;
  warnings: string[];
}

export interface StartExecutionRequest extends PlanExecutionRequest {
  dryRun?: boolean;
  allowExecute?: boolean;
}

export interface StartExecutionDryRunData extends PlanExecutionData {}

export interface StartExecutionStartedData extends M2ProtocolData {
  processId: string;
  templateId: string;
  argv: string[];
  cwd: string;
  dryRun: false;
  startedAt: string;
  pid: number;
}

export type StartExecutionData = StartExecutionDryRunData | StartExecutionStartedData;

export interface StopExecutionRequest {
  processId: string;
}

export interface StopExecutionData extends M2ProtocolData {
  processId: string;
  stopped: boolean;
  exitCode: number | null;
}

export interface ProcessInfo {
  processId: string;
  templateId: string;
  argv: string[];
  cwd: string;
  pid: number;
  startedAt: string;
  running: boolean;
  exitCode: number | null;
}

export interface ListProcessesData extends M2ProtocolData {
  processes: ProcessInfo[];
}

export interface ExecutionLogRequest {
  processId: string;
  after?: number;
}

export interface ExecutionLogLine {
  seq: number;
  stream: string;
  text: string;
  at: string;
}

export interface ExecutionLogsData {
  protocol: 4;
  processId: string;
  lines: ExecutionLogLine[];
  nextSeq: number;
  running: boolean;
  exitCode: number | null;
  truncated: boolean;
}

export interface M2Client {
  previewParamWrite(req: PreviewParamWriteRequest): Promise<ApiEnvelope<PreviewParamWriteData>>;
  writeParam(req: WriteParamRequest): Promise<ApiEnvelope<WriteParamData>>;
  planExecution(req: PlanExecutionRequest): Promise<ApiEnvelope<PlanExecutionData>>;
  startExecution(req: StartExecutionRequest): Promise<ApiEnvelope<StartExecutionData>>;
  stopExecution(req: StopExecutionRequest): Promise<ApiEnvelope<StopExecutionData>>;
  listProcesses(): Promise<ApiEnvelope<ListProcessesData>>;
  executionLogs(req: ExecutionLogRequest): Promise<ApiEnvelope<ExecutionLogsData>>;
}

export function createM2Client(transport: AgentTransport): M2Client {
  return {
    previewParamWrite: (req) =>
      transport.request<PreviewParamWriteData>('POST', '/api/param/write/preview', req),
    writeParam: (req) => transport.request<WriteParamData>('POST', '/api/param/write', req),
    planExecution: (req) => transport.request<PlanExecutionData>('POST', '/api/execution/plan', req),
    startExecution: (req) =>
      transport.request<StartExecutionData>('POST', '/api/execution/start', req),
    stopExecution: (req) =>
      transport.request<StopExecutionData>('POST', '/api/execution/stop', req),
    listProcesses: () => transport.request<ListProcessesData>('GET', '/api/execution/processes'),
    executionLogs: (req) =>
      transport.request<ExecutionLogsData>('POST', '/api/execution/logs', req),
  };
}
