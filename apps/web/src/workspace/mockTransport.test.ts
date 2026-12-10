import { describe, expect, it } from 'vitest';
import { createAgentClient } from '../services/agentClient';
import { createM2Client } from '../services/m2Client';
import { createM3Client } from '../services/m3Client';
import { createMockAgentTransport, MOCK_ROOTS } from './mockTransport';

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

  it('returns protocol 3 envelopes and error codes for drivers/topics/file-read v3 routes', async () => {
    const transport = createMockAgentTransport();
    const m3 = createM3Client(transport);
    const root = MOCK_ROOTS[0]!.path;
    const badRoot = '/home/ddyyxx/ROSWORK/outside_ws';

    const drivers = await m3.scanDrivers({ root });
    expect(drivers.ok && drivers.data.protocol).toBe(3);
    expect(drivers.ok && drivers.data.root).toBe(root);
    expect(drivers.ok && Array.isArray(drivers.data.drivers)).toBe(true);
    const badDrivers = await m3.scanDrivers({ root: badRoot });
    expect(badDrivers.ok).toBe(false);
    if (!badDrivers.ok) expect(badDrivers.error.code).toBe('ROOT_NOT_ALLOWED');

    const topics = await m3.scanTopics({ root });
    expect(topics.ok && topics.data.protocol).toBe(3);
    expect(topics.ok && topics.data.source).toBe('fixture');
    const badTopics = await m3.scanTopics({ root: badRoot });
    expect(badTopics.ok).toBe(false);
    if (!badTopics.ok) expect(badTopics.error.code).toBe('ROOT_NOT_ALLOWED');
    const badTopicFilter = await transport.request('POST', '/api/v3/topics/scan', { root, topics: [42] });
    expect(badTopicFilter.ok).toBe(false);
    if (!badTopicFilter.ok) expect(badTopicFilter.error.code).toBe('BAD_REQUEST');

    const opened = await createAgentClient(transport).openWorkspace({ root });
    if (!opened.ok) throw new Error(opened.error.message);
    const knownFile = opened.data.snapshot.parameterFiles[0]?.path;
    if (!knownFile) throw new Error('missing mock parameter file');
    const read = await m3.readFile({ path: knownFile, startLine: 1, maxLines: 10 });
    expect(read.ok && read.data.protocol).toBe(3);
    expect(read.ok && read.data.path).toBe(knownFile);
    expect(read.ok && read.data.lines[0]?.number).toBe(1);
    const missing = await m3.readFile({ path: `${root}/missing/file.yaml` });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('NOT_FOUND');
    const badWindow = await m3.readFile({ path: knownFile, startLine: 0, maxLines: 10 });
    expect(badWindow.ok).toBe(false);
    if (!badWindow.ok) expect(badWindow.error.code).toBe('BAD_REQUEST');
    const badPath = await transport.request('POST', '/api/v3/file/read', { path: 42 });
    expect(badPath.ok).toBe(false);
    if (!badPath.ok) expect(badPath.error.code).toBe('BAD_REQUEST');
  });

  it('returns protocol 4 execution logs with incremental seq and after filtering', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const start = await m2.startExecution({
      workspaceRoot: MOCK_ROOTS[0]!.path,
      templateId: 'build',
      dryRun: false,
      allowExecute: true,
    });
    if (!start.ok || start.data.dryRun) throw new Error('missing started process');
    const processId = start.data.processId;

    const initial = await m2.executionLogs({ processId, after: 0 });
    expect(initial.ok && initial.data.protocol).toBe(4);
    if (!initial.ok) throw new Error(initial.error.message);
    expect(initial.data.lines.map((line) => line.seq)).toEqual([1]);
    expect(initial.data.lines.every((line) => line.stream === 'stdout')).toBe(true);
    expect(initial.data.nextSeq).toBe(2);
    expect(initial.data.running).toBe(true);
    expect(initial.data.exitCode).toBeNull();

    const filtered = await m2.executionLogs({ processId, after: 1 });
    expect(filtered.ok && filtered.data.lines).toEqual([]);
    expect(filtered.ok && filtered.data.nextSeq).toBe(2);

    const badAfter = await m2.executionLogs({ processId, after: -1 });
    expect(badAfter.ok).toBe(false);
    if (!badAfter.ok) expect(badAfter.error.code).toBe('BAD_REQUEST');
    const missing = await m2.executionLogs({ processId: 'missing' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('NOT_FOUND');
  });

  it('previews all three visualizer states rviz/gazebo/none', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const expected: Record<'rviz' | 'gazebo' | 'none', string[]> = {
      rviz: ['rviz2'],
      gazebo: ['gazebo'],
      none: [],
    };
    for (const visualizer of ['rviz', 'gazebo', 'none'] as const) {
      const plan = await m2.planExecution({
        workspaceRoot: MOCK_ROOTS[0]!.path,
        templateId: 'visualizer',
        visualizer,
      });
      expect(plan.ok && plan.data.argv).toEqual(expected[visualizer]);
      if (visualizer === 'none') {
        expect(plan.ok && plan.data.warnings.join(' ')).toContain('none');
      }
    }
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
    expect(
      stopped.ok && stopped.data.processes.find((item) => item.processId === processId)?.running,
    ).toBe(false);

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

  it('generates burst logs via window.__rosuiM2LogBurst and reports ring-buffer truncation', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const bridge = globalThis as unknown as {
      __rosuiM2LogBurst?: unknown;
    };
    const start = await m2.startExecution({
      workspaceRoot: MOCK_ROOTS[0]!.path,
      templateId: 'build',
      dryRun: false,
      allowExecute: true,
    });
    if (!start.ok || start.data.dryRun) throw new Error('missing started process');
    const processId = start.data.processId;

    bridge.__rosuiM2LogBurst = 600;
    const small = await m2.executionLogs({ processId, after: 0 });
    if (!small.ok) throw new Error(small.error.message);
    expect(small.data.lines).toHaveLength(600);
    expect(small.data.lines.slice(0, 3).map((line) => line.seq)).toEqual([1, 2, 3]);
    expect(small.data.lines.slice(-3).map((line) => line.seq)).toEqual([598, 599, 600]);
    expect(small.data.lines.slice(1).every((line) => line.text.startsWith('mock: burst line '))).toBe(true);
    expect(small.data.nextSeq).toBe(601);
    expect(small.data.truncated).toBe(false);
    expect(small.data.running).toBe(true);

    const later = await m2.executionLogs({ processId, after: 599 });
    if (!later.ok) throw new Error(later.error.message);
    expect(later.data.lines).toHaveLength(1);
    expect(later.data.lines[0]?.seq).toBe(600);
    expect(later.data.nextSeq).toBe(601);
    expect(later.data.running).toBe(true);

    // 重启进程以模拟新一轮日志；mock 中进程身份单调递增。
    const secondStart = await m2.startExecution({
      workspaceRoot: MOCK_ROOTS[0]!.path,
      templateId: 'build',
      dryRun: false,
      allowExecute: true,
    });
    if (!secondStart.ok || secondStart.data.dryRun) throw new Error('missing second process');
    const secondProcessId = secondStart.data.processId;

    bridge.__rosuiM2LogBurst = 2100;
    const large = await m2.executionLogs({ processId: secondProcessId, after: 0 });
    if (!large.ok) throw new Error(large.error.message);
    // ring buffer 容量为 2000：after=0 位于窗口外，返回窗口内最后 2000 行（seq 101..2100）。
    expect(large.data.lines).toHaveLength(2000);
    expect(large.data.lines[0]?.seq).toBe(101);
    expect(large.data.lines.at(-1)?.seq).toBe(2100);
    expect(large.data.nextSeq).toBe(2101);
    expect(large.data.truncated).toBe(true);

    // 窗口内增量：after 仍指向最后一行 seq=2100，返回空且游标不回退；持久化 truncated。
    const afterLarge = await m2.executionLogs({ processId: secondProcessId, after: 2100 });
    if (!afterLarge.ok) throw new Error(afterLarge.error.message);
    expect(afterLarge.data.lines).toEqual([]);
    expect(afterLarge.data.nextSeq).toBe(2101);
    expect(afterLarge.data.truncated).toBe(true);

    // after 落在被淘汰的窗口外：返回窗口内 lines 且 nextSeq 仍指向下一条。
    const outside = await m2.executionLogs({ processId: secondProcessId, after: 50 });
    if (!outside.ok) throw new Error(outside.error.message);
    expect(outside.data.lines).toHaveLength(2000);
    expect(outside.data.lines[0]?.seq).toBe(101);
    expect(outside.data.nextSeq).toBe(2101);

    delete bridge.__rosuiM2LogBurst;
  });

  it('truncates over-long log lines to <=8192 UTF-8 bytes via __rosuiM2LongLine', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const bridge = globalThis as unknown as {
      __rosuiM2LogBurst?: unknown;
      __rosuiM2LongLine?: unknown;
    };
    const start = await m2.startExecution({
      workspaceRoot: MOCK_ROOTS[0]!.path,
      templateId: 'build',
      dryRun: false,
      allowExecute: true,
    });
    if (!start.ok || start.data.dryRun) throw new Error('missing started process');
    const processId = start.data.processId;

    bridge.__rosuiM2LogBurst = 3;
    bridge.__rosuiM2LongLine = `mock: ${'x'.repeat(9000)}`;
    const logs = await m2.executionLogs({ processId, after: 0 });
    if (!logs.ok) throw new Error(logs.error.message);
    const long = logs.data.lines.find((line) => line.seq === 2);
    expect(long).toBeDefined();
    expect(new TextEncoder().encode(long!.text).byteLength).toBeLessThanOrEqual(8192);
    expect(long!.text.endsWith('...[truncated]')).toBe(true);
    expect(long!.text).not.toContain('truncated by mock');
    expect(logs.data.truncated).toBe(true);

    const second = await m2.executionLogs({ processId, after: 2 });
    if (!second.ok) throw new Error(second.error.message);
    expect(new TextEncoder().encode(second.data.lines[0]!.text).byteLength).toBeLessThanOrEqual(8192);
    expect(second.data.truncated).toBe(true);

    delete bridge.__rosuiM2LongLine;
    delete bridge.__rosuiM2LogBurst;
  });

  it('applies a one-shot truncated flag from window.__rosuiM2NextTruncated on logs', async () => {
    const m2 = createM2Client(createMockAgentTransport());
    const start = await m2.startExecution({
      workspaceRoot: MOCK_ROOTS[0]!.path,
      templateId: 'build',
      dryRun: false,
      allowExecute: true,
    });
    if (!start.ok || start.data.dryRun) throw new Error('missing started process');
    const bridge = globalThis as unknown as { __rosuiM2NextTruncated?: boolean };

    bridge.__rosuiM2NextTruncated = true;
    const first = await m2.executionLogs({ processId: start.data.processId, after: 0 });
    expect(first.ok && first.data.truncated).toBe(true);
    expect(bridge.__rosuiM2NextTruncated).toBeUndefined();

    const second = await m2.executionLogs({ processId: start.data.processId, after: 0 });
    expect(second.ok && second.data.truncated).toBe(true);
  });
});
