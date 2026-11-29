import { describe, expect, it } from 'vitest';
import { createAgentClient } from '../services/agentClient';
import { createMockAgentTransport, MOCK_ROOTS } from './mockTransport';
import { initialWorkspaceState, workspaceReducer } from './store';

describe('workspace mock transport + reducer', () => {
  it('keeps three roots and the first active root is nav2027_ws', () => {
    expect(MOCK_ROOTS).toHaveLength(3);
    const state = initialWorkspaceState(MOCK_ROOTS);
    expect(state.activeId).toBe('nav2027_ws');
    expect(state.roots.map((root) => root.id)).toEqual([
      'nav2027_ws',
      'adaptive_lio_ws',
      'craneus_pcd2pgm_advanced',
    ]);
  });

  it('returns full envelopes with snapshot, recent and default dryRun VSCode request', async () => {
    const transport = createMockAgentTransport();
    const client = createAgentClient(transport);
    const health = await client.health();
    expect(health.ok && health.data.protocol).toBe(1);

    const opened = await client.openWorkspace({ root: MOCK_ROOTS[0].path });
    expect(opened.ok && opened.data.snapshot.paramSources).toHaveLength(2);
    expect(opened.ok && opened.data.recent).toHaveLength(1);
    if (!opened.ok) throw new Error(opened.error.message);
    const state = workspaceReducer(
      initialWorkspaceState(MOCK_ROOTS),
      { type: 'snapshot', snapshot: opened.data.snapshot, recent: opened.data.recent, notice: 'ok' },
    );
    expect(state.diagnostics).toHaveLength(1);
    // 默认 mock 的 diagnostic 只能是 info：Problems 只收 error/warning，
    // 保证 Phase1 workspace-shell 的「暂无诊断」契约不被默认 fixture 污染。
    expect(state.diagnostics.every((item) => item.severity === 'info')).toBe(true);

    const source = opened.data.snapshot.paramSources[0];
    if (!source) throw new Error('missing mock source');
    const vscode = await client.openInVscode({ path: source.filePath, line: source.line, column: source.column });
    expect(vscode.ok && vscode.data.dryRun).toBe(true);
    expect(vscode.ok && vscode.data.opened).toBe(false);
    expect(vscode.ok && vscode.data.command[0]).toBe('code');

    const denied = await client.openWorkspace({ root: '/tmp/not-allowed' });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('ROOT_NOT_ALLOWED');
  });
});
