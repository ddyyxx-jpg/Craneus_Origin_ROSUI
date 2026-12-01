import type {
  AgentEnvelopeCall,
  AgentRequestOptions,
  ApiEnvelope,
  HealthData,
  ParamSourceRef,
  RecentWorkspace,
  ScanResult,
  VscodeOpenData,
  WorkspaceOpenResult,
  WorkspaceSnapshot,
} from '../services/agentClient';
import type { AgentTransport } from '../services/agentClient';

export const MOCK_ROOTS = [
  { id: 'nav2027_ws', path: '/home/ddyyxx/ROSWORK/nav2027_ws', label: 'nav2027_ws' },
  { id: 'adaptive_lio_ws', path: '/home/ddyyxx/ROSWORK/adaptive_lio_ws', label: 'adaptive_lio_ws' },
  { id: 'craneus_pcd2pgm_advanced', path: '/home/ddyyxx/ROSWORK/craneus_pcd2pgm_advanced', label: 'craneus_pcd2pgm_advanced' },
] as const;

const SCANNED_AT = '2026-11-29T05:30:16Z';

function snapshotFor(root: string, workspaceId: string): WorkspaceSnapshot {
  const isNav = root === MOCK_ROOTS[0].path;
  const paramFile = {
    id: `${workspaceId}-params`,
    path: `${root}/config/params.yaml`,
    relativePath: 'config/params.yaml',
    packageName: isNav ? 'controller_server' : null,
    size: 512,
    modifiedAt: SCANNED_AT,
    parseStatus: 'ok' as const,
    paramCount: 2,
    sourceIds: [`${workspaceId}-gain`, `${workspaceId}-tolerance`],
  };
  const sources: ParamSourceRef[] = [
    {
      sourceId: `${workspaceId}-gain`,
      filePath: paramFile.path,
      relativePath: paramFile.relativePath,
      line: 4,
      column: 7,
      keyPath: isNav ? 'controller_server.ros__parameters.gain' : 'gain',
      group: isNav ? 'controller_server.ros__parameters' : null,
      name: 'gain',
      valueType: 'double',
      value: 1.25,
      editableInVscode: true,
    },
    {
      sourceId: `${workspaceId}-tolerance`,
      filePath: paramFile.path,
      relativePath: paramFile.relativePath,
      line: 7,
      column: 7,
      keyPath: isNav ? 'controller_server.ros__parameters.tolerance' : 'tolerance',
      group: isNav ? 'controller_server.ros__parameters' : null,
      name: 'tolerance',
      valueType: 'double',
      value: 0.05,
      editableInVscode: true,
    },
  ];
  return {
    workspaceId,
    root,
    packages: isNav
      ? [
          {
            name: 'controller_server',
            path: `${root}/src/controller_server`,
            relativePath: 'src/controller_server',
            buildType: 'ament_cmake',
            version: '1.0.0',
            ignored: false,
            launchFiles: [],
            parameterFiles: [paramFile],
            diagnostics: [],
          },
        ]
      : [],
    launchFiles: [],
    parameterFiles: [paramFile],
    paramSources: sources,
    diagnostics: isNav
      ? [
          {
            id: `${workspaceId}-diag`,
            rule: 'param.duplicate-key',
            // 默认/CI mock 只提供信息性样例：Problems 面板只收录 error/warning，
            // 这样 workspace-shell 的「暂无诊断」契约不被这份 fixture 污染；
            // m6-workspace 的 Diagnostics 面板仍展示该条（全量 diagnostics）。
            // 真实 ROSWORK 的告警只能由显式 opt-in 注入的 agent transport 产生。
            severity: 'info',
            message: '配置中可能存在重复参数键',
            file: paramFile.path,
            line: 7,
            column: 7,
            hint: '请检查 config/params.yaml',
          },
        ]
      : [],
    scannedAt: SCANNED_AT,
  };
}

function recentFor(root: string, workspaceId: string): RecentWorkspace[] {
  return [{ workspaceId, root, label: root.split('/').at(-1) ?? root, lastOpenedAt: SCANNED_AT }];
}

function success<T>(data: T): ApiEnvelope<T> {
  return { ok: true, data };
}

function rootId(root: string): string {
  return `mock-${root.split('/').filter(Boolean).at(-1) ?? 'workspace'}`;
}

export interface MockAgentTransport extends AgentTransport {
  readonly calls: AgentEnvelopeCall[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createMockAgentTransport(): MockAgentTransport {
  const calls: AgentEnvelopeCall[] = [];
  return {
    calls,
    request<T>(
      method: 'GET' | 'POST',
      path: string,
      body?: unknown,
      options?: AgentRequestOptions,
    ): Promise<ApiEnvelope<T>> {
      void options;
      calls.push({ method, path, body });
      if (path === '/api/health') {
        return Promise.resolve(
          success({
            protocol: 1,
            mode: 'm1',
            version: 'mock-1',
            allowedRoots: MOCK_ROOTS.map((root) => root.path),
            dryRunOnly: true,
          } satisfies HealthData) as ApiEnvelope<T>,
        );
      }
      if (path === '/api/workspace/open' && isRecord(body) && typeof body.root === 'string') {
        if (!MOCK_ROOTS.some((root) => root.path === body.root)) {
          return Promise.resolve({
            ok: false,
            error: { code: 'ROOT_NOT_ALLOWED', message: 'mock: root not allowed' },
          });
        }
        const workspaceId = rootId(body.root);
        return Promise.resolve(
          success({
            workspaceId,
            root: body.root,
            snapshot: snapshotFor(body.root, workspaceId),
            recent: recentFor(body.root, workspaceId),
            sidecarPath: `/home/ddyyxx/.config/rosui/${workspaceId}.rosui`,
          } satisfies WorkspaceOpenResult) as ApiEnvelope<T>,
        );
      }
      if (path === '/api/workspace/scan' && isRecord(body)) {
        const root =
          typeof body.root === 'string'
            ? body.root
            : typeof body.workspaceId === 'string'
              ? MOCK_ROOTS.find((item) => rootId(item.path) === body.workspaceId)?.path
              : undefined;
        if (!root) {
          return Promise.resolve({
            ok: false,
            error: { code: 'NOT_FOUND', message: 'mock: workspace not found' },
          });
        }
        const workspaceId = rootId(root);
        return Promise.resolve(
          success({
            workspaceId,
            root,
            snapshot: snapshotFor(root, workspaceId),
            durationMs: 24,
            indexedFiles: 3,
          } satisfies ScanResult) as ApiEnvelope<T>,
        );
      }
      if (path === '/api/workspace/recent') {
        return Promise.resolve(
          success({
            workspaces: MOCK_ROOTS.map((root) => recentFor(root.path, rootId(root.path))),
            configPath: '/home/ddyyxx/.config/rosui/workspaces.json',
          }) as ApiEnvelope<T>,
        );
      }
      if (path === '/api/vscode/open' && isRecord(body)) {
        if (
          typeof body.path !== 'string' ||
          typeof body.line !== 'number' ||
          body.line < 1 ||
          (body.column !== undefined && (typeof body.column !== 'number' || body.column < 1))
        ) {
          return Promise.resolve({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'mock: invalid vscode request' },
          });
        }
        const dryRun = body.dryRun !== false;
        const column = typeof body.column === 'number' ? body.column : 1;
        return Promise.resolve(
          success({
            path: body.path,
            line: body.line,
            column,
            dryRun,
            command: ['code', '-g', `${body.path}:${body.line}:${column}`],
            displayCommand: `code -g ${body.path}:${body.line}:${column}`,
            opened: !dryRun,
          } satisfies VscodeOpenData) as ApiEnvelope<T>,
        );
      }
      return Promise.resolve({
        ok: false,
        error: { code: 'BAD_REQUEST', message: `mock: unsupported route ${path}` },
      });
    },
  };
}
