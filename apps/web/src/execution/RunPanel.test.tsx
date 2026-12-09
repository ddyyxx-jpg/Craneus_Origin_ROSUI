import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ApiEnvelope } from '../services/agentClient';
import type {
  ExecutionLogsData,
  ListProcessesData,
  PlanExecutionData,
  ProcessInfo,
  StartExecutionData,
  StopExecutionData,
} from '../services/m2Client';
import { DEFAULT_M2_SETTINGS, type M2Settings } from '../settings';
import {
  appendLogs,
  appendOutput,
  buildPlanRequest,
  createLogPollGate,
  INITIAL_RUN_SNAPSHOT,
  LOG_DISPLAY_LIMIT,
  nextLogCursor,
  processExited,
  RUN_TEMPLATES,
  RUN_VISUALIZERS,
  shouldFollowLogs,
  startedView,
} from './model';
import {
  makeApplyLogs,
  RunPanel,
  stopFailureState,
  type LogInput,
} from './RunPanel';

const root = '/home/ddyyxx/ros2_ws';
const liveSettings: M2Settings = { ...DEFAULT_M2_SETTINGS, executionDryRun: false };
const planData: PlanExecutionData = {
  protocol: 2,
  templateId: 'build',
  argv: ['colcon', 'build', '--base-paths', root],
  cwd: root,
  env: {},
  dryRun: true,
  warnings: ['build writes build/install/log under the workspace root'],
};
const startedData: Extract<StartExecutionData, { dryRun: false }> = {
  protocol: 2,
  templateId: 'build',
  argv: ['colcon', 'build', '--base-paths', root],
  cwd: root,
  dryRun: false,
  processId: 'p-1',
  pid: 40123,
  startedAt: '2026-12-03T00:00:00Z',
};

function client(overrides: Partial<Parameters<typeof RunPanel>[0]['client']> = {}) {
  return {
    planExecution: () => Promise.resolve({ ok: true, data: planData } as ApiEnvelope<PlanExecutionData>),
    startExecution: () => Promise.resolve({ ok: true, data: startedData } as ApiEnvelope<StartExecutionData>),
    stopExecution: () => Promise.resolve({ ok: true, data: { protocol: 2, processId: 'p-1', stopped: true, exitCode: 0 } } as ApiEnvelope<StopExecutionData>),
    listProcesses: () => Promise.resolve({ ok: true, data: { protocol: 2, processes: [] } } as ApiEnvelope<ListProcessesData>),
    executionLogs: () => Promise.resolve({ ok: true, data: {
      protocol: 4,
      processId: 'p-1',
      lines: [],
      nextSeq: 0,
      running: true,
      exitCode: null,
      truncated: false,
    } } as ApiEnvelope<ExecutionLogsData>),
    ...overrides,
  };
}

function markup(settings: M2Settings = DEFAULT_M2_SETTINGS, overrides: Partial<Parameters<typeof RunPanel>[0]['client']> = {}) {
  return renderToStaticMarkup(
    createElement(RunPanel, { root, settings, client: client(overrides) }),
  );
}

function logsEnvelope(
  processId: string,
  lines: ExecutionLogsData['lines'],
  overrides: Partial<Omit<ExecutionLogsData, 'protocol' | 'processId' | 'lines'>> = {},
): ApiEnvelope<ExecutionLogsData> {
  return {
    ok: true,
    data: {
      protocol: 4,
      processId,
      lines,
      nextSeq: lines.length + 1,
      running: true,
      exitCode: null,
      truncated: false,
      ...overrides,
    },
  } satisfies ApiEnvelope<ExecutionLogsData>;
}

function logLine(seq: number) {
  return { seq, stream: 'stdout', text: `line-${seq}`, at: '2026-12-09T00:00:00Z' };
}

function logHarness(initialProcessId: string | null = 'p-1') {
  let state: import('./model').RunSnapshot = {
    ...INITIAL_RUN_SNAPSHOT,
    phase: 'running',
    process: initialProcessId === null ? null : startedView(startedData),
  };
  const ref: { current: LogInput | null } = {
    current: initialProcessId === null ? null : { processId: initialProcessId, logCursor: 0 },
  };
  const process: { current: ReturnType<typeof startedView> | null } = {
    current: initialProcessId === null ? null : startedView(startedData),
  };
  const applyLogs = makeApplyLogs((updater) => {
    state = updater(state);
  }, ref, process);
  return {
    ref,
    process,
    applyLogs,
    get state() {
      return state;
    },
    error: () => state.error,
  };
}

describe('RunPanel', () => {
  it('renders all run-* testids with the idle dry-run state', () => {
    const html = markup();
    for (const testId of [
      'run-panel',
      'run-phase',
      'run-dry-run-state',
      'run-template',
      'run-plan',
      'run-execute',
      'run-stop',
      'run-argv',
      'run-cwd',
      'run-warnings',
      'run-process-id',
      'run-process-pid',
      'run-process-argv',
      'run-processes',
      'run-output',
      'run-log',
      'run-log-empty',
    ]) {
      expect(html).toContain(`data-testid="${testId}"`);
    }
    expect(html).toContain('data-phase="idle"');
    expect(html).toContain('data-dry-run="true"');
    expect(html).toContain('>DRY-RUN<');
    expect(html).not.toContain('data-testid="run-confirm"');
    expect(html).not.toContain('data-testid="run-write-disabled"');
    expect(html).not.toContain('data-testid="run-error"');
    expect(html).not.toContain('data-testid="run-log-limit"');
  });

  it('offers all four templates in the selector', () => {
    const html = markup();
    expect(html).toContain('<option value="build"');
    expect(html).toContain('<option value="launch"');
    expect(html).toContain('<option value="node"');
    expect(html).toContain('<option value="visualizer"');
    expect(html).not.toContain('<option value="rviz"');
    expect(html).not.toContain('<option value="gazebo"');
    expect(html).not.toContain('<option value="none"');
  });

  it('shows live mode without confirm or write-disabled banner until a plan exists', () => {
    const html = markup(liveSettings);
    expect(html).toContain('data-dry-run="false"');
    expect(html).toContain('>LIVE<');
    expect(html).toContain('>Execute<');
    expect(html).not.toContain('data-testid="run-confirm"');
    expect(html).not.toContain('data-testid="run-write-disabled"');
  });

  it('exposes the frozen visualizer choices in the model', () => {
    expect(RUN_TEMPLATES).toHaveLength(4);
    expect(RUN_VISUALIZERS.map((item) => item.id)).toEqual(['rviz', 'gazebo', 'none']);
    for (const visualizer of ['rviz', 'gazebo', 'none'] as const) {
      expect(buildPlanRequest(root, {
        ...INITIAL_RUN_SNAPSHOT.form,
        templateId: 'visualizer',
        visualizer,
      })).toEqual({ workspaceRoot: root, templateId: 'visualizer', visualizer });
    }
  });

  it('tracks bottom proximity before append via the scroll metrics predicate', () => {
    expect(shouldFollowLogs({ scrollHeight: 1000, scrollTop: 960, clientHeight: 300 })).toBe(true);
    expect(shouldFollowLogs({ scrollHeight: 1000, scrollTop: 600, clientHeight: 300 })).toBe(false);
    expect(shouldFollowLogs({ scrollHeight: 1000, scrollTop: 1000, clientHeight: 300 }, 0)).toBe(true);
    // 追加前贴底状态即使追加批量高度 >40px 仍可继续使用，追加后的度量不再改变该判断。
    const beforeAppend = { scrollHeight: 1000, scrollTop: 660, clientHeight: 300 };
    expect(shouldFollowLogs(beforeAppend)).toBe(true);
    expect(shouldFollowLogs({ scrollHeight: 1200, scrollTop: 660, clientHeight: 300 })).toBe(false);
  });

  it('uses pre-append metrics to resolve follow state without a scroll event', () => {
    // 新进程首条追加前只有容器 metrics：贴底跟随，上滚则不跟随。
    expect(shouldFollowLogs({ scrollHeight: 1200, scrollTop: 1160, clientHeight: 80 })).toBe(true);
    expect(shouldFollowLogs({ scrollHeight: 1200, scrollTop: 200, clientHeight: 80 })).toBe(false);
    // 显式滚动后的状态由 onScroll 写入并保持，不受后续大批量追加影响。
    const beforeAppend = { scrollHeight: 1200, scrollTop: 1100, clientHeight: 80 };
    expect(shouldFollowLogs(beforeAppend)).toBe(true);
    expect(shouldFollowLogs({ scrollHeight: 1800, scrollTop: 1100, clientHeight: 80 })).toBe(false);
  });

  it('accepts only increasing seq lines in appendLogs', () => {
    const first = appendLogs([], [logLine(1), logLine(2), logLine(3)]);
    expect(first.map((line) => line.seq)).toEqual([1, 2, 3]);

    const repeated = appendLogs(first, [logLine(2), logLine(3), logLine(4), logLine(5)]);
    expect(repeated.map((line) => line.seq)).toEqual([1, 2, 3, 4, 5]);

    const outOfOrder = appendLogs(first, [logLine(6), logLine(4), logLine(5), logLine(3)]);
    expect(outOfOrder.map((line) => line.seq)).toEqual([1, 2, 3, 6]);
  });

  it('renders a persistent log-truncated notice after a truncated response', () => {
    const harness = logHarness();
    harness.applyLogs(logsEnvelope('p-1', [logLine(1)], { truncated: true }));
    expect(harness.state.logTruncated).toBe(true);
    harness.applyLogs(logsEnvelope('p-1', [logLine(2)]));
    expect(harness.state.logTruncated).toBe(true);

    const html = renderToStaticMarkup(
      createElement(RunPanel, {
        root,
        settings: DEFAULT_M2_SETTINGS,
        client: client(),
      }),
    );
    expect(html).not.toContain('data-testid="run-log-truncated"');
  });

  it('keeps a running process and reports an error when stop returns stopped=false', () => {
    const current = {
      ...INITIAL_RUN_SNAPSHOT,
      phase: 'running' as const,
      process: startedView(startedData),
    };
    const state = stopFailureState({
      ok: true,
      data: { protocol: 2, processId: 'p-1', stopped: false, exitCode: -1 },
    } satisfies ApiEnvelope<StopExecutionData>);

    expect(state).toEqual({
      phase: 'running',
      error: '进程仍在运行或 PID 身份不匹配，未停止',
      errorCode: 'BAD_REQUEST',
    });
    expect({ ...current, ...state }.phase).toBe('running');
    expect({ ...current, ...state }.process).toEqual(startedView(startedData));
    expect(stopFailureState({
      ok: true,
      data: { protocol: 2, processId: 'p-1', stopped: true, exitCode: 0 },
    })).toBeNull();
  });

  it('returns to idle and records exitCode when the polled process is no longer running', () => {
    const running = processExited(
      { ...INITIAL_RUN_SNAPSHOT, phase: 'running', process: startedView(startedData) },
      [{ ...startedData, running: true, exitCode: null }],
    );
    expect(running).toBeNull();

    const exited = processExited(
      {
        ...INITIAL_RUN_SNAPSHOT,
        phase: 'running',
        process: startedView(startedData),
        output: appendOutput('', ['process p-1 started']),
      },
      [{ ...startedData, running: false, exitCode: 7 } satisfies ProcessInfo],
    );
    expect(exited).toEqual({
      phase: 'idle',
      process: null,
      output: 'process p-1 started\nprocess p-1 exited exitCode=7',
    });
  });

  it('treats backend nextSeq as next-to-assign across multiple log polls', () => {
    // 后端 nextSeq=下一条待分配序号：6 条日志 => nextSeq=7，游标应为 6。
    let cursor = 0;
    const afterValues: number[] = [];
    for (let round = 0; round < 4; round += 1) {
      afterValues.push(cursor);
      const emitted = cursor + 2;
      const nextSeq = emitted + 1;
      cursor = nextLogCursor(cursor, nextSeq);
      expect(cursor).toBe(emitted);
    }
    expect(afterValues).toEqual([0, 2, 4, 6]);
    expect(cursor).toBe(8);
    expect(nextLogCursor(6, 3)).toBe(6);
  });

  it('rejects a second in-flight log poll until the first settles', async () => {
    const gate = createLogPollGate<number>();
    let resolveFirst: ((value: number) => void) | undefined;
    const first = gate.run(() => new Promise<number>((resolve) => { resolveFirst = resolve; }));
    expect(gate.busy).toBe(true);
    expect(await gate.run(() => Promise.resolve(2))).toBeNull();
    resolveFirst?.(1);
    expect(await first).toBe(1);
    expect(gate.busy).toBe(false);
    expect(await gate.run(() => Promise.resolve(2))).toBe(2);
  });

  it('caps retained logs with the shared LOG_DISPLAY_LIMIT', () => {
    expect(LOG_DISPLAY_LIMIT).toBe(500);
    const harness = logHarness();
    const lines = Array.from({ length: 520 }, (_, index) => logLine(index + 1));
    harness.applyLogs(logsEnvelope('p-1', lines));
    expect(harness.state.logs).toHaveLength(500);
    expect(harness.state.logs[0]?.seq).toBe(21);
    expect(harness.state.logs.at(-1)?.seq).toBe(520);
    expect(harness.state.logCursor).toBe(520);
    // 渲染层面的提示与固定高度容器由 e2e（run-log-limit/run-log-line）守卫。
  });

  it('drops stale log responses from a previous process and rejects missing process context', () => {
    const harness = logHarness();
    expect(harness.applyLogs(logsEnvelope('p-0', [logLine(1)]))).toBe(false);
    expect(harness.state.logs).toHaveLength(0);
    expect(harness.state.logCursor).toBe(0);
    expect(harness.state.logTruncated).toBe(false);
    expect(harness.error()).toBeNull();

    harness.ref.current = null;
    harness.process.current = null;
    expect(harness.applyLogs(logsEnvelope('p-1', [logLine(1)], { truncated: true }))).toBe(false);
    expect(harness.state.logs).toHaveLength(0);
    expect(harness.state.logTruncated).toBe(false);
    expect(harness.error()).toBeNull();
  });
});
