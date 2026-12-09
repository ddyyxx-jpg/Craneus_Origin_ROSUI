import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
let stack: ChildProcess | null = null;

/** detached spawn 在 Linux 上 setsid() 成新进程组；记录 leader 的 /proc starttime 防 PID 复用误杀。 */
export interface DetachedGroup {
  readonly pid: number;
  readonly startTime: string;
}

function readProcStartTime(pid: number): string {
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const end = stat.lastIndexOf(')');
  if (end < 0) throw new Error(`无法解析 /proc/${pid}/stat`);
  const fields = stat.slice(end + 2).trim().split(/\s+/);
  const startTime = fields[19]; // field 22：state 是 field 3，故 starttime 在索引 19。
  if (!startTime) throw new Error(`无法读取 /proc/${pid}/stat 的 starttime`);
  return startTime;
}

export function captureDetachedGroup(proc: ChildProcess): DetachedGroup {
  const pid = proc.pid;
  if (pid === undefined) throw new Error('detached 进程没有 PID');
  return { pid, startTime: readProcStartTime(pid) };
}

export function killDetachedGroup(
  group: DetachedGroup,
  signal: 'SIGKILL' | 'SIGTERM' = 'SIGKILL',
): void {
  let currentStartTime: string | undefined;
  try {
    currentStartTime = readProcStartTime(group.pid);
  } catch {
    // leader 已退出但同一进程组可能还有 rosapi 等子进程；PGID 未释放时仍可整组 kill。
  }
  if (currentStartTime !== undefined && currentStartTime !== group.startTime) return;
  try {
    process.kill(-group.pid, signal);
  } catch {
    // 进程组已退出。
  }
}

const ROS_ENV = {
  ...process.env,
  // 默认 42 隔离真实 ROS 图（避免 /controller_server 等外部节点污染 gain 过滤）
  ROS_DOMAIN_ID: process.env['ROS_DOMAIN_ID'] ?? '42',
  ROS_LOG_DIR: '/tmp/roslog',
};

/**
 * rosapi 随 rosbridge launch 装在 vendor/prefix；ros2 CLI 解析/反序列化
 * rosapi_msgs 以及启动 rosapi_node 都需要该前缀的 AMENT/PYTHON/LD 路径。
 * 所有 ros2 CLI 共用这套 setup，避免 probe 与业务断言看到不同的包集合。
 */
const ROS_PREFIX = path.join(ROOT, 'vendor/prefix/opt/ros/jazzy');
const ROS_CLI_SETUP = `set +u; source /opt/ros/jazzy/setup.bash; export AMENT_PREFIX_PATH="${ROS_PREFIX}:\${AMENT_PREFIX_PATH:-}"; export PYTHONPATH="${ROS_PREFIX}/lib/python3.12/site-packages:\${PYTHONPATH:-}"; export LD_LIBRARY_PATH="${ROS_PREFIX}/lib:\${LD_LIBRARY_PATH:-}"; set -u;`;

/** 跑一条 ros2 CLI，返回 stdout（用于断言节点侧真实值）。 */
export function ros2(args: string): string {
  const result = spawnSync('bash', ['-lc', `${ROS_CLI_SETUP} ${args}`], {
    env: ROS_ENV,
    encoding: 'utf8',
    timeout: 20_000,
  });
  if (result.status !== 0) {
    throw new Error(`ros2 命令失败: ${args}\nstdout=${result.stdout}\nstderr=${result.stderr}`);
  }
  // 过滤 RTPS 的 SHM/participant 噪声行（带时间戳，逐字比对会假失败）。
  return `${result.stdout}`
    .split('\n')
    .filter((line) => !/RTPS_|Permission denied/.test(line))
    .join('\n')
    .trim();
}

function portOpen(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: 9090 }, () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.setTimeout(1000, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`等待超时 ${timeoutMs}ms`);
}

/** 起 rosbridge + demo 节点（若已在跑则复用）；返回清理函数。 */
export async function startDemoStack(): Promise<() => void> {
  let group: DetachedGroup | null = null;
  let rosapiGroup: DetachedGroup | null = null;

  /** 每次栈就绪后把 demo 参数复位，避免上一个 spec / 上一次运行留下的值污染断言。 */
  const resetDemoParams = (): void => {
    ros2('ros2 param set /rosui_demo gain 1.0');
    ros2('ros2 param set /rosui_demo mode normal');
    ros2('ros2 param set /rosui_demo enabled true');
    ros2('ros2 param set /rosui_demo pose "[2.0, 3.0, 0.0, 0.0, 0.0, 0.0, 1.0]"');
  };

  /** 用真实 get 服务判定节点活着；`ros2 node list` / `param list` 会短暂命中已退出节点的陈旧 DDS 发现记录。 */
  const hasNode = (): boolean => {
    try {
      return ros2('timeout 5 ros2 param get /rosui_demo gain').includes('Double value is:');
    } catch {
      return false;
    }
  };

  /**
   * rosapi 是 rosbridge 的参数/图服务入口；AC-4 重启 rosbridge 或复用外部 9090 时，
   * 9090 可能已经可连但 rosapi 还没就绪。只看 hasNode 会过早复用，导致后续 ParamBrowser
   * 的 `/rosapi/get_param_names` 直接超时。
   */
  const hasRosapi = (): boolean => {
    try {
      const response = ros2(
        'timeout 5 ros2 service call /rosapi/get_param_names rosapi_msgs/srv/GetParamNames "{}" 2>&1',
      );
      // rosapi 未真正服务时 CLI 可能仍以 0 退出（如只打印等待/错误文本），所以必须核对响应 envelope。
      // 空数组 names=[] 也说明服务可调用、算就绪；未就绪时只会打印 waiting/错误文本，不会匹配。
      return /GetParamNames_Response\(names=\[[\s\S]*?\]/.test(response);
    } catch {
      return false;
    }
  };

  const startRosapi = (): void => {
    if (rosapiGroup) return;
    const proc = spawn(
      'bash',
      ['-lc', `${ROS_CLI_SETUP} exec ros2 run rosapi rosapi_node`],
      {
        cwd: ROOT,
        env: ROS_ENV,
        detached: true,
        stdio: 'ignore',
      },
    );
    proc.unref();
    rosapiGroup = captureDetachedGroup(proc);
  };

  const ensureRosapi = async (): Promise<void> => {
    try {
      await waitFor(hasRosapi, 20_000);
      return;
    } catch {
      // 外部 9090 只有 rosbridge、没有 rosapi：补起一个 rosapi 节点。
      startRosapi();
      await waitFor(hasRosapi, 60_000);
    }
  };

  const portAvailable = await portOpen();
  if (!portAvailable) {
    stack = spawn(path.join(ROOT, 'scripts/demo-stack.sh'), [], {
      cwd: ROOT,
      env: ROS_ENV,
      detached: true,
      stdio: 'ignore',
    });
    stack.unref();
    group = captureDetachedGroup(stack);
    await waitFor(portOpen, 60_000);
  } else if (hasNode()) {
    // 外部栈已完整可用：不归我们清理，但仍复位参数，避免上个 spec 的值串味。
    await ensureRosapi();
    resetDemoParams();
    return () => {
      if (rosapiGroup) killDetachedGroup(rosapiGroup);
      rosapiGroup = null;
    };
  } else {
    // 9090 可能来自残留 rosbridge，而参数服务已失联：补起 demo 节点（脚本会复用已监听的 rosbridge）。
    stack = spawn(path.join(ROOT, 'scripts/demo-stack.sh'), [], {
      cwd: ROOT,
      env: ROS_ENV,
      detached: true,
      stdio: 'ignore',
    });
    stack.unref();
    group = captureDetachedGroup(stack);
  }
  await waitFor(hasNode, 60_000);
  await ensureRosapi();
  resetDemoParams();

  return () => {
    if (group) killDetachedGroup(group);
    if (rosapiGroup) killDetachedGroup(rosapiGroup);
    group = null;
    rosapiGroup = null;
    stack = null;
  };
}

/** 起一个 3 秒后才声明参数的节点，用来验证参数浏览器能发现运行期新增参数。 */
export function startLateParamNode(): { nodeName: string; stop: () => void } {
  const nodeName = `rosui_late_${String(Date.now() % 100000)}`;
  // 必须 source ROS 环境，裸 python3 找不到 rclpy（会静默退出，测试只会看到「节点没出现」）。
  const proc = spawn(
    'bash',
    ['-lc', 'set +u; source /opt/ros/jazzy/setup.bash; exec python3 scripts/late_param_node.py'],
    {
      cwd: ROOT,
      env: { ...ROS_ENV, ROSUI_LATE_NODE: nodeName },
      detached: true,
      stdio: 'ignore',
    },
  );
  proc.unref();
  const lateGroup = captureDetachedGroup(proc);
  return {
    nodeName,
    stop: () => killDetachedGroup(lateGroup, 'SIGTERM'),
  };
}
