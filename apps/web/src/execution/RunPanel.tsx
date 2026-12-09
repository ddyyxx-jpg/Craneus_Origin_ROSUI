import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { ApiEnvelope, ErrorCode } from '../services/agentClient';
import type { ExecutionLogsData, StopExecutionData } from '../services/m2Client';
import type { M2Settings } from '../settings';
import {
  RUN_TEMPLATES,
  RUN_VISUALIZERS,
  appendOutput,
  buildPlanRequest,
  capabilities,
  describeEnvelopeError,
  effectiveDryRun,
  appendLogs,
  LOG_DISPLAY_LIMIT,
  createLogPollGate,
  INITIAL_RUN_SNAPSHOT,
  type LogScrollMetrics,
  nextLogCursor,
  planView,
  processExited,
  processView,
  shouldFollowLogs,
  startedView,
  type ExecutionClient,
  type RunFormValues,
  type RunPhase,
  type RunProcessView,
  type RunSnapshot,
  type RunTemplateId,
  type VisualizerId,
} from './model';

export interface RunPanelProps {
  root: string;
  settings: M2Settings;
  client: ExecutionClient;
}

function errorState(message: string, code: ErrorCode | null, phase: RunPhase = 'error'): Partial<RunSnapshot> {
  return { phase, error: message, errorCode: code };
}

export function stopFailureState(envelope: ApiEnvelope<StopExecutionData>): Partial<RunSnapshot> | null {
  if (!envelope.ok) {
    const { message, code } = describeEnvelopeError(envelope, 'Failed to stop process');
    return errorState(message, code, 'running');
  }
  if (envelope.data.stopped === false) {
    return errorState('进程仍在运行或 PID 身份不匹配，未停止', 'BAD_REQUEST', 'running');
  }
  return null;
}

/** 日志轮询使用的进程身份与游标快照；进程停止/退出时清空，旧进程响应直接丢弃。 */
export interface LogInput {
  processId: string;
  logCursor: number;
}

/** 纯函数核心：仅接受与当前进程身份一致的响应，测试可直接覆盖竞态场景。 */
export function makeApplyLogs(
  setSnapshot: (updater: (current: RunSnapshot) => RunSnapshot) => void,
  logInputRef: { current: LogInput | null },
  processRef?: { current: RunProcessView | null },
) {
  return function applyLogs(envelope: ApiEnvelope<ExecutionLogsData>): boolean {
    if (!envelope.ok) return false;
    const input = logInputRef.current;
    const currentProcessId = processRef?.current?.processId ?? null;
    // 进程身份必须与轮询快照及当前 processRef 同时一致，旧进程响应直接丢弃。
    if (
      !input ||
      !currentProcessId ||
      envelope.data.processId !== input.processId ||
      envelope.data.processId !== currentProcessId
    ) return false;
    const { lines, nextSeq, running, exitCode, truncated } = envelope.data;
    if (!running) {
      logInputRef.current = null;
      if (processRef) processRef.current = null;
    }
    setSnapshot((current) => ({
      ...current,
      logs: appendLogs(current.logs, lines),
      logCursor: nextLogCursor(input.logCursor, nextSeq),
      logTruncated: current.logTruncated || truncated,
      exitCode: running ? null : exitCode,
      ...(current.phase === 'running' && !running
        ? { phase: 'idle' as const, process: null }
        : {}),
    }));
    return lines.length > 0;
  };
}

export function RunPanel(props: RunPanelProps) {
  const { root, settings, client } = props;
  const [snapshot, setSnapshot] = useState<RunSnapshot>(INITIAL_RUN_SNAPSHOT);
  const processRef = useRef(snapshot.process);
  processRef.current = snapshot.process;
  // 日志响应以该快照（而非渲染中的 state）为准，避免跨进程旧响应污染游标。
  const logInputRef = useRef<LogInput | null>(null);
  // 慢轮询可能与定时器下一跳重叠；同一游标只允许一个在途请求，避免重复追加。
  const logsPollGateRef = useRef<ReturnType<typeof createLogPollGate<ApiEnvelope<ExecutionLogsData>>> | null>(null);
  if (!logsPollGateRef.current) logsPollGateRef.current = createLogPollGate<ApiEnvelope<ExecutionLogsData>>();
  const logViewRef = useRef<HTMLDivElement | null>(null);
  // 追加前是否贴底由 onScroll 维护；无 scroll 事件时首次追加前用容器实际 metrics 兜底。
  // 一次批量追加 >40px 后仍保留追加前状态，避免错误退出跟随。
  const followLogsRef = useRef(true);
  // 新进程首条追加前容器尚无可读 metrics；标记后由下一次追加兜底读取。
  const followUnseenRef = useRef(true);
  const followMetricsRef = useRef<LogScrollMetrics | null>(null);

  const processId = snapshot.process?.processId ?? null;
  // 新进程或卸载时重置跟随状态，避免上一进程的上滚位置影响新进程首条日志。
  useEffect(() => {
    followLogsRef.current = true;
    followUnseenRef.current = true;
    followMetricsRef.current = null;
    const element = logViewRef.current;
    if (element) {
      followMetricsRef.current = {
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
        clientHeight: element.clientHeight,
      };
    }
    return () => {
      followLogsRef.current = true;
      followUnseenRef.current = true;
      followMetricsRef.current = null;
    };
  }, [processId]);

  // 新日志到达时只读取追加前保存的跟随状态，不在追加后重新计算，否则大批量追加会错误退出跟随。
  useEffect(() => {
    const element = logViewRef.current;
    if (!element || snapshot.logs.length === 0) return;
    let shouldFollow = followLogsRef.current;
    if (followUnseenRef.current) {
      // 无 scroll 事件时用追加前读取的容器 metrics 兜底；未读到则保持重置后的跟随。
      const metrics = followMetricsRef.current;
      shouldFollow = metrics ? shouldFollowLogs(metrics) : true;
      followLogsRef.current = shouldFollow;
      followUnseenRef.current = false;
    }
    if (shouldFollow) element.scrollTop = element.scrollHeight;
  }, [snapshot.logs]);

  // 仅在进程存活且 running 时维护日志上下文；停止或自然退出会清空，后续 tick 不再 Poll。
  useEffect(() => {
    const process = snapshot.process;
    if (snapshot.phase === 'running' && process) {
      logInputRef.current = { processId: process.processId, logCursor: snapshot.logCursor };
    } else {
      logInputRef.current = null;
    }
  }, [snapshot.phase, snapshot.process, snapshot.logCursor]);

  const applyLogs = useCallback(makeApplyLogs(setSnapshot, logInputRef, processRef), []);

  const refreshLogs = useCallback(async (): Promise<boolean> => {
    const input = logInputRef.current;
    const gate = logsPollGateRef.current;
    if (!input || !gate) return false;
    try {
      const envelope = await gate.run(() => client.executionLogs({
        processId: input.processId,
        after: input.logCursor,
      }));
      return envelope === null ? false : applyLogs(envelope);
    } catch {
      return false;
    }
  }, [applyLogs, client]);

  const refreshProcesses = useCallback(async () => {
    const envelope = await client.listProcesses();
    if (!envelope.ok) {
      const { message, code } = describeEnvelopeError(envelope, 'Failed to list processes');
      setSnapshot((current) => ({ ...current, ...errorState(message, code, current.phase) }));
      return envelope;
    }
    setSnapshot((current) => {
      const processes = envelope.data.processes.map(processView);
      const exited = processExited(current, envelope.data.processes);
      if (exited) logInputRef.current = null;
      return exited ? { ...current, ...exited, processes } : { ...current, processes };
    });
    return envelope;
  }, [client]);

  useEffect(() => {
    let active = true;
    void client.listProcesses().then((envelope) => {
      if (!active || !envelope.ok) return;
      setSnapshot((current) => ({
        ...current,
        processes: envelope.data.processes.map(processView),
      }));
    });
    return () => {
      active = false;
    };
  }, [client]);

  useEffect(() => {
    if (snapshot.phase !== 'running') return;
    // tick 捕获启动时的进程身份；若期间切换进程，响应携带的旧 processId 会被 applyLogs 丢弃。
    const tickProcessId = snapshot.process?.processId ?? null;
    let active = true;
    const tick = async (): Promise<void> => {
      if (!tickProcessId || logInputRef.current?.processId !== tickProcessId) return;
      const hadLines = await refreshLogs();
      if (!active) return;
      if (hadLines) await refreshProcesses();
    };
    void tick();
    const timer = setInterval(() => {
      void tick();
    }, 500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshLogs, refreshProcesses, snapshot.phase, snapshot.process?.processId]);

  function updateField<K extends keyof RunFormValues>(key: K, value: RunFormValues[K]): void {
    setSnapshot((current) => ({
      ...current,
      form: { ...current.form, [key]: value },
      plan: null,
      process: null,
      logs: [],
      logCursor: 0,
      logTruncated: false,
      exitCode: null,
      error: null,
      errorCode: null,
      phase: current.phase === 'error' ? 'idle' : current.phase,
    }));
  }

  async function handlePlan(): Promise<void> {
    setSnapshot((current) => ({ ...current, phase: 'planning', error: null, errorCode: null }));
    try {
      const request = buildPlanRequest(root, snapshot.form);
      const envelope = await client.planExecution(request);
      if (!envelope.ok) {
        const { message, code } = describeEnvelopeError(envelope, 'Failed to plan execution');
        setSnapshot((current) => ({ ...current, ...errorState(message, code) }));
        return;
      }
      setSnapshot((current) => ({
        ...current,
        phase: 'planned',
        plan: planView(envelope.data, settings),
        process: null,
      }));
    } catch (error) {
      setSnapshot((current) => ({
        ...current,
        ...errorState(`Plan failed: ${String(error)}`, null),
      }));
    }
  }

  async function handleStart(confirmed: boolean): Promise<void> {
    const plan = snapshot.plan;
    if (!plan) return;
    const dryRun = effectiveDryRun(settings);
    if (!dryRun && !confirmed) {
      setSnapshot((current) => ({ ...current, phase: 'confirming' }));
      return;
    }
    setSnapshot((current) => ({ ...current, phase: 'starting', error: null, errorCode: null }));
    try {
      const request = {
        ...buildPlanRequest(root, snapshot.form),
        dryRun,
        allowExecute: !dryRun && confirmed,
      };
      const envelope: ApiEnvelope<import('../services/m2Client').StartExecutionData> =
        await client.startExecution(request);
      if (!envelope.ok) {
        const { message, code } = describeEnvelopeError(envelope, 'Failed to start execution');
        setSnapshot((current) => ({ ...current, ...errorState(message, code) }));
        return;
      }
      if (envelope.data.dryRun) {
        setSnapshot((current) => ({
          ...current,
          phase: 'planned',
          plan: planView(envelope.data, settings),
          process: null,
          output: appendOutput(current.output, [
            'dry-run preview: ' + envelope.data.argv.join(' '),
          ]),
        }));
        return;
      }
      const started = startedView(envelope.data);
      setSnapshot((current) => ({
        ...current,
        phase: 'running',
        process: started,
        plan: { ...current.plan!, effectiveDryRun: false },
        logs: [],
        logCursor: 0,
        logTruncated: false,
        exitCode: null,
        output: appendOutput(current.output, [
          `process ${started.processId} pid=${started.pid} started`,
        ]),
      }));
      await refreshProcesses();
    } catch (error) {
      setSnapshot((current) => ({
        ...current,
        ...errorState(`Start failed: ${String(error)}`, null),
      }));
    }
  }

  async function handleStop(): Promise<void> {
    const process = snapshot.process;
    if (!process) return;
    setSnapshot((current) => ({ ...current, phase: 'stopping', error: null, errorCode: null }));
    try {
      const envelope = await client.stopExecution({ processId: process.processId });
      const failed = stopFailureState(envelope);
      if (failed) {
        setSnapshot((current) => ({ ...current, ...failed }));
        return;
      }
      if (!envelope.ok) return;
      setSnapshot((current) => ({
        ...current,
        phase: 'idle',
        process: null,
        plan: null,
        exitCode: envelope.data.exitCode,
        output: appendOutput(current.output, [
          `process ${process.processId} stopped exitCode=${String(envelope.data.exitCode)}`,
        ]),
      }));
      processRef.current = null;
      logInputRef.current = null;
      await refreshProcesses();
    } catch (error) {
      setSnapshot((current) => ({
        ...current,
        ...errorState(`Stop failed: ${String(error)}`, null, 'running'),
      }));
    }
  }

  const caps = capabilities(snapshot.phase, settings, snapshot.plan !== null, snapshot.process !== null);
  const dryRun = effectiveDryRun(settings);
  const argvText = snapshot.plan?.argv.join(' ') ?? '';
  const processArgv = snapshot.process?.argv.join(' ') ?? '';
  const confirmVisible = snapshot.phase === 'confirming';

  function selectTemplate(event: ChangeEvent<HTMLSelectElement>): void {
    updateField('templateId', event.target.value as RunTemplateId);
  }

  function selectVisualizer(event: ChangeEvent<HTMLSelectElement>): void {
    updateField('visualizer', event.target.value as VisualizerId);
  }

  return (
    <section className="m2-run" data-testid="run-panel" data-phase={snapshot.phase}>
      <header className="m2-run-header">
        <span data-testid="run-phase">{snapshot.phase}</span>
        <span data-testid="run-dry-run-state" data-dry-run={dryRun ? 'true' : 'false'}>
          {dryRun ? 'DRY-RUN' : 'LIVE'}
        </span>
      </header>

      <div className="m2-run-form">
        <label htmlFor="run-template">模板</label>
        <select
          id="run-template"
          data-testid="run-template"
          value={snapshot.form.templateId}
          onChange={selectTemplate}
          disabled={!caps.planEnabled}
        >
          {RUN_TEMPLATES.map((template) => (
            <option key={template.id} value={template.id}>
              {template.label}
            </option>
          ))}
        </select>

        {(snapshot.form.templateId === 'launch' || snapshot.form.templateId === 'node') && (
          <label htmlFor="run-package">包名</label>
        )}
        {(snapshot.form.templateId === 'launch' || snapshot.form.templateId === 'node') && (
          <input
            id="run-package"
            data-testid="run-package"
            value={snapshot.form.packageName}
            onChange={(event) => updateField('packageName', event.target.value)}
            disabled={!caps.planEnabled}
          />
        )}

        {snapshot.form.templateId === 'launch' && <label htmlFor="run-launch-file">Launch 文件</label>}
        {snapshot.form.templateId === 'launch' && (
          <input
            id="run-launch-file"
            data-testid="run-launch-file"
            value={snapshot.form.launchFile}
            onChange={(event) => updateField('launchFile', event.target.value)}
            disabled={!caps.planEnabled}
          />
        )}

        {snapshot.form.templateId === 'node' && <label htmlFor="run-node">节点名</label>}
        {snapshot.form.templateId === 'node' && (
          <input
            id="run-node"
            data-testid="run-node"
            value={snapshot.form.nodeName}
            onChange={(event) => updateField('nodeName', event.target.value)}
            disabled={!caps.planEnabled}
          />
        )}

        {snapshot.form.templateId === 'visualizer' && (
          <label htmlFor="run-visualizer">可视化</label>
        )}
        {snapshot.form.templateId === 'visualizer' && (
          <select
            id="run-visualizer"
            data-testid="run-visualizer"
            value={snapshot.form.visualizer}
            onChange={selectVisualizer}
            disabled={!caps.planEnabled}
          >
            {RUN_VISUALIZERS.map((visualizer) => (
              <option key={visualizer.id} value={visualizer.id}>
                {visualizer.label}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="m2-run-actions">
        <button
          type="button"
          data-testid="run-plan"
          onClick={() => void handlePlan()}
          disabled={!caps.planEnabled}
        >
          Preview plan
        </button>
        <button
          type="button"
          data-testid="run-execute"
          onClick={() => void handleStart(false)}
          disabled={!caps.executeEnabled}
        >
          {dryRun ? 'Dry-run execute' : 'Execute'}
        </button>
        <button
          type="button"
          data-testid="run-stop"
          onClick={() => void handleStop()}
          disabled={!caps.stopEnabled}
        >
          Stop
        </button>
      </div>

      {confirmVisible && (
        <div className="m2-run-confirm" data-testid="run-confirm">
          <span>Real execution is disabled by default. Confirm to run outside dry-run.</span>
          <button
            type="button"
            data-testid="run-confirm-accept"
            onClick={() => void handleStart(true)}
          >
            Confirm execute
          </button>
          <button
            type="button"
            data-testid="run-confirm-cancel"
            onClick={() => setSnapshot((current) => ({ ...current, phase: 'planned' }))}
          >
            Cancel
          </button>
        </div>
      )}

      {!dryRun && !confirmVisible && caps.writeDisabled && (
        <p className="m2-run-write-disabled" data-testid="run-write-disabled">
          WRITE_DISABLED: real execution requires executionDryRun=false and confirmation.
        </p>
      )}

      <div className="m2-run-preview">
        <label htmlFor="run-argv">argv</label>
        <output id="run-argv" data-testid="run-argv" data-argv={argvText}>
          {argvText}
        </output>
        <output data-testid="run-cwd">{snapshot.plan?.cwd ?? ''}</output>
        <ul data-testid="run-warnings">
          {(snapshot.plan?.warnings ?? []).map((warning, index) => (
            <li key={`${index}-${warning}`}>{warning}</li>
          ))}
        </ul>
      </div>

      <div className="m2-run-process">
        <span data-testid="run-process-id">{snapshot.process?.processId ?? ''}</span>
        <span data-testid="run-process-pid">{snapshot.process?.pid ?? ''}</span>
        <span data-testid="run-process-argv">{processArgv}</span>
        <ul data-testid="run-processes">
          {snapshot.processes.map((process) => (
            <li key={process.processId} data-process-id={process.processId}>
              {process.templateId} {process.argv.join(' ')}
            </li>
          ))}
        </ul>
      </div>

      <pre data-testid="run-output">{snapshot.output}</pre>
      <div
        ref={logViewRef}
        className="m2-run-log"
        data-testid="run-log"
        data-exit-code={snapshot.exitCode === null ? undefined : String(snapshot.exitCode)}
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          followMetricsRef.current = { scrollHeight, scrollTop, clientHeight };
          followLogsRef.current = shouldFollowLogs(followMetricsRef.current);
          // 用户一旦触发 scroll，后续追加不再用兜底 metrics 覆盖该显式状态。
          followUnseenRef.current = false;
        }}
      >
        {snapshot.logs.length === 0 ? (
          <div className="m2-run-log-empty" data-testid="run-log-empty">no log lines yet</div>
        ) : (
          snapshot.logs.map((line) => (
            <div
              className="m2-run-log-line"
              data-testid="run-log-line"
              data-seq={line.seq}
              data-stream={line.stream}
              key={line.seq}
            >
              <span data-testid="run-log-line-seq">{line.seq}</span>
              <span data-testid="run-log-line-stream">{line.stream}</span>
              <span data-testid="run-log-line-text">{line.text}</span>
              <span data-testid="run-log-line-at">{line.at}</span>
            </div>
          ))
        )}
        {snapshot.exitCode !== null ? (
          <div className="m2-run-log-exit" data-testid="run-log-exit">
            exitCode={snapshot.exitCode}
          </div>
        ) : null}
      </div>
      {snapshot.logTruncated ? (
        <div className="m2-run-log-truncated" data-testid="run-log-truncated">
          日志已截断，仅保留最近部分
        </div>
      ) : null}
      {snapshot.logs.length > 0 && (
        <div className="m2-run-log-limit" data-testid="run-log-limit">
          仅显示最近 {LOG_DISPLAY_LIMIT} 行
        </div>
      )}
      {snapshot.error !== null && (
        <div
          className="m2-run-error"
          data-testid="run-error"
          data-code={snapshot.errorCode ?? undefined}
        >
          {snapshot.error}
        </div>
      )}
    </section>
  );
}

export default RunPanel;
