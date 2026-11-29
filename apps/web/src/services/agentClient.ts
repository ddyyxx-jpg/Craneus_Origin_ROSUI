export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'ROOT_NOT_ALLOWED'
  | 'PATH_ESCAPE'
  | 'NOT_FOUND'
  | 'SCAN_FAILED'
  | 'VSCODE_NOT_FOUND'
  | 'PROJECT_INVALID'
  | 'WRITE_DISABLED'
  | 'BAD_REQUEST';

export interface ApiError {
  code: ErrorCode;
  message: string;
  detail?: unknown;
}

export type ApiEnvelope<T> = { ok: true; data: T; error?: undefined } | { ok: false; data?: undefined; error: ApiError };

export type ParamSourceValueType =
  | 'double'
  | 'integer'
  | 'boolean'
  | 'string'
  | 'string_array'
  | 'double_array'
  | 'nested'
  | 'unknown';

export type ParamJsonValue = null | boolean | number | string | ParamJsonValue[] | { [key: string]: ParamJsonValue };

export interface RecentWorkspace {
  workspaceId: string;
  root: string;
  label: string;
  lastOpenedAt: string;
}

export interface WorkspaceSnapshot {
  workspaceId: string;
  root: string;
  packages: PackageInfo[];
  launchFiles: LaunchInfo[];
  parameterFiles: ParamFileInfo[];
  paramSources: ParamSourceRef[];
  diagnostics: Diagnostic[];
  scannedAt: string;
}

export interface PackageInfo {
  name: string;
  path: string;
  relativePath: string;
  buildType: string | null;
  version: string | null;
  ignored: boolean;
  launchFiles: LaunchInfo[];
  parameterFiles: ParamFileInfo[];
  diagnostics: Diagnostic[];
}

export interface LaunchInfo {
  id: string;
  path: string;
  relativePath: string;
  packageName: string | null;
  kind: 'python' | 'xml' | 'yaml' | 'unknown';
  size: number;
  modifiedAt: string;
  enabled: boolean;
}

export interface ParamFileInfo {
  id: string;
  path: string;
  relativePath: string;
  packageName: string | null;
  size: number;
  modifiedAt: string;
  parseStatus: 'ok' | 'partial' | 'failed';
  paramCount: number;
  sourceIds: string[];
}

export interface ParamSourceRef {
  sourceId: string;
  filePath: string;
  relativePath: string;
  line: number;
  column: number;
  keyPath: string;
  group: string | null;
  name: string;
  valueType: ParamSourceValueType;
  value: ParamJsonValue;
  editableInVscode: boolean;
}

export interface Diagnostic {
  id: string;
  rule: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  file: string | null;
  line: number | null;
  column: number | null;
  hint: string | null;
}

export interface WorkspaceOpenResult {
  workspaceId: string;
  root: string;
  snapshot: WorkspaceSnapshot;
  recent: RecentWorkspace[];
  sidecarPath: string;
}

export interface ScanResult {
  workspaceId: string;
  root: string;
  snapshot: WorkspaceSnapshot;
  durationMs: number;
  indexedFiles: number;
}

export interface HealthData {
  protocol: 1;
  mode: 'm1';
  version: string;
  allowedRoots: string[];
  dryRunOnly: true;
}

export interface RecentWorkspacesData {
  workspaces: RecentWorkspace[];
  configPath: string;
}

export interface VscodeOpenData {
  path: string;
  line: number;
  column: number;
  dryRun: boolean;
  command: string[];
  displayCommand: string;
  opened: boolean;
}

export interface AgentTransport {
  request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<ApiEnvelope<T>>;
}

export interface AgentEnvelopeCall {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
}

export interface AgentClient {
  health(): Promise<ApiEnvelope<HealthData>>;
  openWorkspace(req: { root: string }): Promise<ApiEnvelope<WorkspaceOpenResult>>;
  scanWorkspace(req: { workspaceId?: string; root?: string }): Promise<ApiEnvelope<ScanResult>>;
  recentWorkspaces(): Promise<ApiEnvelope<RecentWorkspacesData>>;
  openInVscode(req: {
    path: string;
    line: number;
    column?: number;
    dryRun?: boolean;
  }): Promise<ApiEnvelope<VscodeOpenData>>;
}

export function createAgentClient(transport: AgentTransport): AgentClient {
  return {
    health: () => transport.request<HealthData>('GET', '/api/health'),
    openWorkspace: (req) => transport.request<WorkspaceOpenResult>('POST', '/api/workspace/open', req),
    scanWorkspace: (req) => transport.request<ScanResult>('POST', '/api/workspace/scan', req),
    recentWorkspaces: () => transport.request<RecentWorkspacesData>('GET', '/api/workspace/recent'),
    openInVscode: (req) => transport.request<VscodeOpenData>('POST', '/api/vscode/open', req),
  };
}
