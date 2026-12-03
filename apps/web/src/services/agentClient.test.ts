import { describe, expect, it } from 'vitest';
import {
  createAgentClient,
  type AgentEnvelopeCall,
  type AgentTransport,
  type ApiEnvelope,
} from './agentClient';

class RecordingTransport implements AgentTransport {
  readonly calls: AgentEnvelopeCall[] = [];
  readonly replies: ApiEnvelope<unknown>[] = [];

  request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<ApiEnvelope<T>> {
    this.calls.push({ method, path, body });
    const reply = this.replies.shift() ?? ({ ok: true, data: undefined } as ApiEnvelope<T>);
    return Promise.resolve(reply as ApiEnvelope<T>);
  }
}

describe('createAgentClient', () => {
  it('maps every operation to the frozen contract route and returns its envelope unchanged', async () => {
    const transport = new RecordingTransport();
    const client = createAgentClient(transport);
    const health = { ok: true, data: { protocol: 1, mode: 'm1', version: '1.0.0', allowedRoots: ['/tmp/ws'], dryRunOnly: true } } as const;
    transport.replies.push(health);
    transport.replies.push({ ok: false, error: { code: 'ROOT_NOT_ALLOWED', message: 'not allowed' } });
    transport.replies.push({ ok: true, data: { workspaceId: 'w', root: '/tmp/ws', snapshot: {}, durationMs: 3, indexedFiles: 1 } });
    transport.replies.push({ ok: true, data: { workspaces: [], configPath: '/tmp/workspaces.json' } });
    transport.replies.push({ ok: false, error: { code: 'VSCODE_NOT_FOUND', message: 'no code' } });

    await expect(client.health()).resolves.toBe(health);
    await expect(client.openWorkspace({ root: '/tmp/ws' })).resolves.toEqual({
      ok: false,
      error: { code: 'ROOT_NOT_ALLOWED', message: 'not allowed' },
    });
    await expect(client.scanWorkspace({ workspaceId: 'w' })).resolves.toMatchObject({ ok: true });
    await expect(client.recentWorkspaces()).resolves.toMatchObject({ ok: true });
    await expect(
      client.openInVscode({ path: '/tmp/ws/a.yaml', line: 2, column: 3, dryRun: false }),
    ).resolves.toEqual({ ok: false, error: { code: 'VSCODE_NOT_FOUND', message: 'no code' } });
    transport.replies.push({ ok: true, data: undefined });
    await client.openInVscode({ path: '/tmp/ws/a.yaml', line: 2, column: 3 });

    expect(transport.calls).toEqual([
      { method: 'GET', path: '/api/health', body: undefined },
      { method: 'POST', path: '/api/workspace/open', body: { root: '/tmp/ws' } },
      { method: 'POST', path: '/api/workspace/scan', body: { workspaceId: 'w' } },
      { method: 'GET', path: '/api/workspace/recent', body: undefined },
      {
        method: 'POST',
        path: '/api/vscode/open',
        body: { path: '/tmp/ws/a.yaml', line: 2, column: 3, dryRun: false },
      },
      {
        method: 'POST',
        path: '/api/vscode/open',
        body: { path: '/tmp/ws/a.yaml', line: 2, column: 3 },
      },
    ]);
  });

  it('does not call the transport at module load and does not inject a token itself', () => {
    const calls: AgentEnvelopeCall[] = [];
    const transport: AgentTransport = {
      request: <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<ApiEnvelope<T>> => {
        calls.push({ method, path, body });
        return Promise.resolve({ ok: true, data: undefined as unknown as T });
      },
    };
    createAgentClient(transport);
    expect(calls).toEqual([]);
    expect(Object.keys(transport)).toEqual(['request']);
  });
});
