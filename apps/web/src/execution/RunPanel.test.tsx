import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ApiEnvelope } from '../services/agentClient';
import type {
  ListProcessesData,
  PlanExecutionData,
  StartExecutionData,
  StopExecutionData,
} from '../services/m2Client';
import { DEFAULT_M2_SETTINGS, type M2Settings } from '../settings';
import { RUN_TEMPLATES, RUN_VISUALIZERS } from './model';
import { RunPanel } from './RunPanel';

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

function client(overrides: Partial<Parameters<typeof RunPanel>[0]['client']> = {}) {
  return {
    planExecution: () => Promise.resolve({ ok: true, data: planData } as ApiEnvelope<PlanExecutionData>),
    startExecution: () => Promise.resolve({ ok: true, data: planData } as ApiEnvelope<StartExecutionData>),
    stopExecution: () => Promise.resolve({ ok: true, data: { protocol: 2, processId: 'p-1', stopped: true, exitCode: 0 } } as ApiEnvelope<StopExecutionData>),
    listProcesses: () => Promise.resolve({ ok: true, data: { protocol: 2, processes: [] } } as ApiEnvelope<ListProcessesData>),
    ...overrides,
  };
}

function markup(settings: M2Settings = DEFAULT_M2_SETTINGS, overrides: Partial<Parameters<typeof RunPanel>[0]['client']> = {}) {
  return renderToStaticMarkup(
    createElement(RunPanel, { root, settings, client: client(overrides) }),
  );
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
    ]) {
      expect(html).toContain(`data-testid="${testId}"`);
    }
    expect(html).toContain('data-phase="idle"');
    expect(html).toContain('data-dry-run="true"');
    expect(html).toContain('>DRY-RUN<');
    expect(html).not.toContain('data-testid="run-confirm"');
    expect(html).not.toContain('data-testid="run-write-disabled"');
    expect(html).not.toContain('data-testid="run-error"');
  });

  it('offers all four templates in the selector', () => {
    const html = markup();
    expect(html).toContain('<option value="build"');
    expect(html).toContain('<option value="launch"');
    expect(html).toContain('<option value="node"');
    expect(html).toContain('<option value="visualizer"');
    expect(html).not.toContain('<option value="rviz"');
    expect(html).not.toContain('<option value="gazebo"');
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
    expect(RUN_VISUALIZERS.map((item) => item.id)).toEqual(['rviz', 'gazebo']);
  });
});
