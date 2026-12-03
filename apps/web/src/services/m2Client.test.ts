import { describe, expect, it } from 'vitest';
import type { AgentEnvelopeCall, AgentTransport, ApiEnvelope } from './agentClient';
import { createM2Client } from './m2Client';

class RecordingTransport implements AgentTransport {
  readonly calls: AgentEnvelopeCall[] = [];
  readonly replies: ApiEnvelope<unknown>[] = [];

  request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<ApiEnvelope<T>> {
    this.calls.push({ method, path, body });
    const reply = this.replies.shift() ?? ({ ok: true, data: undefined } as ApiEnvelope<T>);
    return Promise.resolve(reply as ApiEnvelope<T>);
  }
}

function ok<T>(data: T): ApiEnvelope<T> {
  return { ok: true, data };
}

describe('createM2Client', () => {
  it('maps all six operations to frozen protocol 2 routes and preserves envelopes', async () => {
    const transport = new RecordingTransport();
    const client = createM2Client(transport);
    const preview = ok({ protocol: 2 as const, wouldWrite: true as const });
    const write = ok({ protocol: 2 as const, wouldWrite: false });
    const plan = ok({ protocol: 2 as const, dryRun: true as const });
    const start = ok({ protocol: 2 as const, dryRun: false as const });
    const stop = ok({ protocol: 2 as const, stopped: true });
    const processes = ok({ protocol: 2 as const, processes: [] });

    transport.replies.push(preview, write, plan, start, stop, processes);

    const previewRequest = {
      sourceId: 'src-1',
      filePath: '/tmp/ws/config/params.yaml',
      keyPath: 'gain',
      expectedValue: 1.25,
      newValue: 2.5,
    };
    const writeRequest = { ...previewRequest, dryRun: false, allowWrite: true };
    const planRequest = { workspaceRoot: '/tmp/ws', templateId: 'ros2-launch' };
    const startRequest = { ...planRequest, dryRun: false, allowExecute: true };

    await expect(client.previewParamWrite(previewRequest)).resolves.toBe(preview);
    await expect(client.writeParam(writeRequest)).resolves.toBe(write);
    await expect(client.planExecution(planRequest)).resolves.toBe(plan);
    await expect(client.startExecution(startRequest)).resolves.toBe(start);
    await expect(client.stopExecution({ processId: 'p-1' })).resolves.toBe(stop);
    await expect(client.listProcesses()).resolves.toBe(processes);

    expect(transport.calls).toEqual([
      { method: 'POST', path: '/api/param/write/preview', body: previewRequest },
      { method: 'POST', path: '/api/param/write', body: writeRequest },
      { method: 'POST', path: '/api/execution/plan', body: planRequest },
      { method: 'POST', path: '/api/execution/start', body: startRequest },
      { method: 'POST', path: '/api/execution/stop', body: { processId: 'p-1' } },
      { method: 'GET', path: '/api/execution/processes', body: undefined },
    ]);
  });

  it('passes error envelopes through unchanged', async () => {
    const transport = new RecordingTransport();
    const client = createM2Client(transport);
    const denial = {
      ok: false as const,
      error: { code: 'WRITE_DISABLED' as const, message: 'write disabled' },
    };
    transport.replies.push(denial, denial);

    await expect(client.writeParam({
      sourceId: 'src-1',
      filePath: '/tmp/ws/config/params.yaml',
      keyPath: 'gain',
      expectedValue: 1,
      newValue: 2,
      dryRun: false,
    })).resolves.toBe(denial);
    await expect(client.startExecution({
      workspaceRoot: '/tmp/ws',
      templateId: 'ros2-launch',
      dryRun: false,
    })).resolves.toBe(denial);
  });
});
