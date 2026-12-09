import type { AgentTransport, ApiEnvelope } from './agentClient';

export type M3ProtocolData = { protocol: 3 };

export interface DriverInfo {
  id: string;
  name: string;
  packageName: string;
  executable: string;
  launchFile: string;
  enabled: boolean;
  sourcePath: string;
  sourceLine: number;
  reason?: string;
}

export interface ScanDriversData extends M3ProtocolData {
  root: string;
  drivers: DriverInfo[];
  warnings: string[];
}

export interface TopicEndpoint {
  node: string;
  namespace: string;
  gid: string;
}

export interface QoS {
  reliability: string;
  durability: string;
  history: string;
  depth: number;
}

export interface TopicInfo {
  name: string;
  messageType: string;
  publishers: TopicEndpoint[];
  subscribers: TopicEndpoint[];
  qos: QoS;
  compatible: boolean;
  warnings: string[];
}

export interface ScanTopicsData extends M3ProtocolData {
  root: string;
  source: 'ros2-cli' | 'fixture' | 'unavailable';
  topics: TopicInfo[];
  warnings: string[];
}

export interface CodeLine {
  number: number;
  text: string;
}

export interface CodeFileReadData extends M3ProtocolData {
  path: string;
  relativePath: string;
  totalLines: number;
  lines: CodeLine[];
  truncated: boolean;
}

export interface M3Client {
  scanDrivers(req: { root: string }): Promise<ApiEnvelope<ScanDriversData>>;
  scanTopics(req: { root: string; topics?: string[] }): Promise<ApiEnvelope<ScanTopicsData>>;
  readFile(req: {
    path: string;
    startLine?: number;
    maxLines?: number;
  }): Promise<ApiEnvelope<CodeFileReadData>>;
}

export function createM3Client(transport: AgentTransport): M3Client {
  return {
    scanDrivers: (req) =>
      transport.request<ScanDriversData>('POST', '/api/v3/drivers/scan', req),
    scanTopics: (req) =>
      transport.request<ScanTopicsData>('POST', '/api/v3/topics/scan', req),
    readFile: (req) =>
      transport.request<CodeFileReadData>('POST', '/api/v3/file/read', req),
  };
}
