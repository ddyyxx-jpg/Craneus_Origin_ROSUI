import { describe, expect, it } from 'vitest';
import { createAgentClient } from '../services/agentClient';
import { createM2Client } from '../services/m2Client';
import { createMockAgentTransport } from './mockTransport';

describe('mockTransport M2 routes', () => {
  it('exposes launch_arg/defaultValue on a param source fixture', async () => {
    const transport = createMockAgentTransport();
    const agent = createAgentClient(transport);
    const opened = await agent.openWorkspace({ root: '/home/ddyyxx/ROSWORK/nav2027_ws' });
    if (!opened.ok) throw new Error(opened.error.message);
    const source = opened.data.snapshot.paramSources.find((item) => item.launchArg === true);
    expect(source).toBeDefined();
    expect(source?.defaultValue).toBe(1);
  });

  it('returns protocol 2 envelopes for preview, write, plan, start, stop and processes', async () => {
    const transport = createMockAgentTransport();
    const agent = createAgentClient(transport);
    const m2 = createM2Client(transport);
    const opened = await agent.openWorkspace({ root: '/home/ddyyxx/ROSWORK/nav2027_ws' });
    if (!opened.ok) throw new Error(opened.error.message);
    const source = opened.data.snapshot.paramSources[0];
    if (!source) throw new Error('missing mock source');

    const preview = await m2.previewParamWrite({
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: source.value,
      newValue: 2.5,
    });
    expect(preview.ok && preview.data.protocol).toBe(2);
    expect(preview.ok && preview.data.wouldWrite).toBe(true);
    expect(preview.ok && preview.data.line).toBe(source.line);
    expect(preview.ok && preview.data.before).toContain(': ');
    expect(preview.ok && preview.data.after).toContain('2.5');

    const badExpected = await m2.previewParamWrite({
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: source.value === 1.25 ? 2.25 : 1.25,
      newValue: 2.5,
    });
    expect(badExpected.ok).toBe(false);
    if (!badExpected.ok) expect(badExpected.error.code).toBe('BAD_REQUEST');

    const badType = await m2.previewParamWrite({
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: source.value,
      newValue: { nested: 2.5 },
    });
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.error.code).toBe('BAD_REQUEST');

    const dryWrite = await m2.writeParam({
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: source.value,
      newValue: 2.5,
    });
    expect(dryWrite.ok && dryWrite.data.protocol).toBe(2);
    expect(dryWrite.ok && dryWrite.data.bytesWritten).toBe(0);
    expect(dryWrite.ok && dryWrite.data.backupPath).toBeNull();

    const deniedWrite = await m2.writeParam({
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: source.value,
      newValue: 2.5,
      dryRun: false,
    });
    expect(deniedWrite.ok).toBe(false);
    if (!deniedWrite.ok) expect(deniedWrite.error.code).toBe('WRITE_DISABLED');

    const write = await m2.writeParam({
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: source.value,
      newValue: 2.5,
      dryRun: false,
      allowWrite: true,
    });
    expect(write.ok && write.data.protocol).toBe(2);
    expect(write.ok && write.data.bytesWritten).toBeGreaterThan(0);

    const plan = await m2.planExecution({ workspaceRoot: opened.data.root, templateId: 'build' });
    expect(plan.ok && plan.data.protocol).toBe(2);
    expect(plan.ok && plan.data.dryRun).toBe(true);
    expect(plan.ok && plan.data.argv).toEqual(['colcon', 'build', '--base-paths', opened.data.root]);

    const launch = await m2.planExecution({
      workspaceRoot: opened.data.root,
      templateId: 'launch',
      packageName: 'demo_pkg',
      launchFile: 'launch/demo.launch.py',
    });
    expect(launch.ok && launch.data.argv).toEqual(['ros2', 'launch', 'demo_pkg', 'launch/demo.launch.py']);
    const node = await m2.planExecution({
      workspaceRoot: opened.data.root,
      templateId: 'node',
      packageName: 'demo_pkg',
      nodeName: 'talker',
    });
    expect(node.ok && node.data.argv).toEqual(['ros2', 'run', 'demo_pkg', 'talker']);
    const rviz = await m2.planExecution({ workspaceRoot: opened.data.root, templateId: 'visualizer', visualizer: 'rviz' });
    expect(rviz.ok && rviz.data.argv).toEqual(['rviz2']);
    const gazebo = await m2.planExecution({ workspaceRoot: opened.data.root, templateId: 'visualizer', visualizer: 'gazebo' });
    expect(gazebo.ok && gazebo.data.argv).toEqual(['gazebo']);
    const bad = await m2.planExecution({ workspaceRoot: opened.data.root, templateId: 'launch' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('BAD_REQUEST');

    const dryStart = await m2.startExecution({
      workspaceRoot: opened.data.root,
      templateId: 'build',
    });
    expect(dryStart.ok && dryStart.data.protocol).toBe(2);
    expect(dryStart.ok && dryStart.data.dryRun).toBe(true);

    const deniedStart = await m2.startExecution({
      workspaceRoot: opened.data.root,
      templateId: 'build',
      dryRun: false,
    });
    expect(deniedStart.ok).toBe(false);
    if (!deniedStart.ok) expect(deniedStart.error.code).toBe('WRITE_DISABLED');

    const start = await m2.startExecution({
      workspaceRoot: opened.data.root,
      templateId: 'build',
      dryRun: false,
      allowExecute: true,
    });
    expect(start.ok && start.data.protocol).toBe(2);
    expect(start.ok && start.data.dryRun).toBe(false);
    if (!start.ok || start.data.dryRun) throw new Error('missing started process');
    const processId = start.data.processId;

    const processes = await m2.listProcesses();
    expect(processes.ok && processes.data.protocol).toBe(2);
    expect(processes.ok && processes.data.processes.some((item) => item.processId === processId)).toBe(true);

    const stop = await m2.stopExecution({ processId });
    expect(stop.ok && stop.data.protocol).toBe(2);
    expect(stop.ok && stop.data.stopped).toBe(true);

    const stopped = await m2.listProcesses();
    expect(stopped.ok && stopped.data.processes[0]?.running).toBe(false);

    const repeatStop = await m2.stopExecution({ processId });
    expect(repeatStop.ok && repeatStop.data.stopped).toBe(false);
  });

  it('deep-compares array expectedValue and rejects nested object newValue', async () => {
    const transport = createMockAgentTransport();
    const agent = createAgentClient(transport);
    const m2 = createM2Client(transport);
    const opened = await agent.openWorkspace({ root: '/home/ddyyxx/ROSWORK/craneus_pcd2pgm_advanced' });
    if (!opened.ok) throw new Error(opened.error.message);
    const source = opened.data.snapshot.paramSources.find((item) => item.valueType === 'string_array');
    if (!source) throw new Error('missing array mock source');
    const successfulRequest = {
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: ['1.25', 'gain'],
      newValue: ['2.5', 'tolerance'],
    };
    const arrayPreview = await transport.request('POST', '/api/param/write/preview', successfulRequest);
    expect(arrayPreview.ok).toBe(true);
    const arrayWrite = await transport.request('POST', '/api/param/write', {
      ...successfulRequest,
      dryRun: false,
      allowWrite: true,
    });
    expect(arrayWrite.ok).toBe(true);

    const wrongArray = await m2.previewParamWrite({
      ...successfulRequest,
      expectedValue: ['gain', '1.25'],
    });
    expect(wrongArray.ok).toBe(false);
    if (!wrongArray.ok) expect(wrongArray.error.code).toBe('BAD_REQUEST');

    const nestedObject = await m2.previewParamWrite({
      ...successfulRequest,
      newValue: { nested: { value: 2.5 } },
    });
    expect(nestedObject.ok).toBe(false);
    if (!nestedObject.ok) expect(nestedObject.error.code).toBe('BAD_REQUEST');

    const nestedArray = await m2.previewParamWrite({
      ...successfulRequest,
      newValue: [[2.5]],
    });
    expect(nestedArray.ok).toBe(false);
    if (!nestedArray.ok) expect(nestedArray.error.code).toBe('BAD_REQUEST');
  });

  it('rejects empty newValue arrays in preview and write', async () => {
    const transport = createMockAgentTransport();
    const agent = createAgentClient(transport);
    const m2 = createM2Client(transport);
    const opened = await agent.openWorkspace({ root: '/home/ddyyxx/ROSWORK/craneus_pcd2pgm_advanced' });
    if (!opened.ok) throw new Error(opened.error.message);
    const source = opened.data.snapshot.paramSources.find((item) => item.valueType === 'string_array');
    if (!source) throw new Error('missing array mock source');
    const request = {
      sourceId: source.sourceId,
      filePath: source.filePath,
      keyPath: source.keyPath,
      expectedValue: ['1.25', 'gain'],
      newValue: [],
    };

    const preview = await m2.previewParamWrite(request);
    expect(preview.ok).toBe(false);
    if (!preview.ok) expect(preview.error.code).toBe('BAD_REQUEST');

    const write = await m2.writeParam({ ...request, dryRun: false, allowWrite: true });
    expect(write.ok).toBe(false);
    if (!write.ok) expect(write.error.code).toBe('BAD_REQUEST');
  });

  it('rejects execution plan/start outside the mock allowed roots', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const unknownRoot = '/home/ddyyxx/ROSWORK/outside_ws';

    const plan = await m2.planExecution({ workspaceRoot: unknownRoot, templateId: 'build' });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error.code).toBe('ROOT_NOT_ALLOWED');

    const start = await m2.startExecution({ workspaceRoot: unknownRoot, templateId: 'build', dryRun: false, allowExecute: true });
    expect(start.ok).toBe(false);
    if (!start.ok) expect(start.error.code).toBe('ROOT_NOT_ALLOWED');
  });

  it('applies a one-shot forced error from window.__rosuiM2NextError', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const bridge = globalThis as unknown as {
      __rosuiM2NextError?: { code: string; message: string };
    };
    bridge.__rosuiM2NextError = { code: 'WRITE_DISABLED', message: 'forced' };
    const first = await m2.listProcesses();
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.error.code).toBe('WRITE_DISABLED');
      expect(first.error.message).toBe('forced');
    }
    expect(bridge.__rosuiM2NextError).toBeUndefined();
    const second = await m2.listProcesses();
    expect(second.ok).toBe(true);
  });
});
