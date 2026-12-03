import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import type { ApiEnvelope, ErrorCode } from '../services/agentClient';
import type { StopExecutionData } from '../services/m2Client';
import type { M2Settings } from '../settings';
import {
  RUN_TEMPLATES,
  RUN_VISUALIZERS,
  appendOutput,
  buildPlanRequest,
  capabilities,
  describeEnvelopeError,
  effectiveDryRun,
  INITIAL_RUN_SNAPSHOT,
  planView,
  processExited,
  processView,
  startedView,
  type ExecutionClient,
  type RunFormValues,
  type RunPhase,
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

export function RunPanel(props: RunPanelProps) {
  const { root, settings, client } = props;
  const [snapshot, setSnapshot] = useState<RunSnapshot>(INITIAL_RUN_SNAPSHOT);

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
    const timer = setInterval(() => {
      void refreshProcesses();
    }, 1000);
    return () => clearInterval(timer);
  }, [snapshot.phase, refreshProcesses]);

  function updateField<K extends keyof RunFormValues>(key: K, value: RunFormValues[K]): void {
    setSnapshot((current) => ({
      ...current,
      form: { ...current.form, [key]: value },
      plan: null,
      process: null,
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
        output: appendOutput(current.output, [
          `process ${process.processId} stopped exitCode=${String(envelope.data.exitCode)}`,
        ]),
      }));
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
