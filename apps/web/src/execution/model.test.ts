import { describe, expect, it } from 'vitest';
import type { ApiEnvelope } from '../services/agentClient';
import type { PlanExecutionData, StartExecutionData } from '../services/m2Client';
import { DEFAULT_M2_SETTINGS, type M2Settings } from '../settings';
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
  processView,
  startedView,
} from './model';

const liveSettings: M2Settings = { ...DEFAULT_M2_SETTINGS, executionDryRun: false };
const root = '/home/ddyyxx/ros2_ws';

function planData(overrides: Partial<PlanExecutionData> = {}): PlanExecutionData {
  return {
    protocol: 2,
    templateId: 'build',
    argv: ['colcon', 'build', '--base-paths', root],
    cwd: root,
    env: { ROSUI_WORKSPACE_ROOT: root, PYTHONUNBUFFERED: '1' },
    dryRun: true,
    warnings: ['build writes build/install/log under the workspace root'],
    ...overrides,
  };
}

function startedData(overrides: Partial<Extract<StartExecutionData, { dryRun: false }>> = {}): Extract<StartExecutionData, { dryRun: false }> {
  return {
    protocol: 2,
    processId: 'proc-42',
    templateId: 'launch',
    argv: ['ros2', 'launch', 'demo_pkg', 'demo.launch.py'],
    cwd: root,
    dryRun: false,
    startedAt: '2026-12-03T09:45:00Z',
    pid: 4242,
    ...overrides,
  };
}

describe('execution model', () => {
  it('exposes exactly four templates and three visualizers', () => {
    expect(RUN_TEMPLATES.map((item) => item.id)).toEqual(['build', 'launch', 'node', 'visualizer']);
    expect(RUN_VISUALIZERS.map((item) => item.id)).toEqual(['rviz', 'gazebo', 'none']);
    expect(RUN_TEMPLATES).toHaveLength(4);
    expect(RUN_VISUALIZERS).toHaveLength(3);
  });

  it('defaults to dryRun=true and the build template', () => {
    expect(DEFAULT_M2_SETTINGS.executionDryRun).toBe(true);
    expect(effectiveDryRun(DEFAULT_M2_SETTINGS)).toBe(true);
    expect(INITIAL_RUN_SNAPSHOT.phase).toBe('idle');
    expect(INITIAL_RUN_SNAPSHOT.form.templateId).toBe('build');
    expect(INITIAL_RUN_SNAPSHOT.plan).toBeNull();
    expect(INITIAL_RUN_SNAPSHOT.processes).toHaveLength(0);
  });

  it('builds minimal request bodies per template', () => {
    expect(buildPlanRequest(root, { ...INITIAL_RUN_SNAPSHOT.form })).toEqual({
      workspaceRoot: root,
      templateId: 'build',
    });
    expect(buildPlanRequest(root, {
      templateId: 'launch',
      packageName: ' demo_pkg ',
      launchFile: ' launch/demo.launch.py ',
      nodeName: '',
      visualizer: 'rviz',
    })).toEqual({
      workspaceRoot: root,
      templateId: 'launch',
      packageName: 'demo_pkg',
      launchFile: 'launch/demo.launch.py',
    });
    expect(buildPlanRequest(root, {
      templateId: 'node',
      packageName: 'demo_pkg',
      launchFile: '',
      nodeName: 'talker',
      visualizer: 'rviz',
    })).toEqual({
      workspaceRoot: root,
      templateId: 'node',
      packageName: 'demo_pkg',
      nodeName: 'talker',
    });
    expect(buildPlanRequest(root, {
      templateId: 'visualizer',
      packageName: '',
      launchFile: '',
      nodeName: '',
      visualizer: 'gazebo',
    })).toEqual({
      workspaceRoot: root,
      templateId: 'visualizer',
      visualizer: 'gazebo',
    });
  });

  it('derives plan and process views with real numbers', () => {
    const plan = planView(planData(), DEFAULT_M2_SETTINGS);
    expect(plan.argv).toEqual(['colcon', 'build', '--base-paths', root]);
    expect(plan.argv).toHaveLength(4);
    expect(plan.warnings).toHaveLength(1);
    expect(plan.cwd).toBe(root);
    expect(plan.effectiveDryRun).toBe(true);

    const process = processView({
      processId: 'proc-7',
      templateId: 'node',
      argv: ['ros2', 'run', 'demo_pkg', 'talker'],
      cwd: root,
      pid: 777,
      startedAt: '2026-12-03T09:44:00Z',
      running: true,
      exitCode: null,
    });
    expect(process.pid).toBe(777);
    expect(process.argv).toHaveLength(4);

    const started = startedView(startedData());
    expect(started.processId).toBe('proc-42');
    expect(started.pid).toBe(4242);
    expect(started.startedAt).toBe('2026-12-03T09:45:00Z');
  });

  it('gates capabilities on phase, settings and plan presence', () => {
    expect(capabilities('idle', DEFAULT_M2_SETTINGS, false, false)).toEqual({
      planEnabled: true,
      executeEnabled: false,
      stopEnabled: false,
      confirmRequired: false,
      writeDisabled: false,
    });
    expect(capabilities('planned', DEFAULT_M2_SETTINGS, true, false)).toEqual({
      planEnabled: true,
      executeEnabled: true,
      stopEnabled: false,
      confirmRequired: false,
      writeDisabled: false,
    });
    expect(capabilities('planned', liveSettings, true, false)).toEqual({
      planEnabled: true,
      executeEnabled: true,
      stopEnabled: false,
      confirmRequired: true,
      writeDisabled: false,
    });
    expect(capabilities('planned', DEFAULT_M2_SETTINGS, true, false).writeDisabled).toBe(false);
    expect(capabilities('planned', { ...liveSettings, allowProductionWrite: false }, true, false).writeDisabled).toBe(false);
    expect(capabilities('running', liveSettings, true, true)).toEqual({
      planEnabled: true,
      executeEnabled: false,
      stopEnabled: true,
      confirmRequired: true,
      writeDisabled: false,
    });
    expect(capabilities('starting', liveSettings, true, false).executeEnabled).toBe(false);
  });

  it('formats WRITE_DISABLED without changing the frozen error code set', () => {
    const denied: ApiEnvelope<unknown> = {
      ok: false,
      error: { code: 'WRITE_DISABLED', message: 'write disabled' },
    };
    const result = describeEnvelopeError(denied, 'unused');
    expect(result.code).toBe('WRITE_DISABLED');
    expect(result.message).toContain('WRITE_DISABLED');
    expect(result.message).toContain('executionDryRun=false');
    expect(describeEnvelopeError({ ok: true, data: 1 }, 'fallback')).toEqual({
      message: 'fallback',
      code: null,
    });
  });

  it('keeps the last 200 output lines', () => {
    const lines = Array.from({ length: 250 }, (_, index) => `line-${index + 1}`);
    const output = appendOutput('seed', lines);
    const kept = output.split('\n');
    expect(kept).toHaveLength(200);
    expect(kept[0]).toBe('line-51');
    expect(kept[199]).toBe('line-250');
  });
});
