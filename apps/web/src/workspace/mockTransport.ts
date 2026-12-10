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
import type {
  ExecutionLogsData,
  ListProcessesData,
  PlanExecutionData,
  PreviewParamWriteData,
  ProcessInfo,
  StartExecutionData,
  StopExecutionData,
  WriteParamData,
} from '../services/m2Client';
import type {
  CodeFileReadData,
  DriverInfo,
  ScanDriversData,
  ScanTopicsData,
  TopicEndpoint,
  TopicInfo,
} from '../services/m3Client';
import type { AgentTransport } from '../services/agentClient';

export const MOCK_ROOTS = [
  { id: 'nav2027_ws', path: '/home/ddyyxx/ROSWORK/nav2027_ws', label: 'nav2027_ws' },
  { id: 'adaptive_lio_ws', path: '/home/ddyyxx/ROSWORK/adaptive_lio_ws', label: 'adaptive_lio_ws' },
  { id: 'craneus_pcd2pgm_advanced', path: '/home/ddyyxx/ROSWORK/craneus_pcd2pgm_advanced', label: 'craneus_pcd2pgm_advanced' },
] as const;

const SCANNED_AT = '2026-11-29T05:30:16Z';

const MOCK_DRIVERS: DriverInfo[] = [
  {
    id: 'livox_ros_driver2',
    name: 'livox_ros_driver2',
    packageName: 'livox_ros_driver2',
    executable: 'livox_ros_driver2_node',
    launchFile: 'launch/livox_Lidar.launch.py',
    enabled: true,
    sourcePath: 'nav2027_ws/src/livox_ros_driver2/launch/livox_Lidar.launch.py',
    sourceLine: 12,
  },
  {
    id: 'rm_serial',
    name: 'rm_serial',
    packageName: 'rm_serial',
    executable: 'rm_serial_node',
    launchFile: 'launch/rm_serial.launch.py',
    enabled: true,
    sourcePath: 'nav2027_ws/src/rm_serial/launch/rm_serial.launch.py',
    sourceLine: 8,
  },
  {
    id: 'fake_baselink',
    name: 'fake_baselink',
    packageName: 'fake_baselink',
    executable: 'fake_baselink_node',
    launchFile: 'launch/fake_baselink.launch.py',
    enabled: true,
    sourcePath: 'nav2027_ws/src/fake_baselink/launch/fake_baselink.launch.py',
    sourceLine: 6,
  },
  {
    id: 'pointcloud_to_laserscan',
    name: 'pointcloud_to_laserscan',
    packageName: 'pointcloud_to_laserscan',
    executable: 'pointcloud_to_laserscan_node',
    launchFile: 'launch/pointcloud_to_laserscan.launch.py',
    enabled: false,
    sourcePath: 'nav2027_ws/src/pointcloud_to_laserscan/launch/pointcloud_to_laserscan.launch.py',
    sourceLine: 21,
    reason: 'launch 中该 node 整段被注释；不参与连接态',
  },
];

function endpoint(node: string): TopicEndpoint[] {
  return [{ node, namespace: '/', gid: `gid://fixture/${node}` }];
}

const MOCK_TOPICS: TopicInfo[] = [
  {
    name: '/serial/gimbal_status',
    messageType: 'serial_msgs/msg/GimbalStatus',
    publishers: endpoint('gimbal_driver'),
    subscribers: endpoint('nav_executor'),
    qos: { reliability: 'reliable', durability: 'transient_local', history: 'keep_last', depth: 1 },
    compatible: true,
    warnings: [],
  },
  {
    name: '/cmd_vel_chassis',
    messageType: 'geometry_msgs/msg/Twist',
    publishers: endpoint('nav_executor'),
    subscribers: endpoint('chassis_driver'),
    qos: { reliability: 'reliable', durability: 'volatile', history: 'keep_last', depth: 10 },
    compatible: true,
    warnings: [],
  },
  {
    name: 'TopoPlanner/connector_debug_markers',
    messageType: 'visualization_msgs/msg/MarkerArray',
    publishers: endpoint('topo_planner'),
    subscribers: endpoint('rviz2'),
    qos: { reliability: 'best_effort', durability: 'volatile', history: 'keep_last', depth: 5 },
    compatible: false,
    warnings: ['pub/sub QoS 不兼容：reliability=best_effort 与 reliable 不匹配；仅展示警告，不改写数据'],
  },
];

const FILE_FIXTURES: Record<string, string[]> = {
  '/home/ddyyxx/ROSWORK/nav2027_ws/src/livox_ros_driver2/launch/livox_Lidar.launch.py': [
    'from launch import LaunchDescription',
    'from launch_ros.actions import Node',
    '',
    'def generate_launch_description():',
    '    return LaunchDescription([',
    '        Node(',
    '            package="livox_ros_driver2",',
    '            executable="livox_ros_driver2_node",',
    '            name="livox_lidar",',
    '            parameters=[{"config_path": "config/livox_MID360.json"}],',
    '            output="screen",',
    '        ),',
    '    ])',
  ],
  '/home/ddyyxx/ROSWORK/nav2027_ws/src/rm_serial/launch/rm_serial.launch.py': [
    'from launch import LaunchDescription',
    'from launch_ros.actions import Node',
    '',
    'def generate_launch_description():',
    '    return LaunchDescription([',
    '        Node(package="rm_serial", executable="rm_serial_node", name="gimbal_driver"),',
    '    ])',
  ],
  '/home/ddyyxx/ROSWORK/nav2027_ws/src/fake_baselink/launch/fake_baselink.launch.py': [
    'from launch import LaunchDescription',
    'from launch_ros.actions import Node',
    '',
    'def generate_launch_description():',
    '    return LaunchDescription([',
    '        Node(package="fake_baselink", executable="fake_baselink_node"),',
    '    ])',
  ],
  '/home/ddyyxx/ROSWORK/nav2027_ws/src/pointcloud_to_laserscan/launch/pointcloud_to_laserscan.launch.py': [
    'from launch import LaunchDescription',
    'from launch_ros.actions import Node',
    '',
    'def generate_launch_description():',
    '    return LaunchDescription([',
    '        # Node(',
    '        #     package="pointcloud_to_laserscan",',
    '        #     executable="pointcloud_to_laserscan_node",',
    '        # ),',
    '    ])',
  ],
  '/home/ddyyxx/ROSWORK/nav2027_ws/config/params.yaml': [
    'controller_server:',
    '  ros__parameters:',
    '    gain: 1.25',
    '    tolerance: 0.05',
  ],
};

function snapshotFor(root: string, workspaceId: string): WorkspaceSnapshot {
  const isNav = root === MOCK_ROOTS[0].path;
  // 数组 fixture 仅挂在第三个工作区，避免改变前两个工作区既有的 paramSources 数量契约。
  const hasArraySource = root === MOCK_ROOTS[2].path;
  const paramFile = {
    id: `${workspaceId}-params`,
    path: `${root}/config/params.yaml`,
    relativePath: 'config/params.yaml',
    packageName: isNav ? 'controller_server' : null,
    size: 512,
    modifiedAt: SCANNED_AT,
    parseStatus: 'ok' as const,
    paramCount: hasArraySource ? 3 : 2,
    sourceIds: [
      `${workspaceId}-gain`,
      `${workspaceId}-tolerance`,
      ...(hasArraySource ? [`${workspaceId}-array`] : []),
    ],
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
      defaultValue: 1.0,
      launchArg: true,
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
    ...(hasArraySource
      ? [
          {
            sourceId: `${workspaceId}-array`,
            filePath: paramFile.path,
            relativePath: paramFile.relativePath,
            line: 10,
            column: 7,
            keyPath: 'gain_array',
            group: null,
            name: 'gain_array',
            valueType: 'string_array' as const,
            value: ['1.25', 'gain'],
            editableInVscode: true,
          },
        ]
      : []),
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

function findSource(sourceId: unknown): { source: ParamSourceRef; root: string; workspaceId: string } | null {
  if (typeof sourceId !== 'string') return null;
  for (const root of MOCK_ROOTS) {
    const workspaceId = rootId(root.path);
    const source = snapshotFor(root.path, workspaceId).paramSources.find((item) => item.sourceId === sourceId);
    if (source) return { source, root: root.path, workspaceId };
  }
  return null;
}

function isScalar(value: unknown): value is null | boolean | number | string {
  return value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string';
}

// 真实 param-write 后端只接受标量或非空扁平数组；空数组、嵌套 map/array 均返回 BAD_REQUEST。
function isWritableParamValue(value: unknown): value is PreviewParamWriteData['after'] {
  return isScalar(value) || (Array.isArray(value) && value.length > 0 && value.every(isScalar));
}

function jsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (jsonType(left) !== jsonType(right)) return false;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]),
    );
  }
  return left === right;
}

function yamlScalar(value: PreviewParamWriteData['after']): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  return JSON.stringify(value);
}

function yamlFragment(keyPath: string, value: PreviewParamWriteData['after']): string {
  const parts = keyPath.split('.');
  const leaf = parts.pop() ?? keyPath;
  const lines = [`${leaf}: ${yamlScalar(value)}`];
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    lines.unshift(`  ${parts[index]}:`);
  }
  return `${lines.join('\n')}\n`;
}

function previewData(body: Record<string, unknown>): PreviewParamWriteData | null {
  const found = findSource(body.sourceId);
  if (!found) return null;
  if (typeof body.filePath !== 'string' || body.filePath !== found.source.filePath) return null;
  if (typeof body.keyPath !== 'string' || body.keyPath !== found.source.keyPath) return null;
  if (!('expectedValue' in body) || !deepEqual(body.expectedValue, found.source.value)) return null;
  if (!isWritableParamValue(body.newValue)) return null;
  const before = yamlFragment(found.source.keyPath, found.source.value);
  const after = yamlFragment(found.source.keyPath, body.newValue);
  return {
    protocol: 2,
    sourceId: found.source.sourceId,
    keyPath: found.source.keyPath,
    line: found.source.line,
    column: found.source.column,
    before,
    after,
    unifiedDiff: [
      `--- a/${found.source.relativePath}`,
      `+++ b/${found.source.relativePath}`,
      `@@ -${found.source.line},1 +${found.source.line},1 @@`,
      ...before.trimEnd().split('\n').map((line) => `-${line}`),
      ...after.trimEnd().split('\n').map((line) => `+${line}`),
    ].join('\n'),
    wouldWrite: true,
  };
}

type ExecutionPlanResult =
  | { data: PlanExecutionData }
  | { error: 'ROOT_NOT_ALLOWED' | 'BAD_REQUEST' };

function executionPlan(body: Record<string, unknown>): ExecutionPlanResult {
  if (typeof body.workspaceRoot !== 'string' || typeof body.templateId !== 'string') {
    return { error: 'BAD_REQUEST' };
  }
  // 真实后端 execution/plan 对 workspaceRoot 做 allowedRoots 校验，越界返回 ROOT_NOT_ALLOWED。
  if (!MOCK_ROOTS.some((root) => root.path === body.workspaceRoot)) {
    return { error: 'ROOT_NOT_ALLOWED' };
  }
  let argv: string[];
  switch (body.templateId) {
    case 'build':
      argv = ['colcon', 'build', '--base-paths', body.workspaceRoot];
      break;
    case 'launch':
      if (typeof body.packageName !== 'string' || !body.packageName) return { error: 'BAD_REQUEST' };
      if (typeof body.launchFile !== 'string' || !body.launchFile) return { error: 'BAD_REQUEST' };
      argv = ['ros2', 'launch', body.packageName, body.launchFile];
      break;
    case 'node':
      if (typeof body.packageName !== 'string' || !body.packageName) return { error: 'BAD_REQUEST' };
      if (typeof body.nodeName !== 'string' || !body.nodeName) return { error: 'BAD_REQUEST' };
      argv = ['ros2', 'run', body.packageName, body.nodeName];
      break;
    case 'visualizer':
      if (body.visualizer !== 'rviz' && body.visualizer !== 'gazebo' && body.visualizer !== 'none') return { error: 'BAD_REQUEST' };
      argv = body.visualizer === 'none' ? [] : [body.visualizer === 'rviz' ? 'rviz2' : 'gazebo'];
      break;
    default:
      return { error: 'BAD_REQUEST' };
  }
  return {
    data: {
      protocol: 2,
      templateId: body.templateId,
      argv,
      cwd: body.workspaceRoot,
      env: {},
      dryRun: true,
      warnings: body.templateId === 'visualizer' && body.visualizer === 'none'
        ? ['none: no visualizer will be started']
        : [],
    },
  };
}

const MOCK_PROCESSES: ProcessInfo[] = [];
const MOCK_PROCESS_START_MS = new Map<string, number>();
const MOCK_PROCESS_LOG_HIGH_WATER = new Map<string, number>();
const MOCK_PROCESS_LOG_TRUNCATED = new Map<string, boolean>();

// 后端 process.py 已合并 stdout/stderr，统一标记为 stdout，避免前端再区分两个流。
const MOCK_LOG_TEMPLATES: readonly string[] = [
  'mock: process started',
  'mock: launching node',
  'mock: heartbeat 1',
  'mock: heartbeat 2',
  'mock: waiting for shutdown',
];

/** 后端环形缓冲为 2000 行；initiallyVisible 控制 burst 首轮可见行数，用于 e2e 尾部窗口断言。 */
export const MOCK_LOG_RING_CAPACITY = 2000;
export const MOCK_LOG_LINE_MAX_BYTES = 8192;

export function mockBurstLine(seq: number): string {
  return `mock: burst line ${seq}`;
}

/**
 * 模拟后端对单行日志的字节上限：超限文本按 UTF-8 截到 8192B 内并标记截断。
 * 注：JS TextEncoder 对孤立 surrogate 输出 U+FFFD（3B），Python errors="replace" 为 `?`（1B）；
 * 仅非法 Unicode 输入下极微差异，不影响正常日志。
 */
export function truncateMockLogLine(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength <= MOCK_LOG_LINE_MAX_BYTES) return text;
  const suffix = '...[truncated]';
  const budget = MOCK_LOG_LINE_MAX_BYTES - new TextEncoder().encode(suffix).byteLength;
  const slice = bytes.slice(0, budget);
  let cut = slice.length;
  while (cut > 0 && (slice[cut - 1]! & 0xc0) === 0x80) cut -= 1;
  const head = new TextDecoder().decode(slice.subarray(0, cut));
  return `${head}${suffix}`;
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
      const globals = globalThis as unknown as {
        __rosuiM2NextError?: { code?: unknown; message?: unknown };
        __rosuiM2NextTruncated?: boolean;
        __rosuiM2LogBurst?: unknown;
        __rosuiM2LongLine?: unknown;
      };
      const nextError = globals.__rosuiM2NextError;
      if (nextError) {
        delete globals.__rosuiM2NextError;
        return Promise.resolve({
          ok: false,
          error: {
            code: typeof nextError.code === 'string' ? nextError.code : 'BAD_REQUEST',
            message: typeof nextError.message === 'string' ? nextError.message : 'mock: forced error',
          },
        } as ApiEnvelope<T>);
      }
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
      if (path === '/api/param/write/preview' && isRecord(body)) {
        const data = previewData(body);
        if (!data) {
          return Promise.resolve({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'mock: invalid param write preview' },
          });
        }
        return Promise.resolve(success(data) as ApiEnvelope<T>);
      }
      if (path === '/api/param/write' && isRecord(body)) {
        const preview = previewData(body);
        if (!preview) {
          return Promise.resolve({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'mock: invalid param write' },
          });
        }
        const dryRun = body.dryRun !== false;
        if (!dryRun && body.allowWrite !== true) {
          return Promise.resolve({
            ok: false,
            error: { code: 'WRITE_DISABLED', message: 'mock: write not allowed' },
          });
        }
        const data: WriteParamData = {
          protocol: 2,
          sourceId: preview.sourceId,
          rewrittenPath: `${preview.keyPath}.mock`,
          backupPath: dryRun ? null : `${preview.keyPath}.bak`,
          bytesWritten: dryRun ? 0 : JSON.stringify(preview.after).length,
          wouldWrite: true,
        };
        return Promise.resolve(success(data) as ApiEnvelope<T>);
      }
      if (path === '/api/execution/plan' && isRecord(body)) {
        const result = executionPlan(body);
        if ('error' in result) {
          return Promise.resolve({
            ok: false,
            error: {
              code: result.error,
              message: result.error === 'ROOT_NOT_ALLOWED' ? 'mock: root not allowed' : 'mock: invalid execution plan',
            },
          });
        }
        return Promise.resolve(success(result.data) as ApiEnvelope<T>);
      }
      if (path === '/api/execution/start' && isRecord(body)) {
        const result = executionPlan(body);
        if ('error' in result) {
          return Promise.resolve({
            ok: false,
            error: {
              code: result.error,
              message: result.error === 'ROOT_NOT_ALLOWED' ? 'mock: root not allowed' : 'mock: invalid execution start',
            },
          });
        }
        const plan = result.data;
        const dryRun = body.dryRun !== false;
        if (dryRun) {
          return Promise.resolve(success(plan satisfies StartExecutionData) as ApiEnvelope<T>);
        }
        if (body.allowExecute !== true) {
          return Promise.resolve({
            ok: false,
            error: { code: 'WRITE_DISABLED', message: 'mock: execute not allowed' },
          });
        }
        const processId = `mock-process-${MOCK_PROCESSES.length + 1}`;
        const startedAt = '2026-12-03T00:00:00Z';
        const data: StartExecutionData = {
          protocol: 2,
          processId,
          templateId: plan.templateId,
          argv: plan.argv,
          cwd: plan.cwd,
          dryRun: false,
          startedAt,
          pid: 40000 + MOCK_PROCESSES.length + 1,
        };
        MOCK_PROCESSES.push({
          processId,
          templateId: plan.templateId,
          argv: plan.argv,
          cwd: plan.cwd,
          pid: data.pid,
          startedAt,
          running: true,
          exitCode: null,
        });
        MOCK_PROCESS_START_MS.set(processId, Date.now());
        return Promise.resolve(success(data) as ApiEnvelope<T>);
      }
      if (path === '/api/execution/stop' && isRecord(body)) {
        const processId = body.processId;
        if (typeof processId !== 'string') {
          return Promise.resolve({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'mock: invalid processId' },
          });
        }
        const process = MOCK_PROCESSES.find((item) => item.processId === processId);
        if (!process) {
          return Promise.resolve({
            ok: false,
            error: { code: 'NOT_FOUND', message: 'mock: process not found' },
          });
        }
        if (!process.running) {
          const data: StopExecutionData = {
            protocol: 2,
            processId,
            stopped: false,
            exitCode: process.exitCode,
          };
          return Promise.resolve(success(data) as ApiEnvelope<T>);
        }
        process.running = false;
        process.exitCode = 0;
        MOCK_PROCESS_START_MS.delete(processId);
        const data: StopExecutionData = { protocol: 2, processId, stopped: true, exitCode: 0 };
        return Promise.resolve(success(data) as ApiEnvelope<T>);
      }
      if (path === '/api/execution/logs' && isRecord(body)) {
        const processId = body.processId;
        const after = body.after ?? 0;
        const now = Date.now();
        if (
          typeof processId !== 'string' ||
          typeof after !== 'number' ||
          !Number.isInteger(after) ||
          after < 0 ||
          now < 0
        ) {
          return Promise.resolve({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'mock: invalid execution logs request' },
          });
        }
        const process = MOCK_PROCESSES.find((item) => item.processId === processId);
        if (!process) {
          return Promise.resolve({
            ok: false,
            error: { code: 'NOT_FOUND', message: 'mock: process not found' },
          });
        }
        const startMs = MOCK_PROCESS_START_MS.get(processId) ?? now;
        const isBurst = typeof globals.__rosuiM2LogBurst === 'number';
        const burst = isBurst ? Math.max(0, Math.trunc(globals.__rosuiM2LogBurst as number)) : 0;
        const emitted = isBurst
          ? burst
          : Math.min(MOCK_LOG_TEMPLATES.length, Math.floor((now - startMs) / 300) + 1);
        const running = process.running && (isBurst || emitted < MOCK_LOG_TEMPLATES.length);
        const exitCode = running ? null : process.running ? null : process.exitCode;
        // 持久 ring buffer：每个进程按已累计行数判定，超过容量后每次响应都报告截断。
        const highWater = Math.max(MOCK_PROCESS_LOG_HIGH_WATER.get(processId) ?? 0, emitted);
        MOCK_PROCESS_LOG_HIGH_WATER.set(processId, highWater);
        const windowStart = Math.max(1, highWater - MOCK_LOG_RING_CAPACITY + 1);
        const effectiveAfter = Math.max(after, windowStart - 1);
        const longLine = typeof globals.__rosuiM2LongLine === 'string'
          ? globals.__rosuiM2LongLine
          : globals.__rosuiM2LongLine === true
            ? `mock: long line ${'x'.repeat(MOCK_LOG_LINE_MAX_BYTES + 512)}`
            : null;
        const lines: ExecutionLogsData['lines'] = [];
        for (let seq = effectiveAfter + 1; seq <= highWater; seq += 1) {
          const raw = longLine !== null && seq === 2
            ? longLine
            : isBurst
              ? mockBurstLine(seq)
              : MOCK_LOG_TEMPLATES[seq - 1] ?? 'mock: heartbeat';
          const text = truncateMockLogLine(raw);
          if (text !== raw) MOCK_PROCESS_LOG_TRUNCATED.set(processId, true);
          lines.push({
            seq,
            stream: 'stdout',
            text,
            at: new Date(startMs + (seq - 1) * 300).toISOString(),
          });
        }
        const nextTruncated = globals.__rosuiM2NextTruncated === true;
        if (nextTruncated) delete globals.__rosuiM2NextTruncated;
        if (nextTruncated || highWater > MOCK_LOG_RING_CAPACITY) {
          MOCK_PROCESS_LOG_TRUNCATED.set(processId, true);
        }
        const truncated = MOCK_PROCESS_LOG_TRUNCATED.get(processId) === true;
        const data: ExecutionLogsData = {
          protocol: 4,
          processId,
          lines,
          // nextSeq 始终是最后已产生 seq 的下一条，即使窗口已滑过 after，也不能让调用方回退游标。
          nextSeq: highWater + 1,
          running,
          exitCode,
          truncated,
        };
        return Promise.resolve(success(data) as ApiEnvelope<T>);
      }
      if (path === '/api/execution/processes') {
        const data: ListProcessesData = {
          protocol: 2,
          processes: MOCK_PROCESSES.map((process) => ({ ...process, argv: [...process.argv] })),
        };
        return Promise.resolve(success(data) as ApiEnvelope<T>);
      }
      if (path === '/api/v3/drivers/scan' && isRecord(body)) {
    if (typeof body.root !== 'string' || !MOCK_ROOTS.some((root) => root.path === body.root)) {
      return Promise.resolve({
        ok: false,
        error: { code: 'ROOT_NOT_ALLOWED', message: 'mock: root not allowed' },
      });
    }
    return Promise.resolve(
      success({
        protocol: 3,
        root: body.root,
        drivers: MOCK_DRIVERS.map((driver) => ({ ...driver })),
        warnings: [],
      } satisfies ScanDriversData) as ApiEnvelope<T>,
    );
  }
  if (path === '/api/v3/topics/scan' && isRecord(body)) {
    if (typeof body.root !== 'string' || !MOCK_ROOTS.some((root) => root.path === body.root)) {
      return Promise.resolve({
        ok: false,
        error: { code: 'ROOT_NOT_ALLOWED', message: 'mock: root not allowed' },
      });
    }
    if (body.topics !== undefined && (!Array.isArray(body.topics) || body.topics.some((name) => typeof name !== 'string'))) {
      return Promise.resolve({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'mock: topics must be string[]' },
      });
    }
    const requested = body.topics as string[] | undefined;
    const topics = MOCK_TOPICS.filter((topic) => !requested || requested.includes(topic.name));
    const warnings = requested
      ? requested.filter((name) => !MOCK_TOPICS.some((topic) => topic.name === name))
      : [];
    return Promise.resolve(
      success({
        protocol: 3,
        root: body.root,
        source: 'fixture',
        topics: topics.map((topic) => ({
          ...topic,
          publishers: topic.publishers.map((item) => ({ ...item })),
          subscribers: topic.subscribers.map((item) => ({ ...item })),
          qos: { ...topic.qos },
          warnings: [...topic.warnings],
        })),
        warnings,
      } satisfies ScanTopicsData) as ApiEnvelope<T>,
    );
  }
  if (path === '/api/v3/file/read' && isRecord(body)) {
    const filePath = body.path;
    if (typeof filePath !== 'string') {
      return Promise.resolve({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'mock: invalid file path' },
      });
    }
    const startLine = body.startLine === undefined ? 1 : body.startLine;
    const maxLines = body.maxLines === undefined ? 400 : body.maxLines;
    if (
      typeof startLine !== 'number' ||
      !Number.isInteger(startLine) ||
      startLine < 1 ||
      typeof maxLines !== 'number' ||
      !Number.isInteger(maxLines) ||
      maxLines < 1 ||
      maxLines > 2000
    ) {
      return Promise.resolve({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'mock: invalid line window' },
      });
    }
    const allowedRoot = MOCK_ROOTS.find((root) => filePath === root.path || filePath.startsWith(`${root.path}/`));
    const lines = allowedRoot ? FILE_FIXTURES[filePath] : undefined;
    if (!allowedRoot || !lines) {
      return Promise.resolve({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'mock: file not found' },
      });
    }
    const selected = lines.slice(startLine - 1, startLine - 1 + maxLines);
    return Promise.resolve(
      success({
        protocol: 3,
        path: filePath,
        relativePath: filePath.slice(allowedRoot.path.length + 1),
        totalLines: lines.length,
        lines: selected.map((text, index) => ({ number: startLine + index, text })),
        truncated: startLine - 1 + selected.length < lines.length,
      } satisfies CodeFileReadData) as ApiEnvelope<T>,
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
