import { createAgentClient, type AgentClient, type AgentTransport, type ApiEnvelope, type Diagnostic, type ParamSourceRef, type WorkspaceSnapshot } from '../services/agentClient';
import { createMockAgentTransport } from './mockTransport';
import './styles.css';

export interface WorkspaceRootView {
  id: string;
  path: string;
  label: string;
}

export interface WorkspaceState {
  roots: readonly WorkspaceRootView[];
  activeId: string;
  snapshot: WorkspaceSnapshot | null;
  recent: readonly { workspaceId: string; root: string; label: string; lastOpenedAt: string }[];
  diagnostics: readonly Diagnostic[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  notice: string;
}

export type WorkspaceAction =
  | { type: 'select'; id: string }
  | { type: 'load-start'; notice: string }
  | { type: 'snapshot'; snapshot: WorkspaceSnapshot; recent: readonly WorkspaceState['recent'][number][]; notice: string }
  | { type: 'recent'; recent: readonly WorkspaceState['recent'][number][] }
  | { type: 'error'; notice: string };

export function initialWorkspaceState(
  roots: readonly WorkspaceRootView[],
  activeId = roots[0]?.id ?? 'nav2027_ws',
): WorkspaceState {
  return {
    roots,
    activeId,
    snapshot: null,
    recent: [],
    diagnostics: [],
    status: 'idle',
    notice: '扫描接口将在 Phase 2 接入。',
  };
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'select':
      return { ...state, activeId: action.id, snapshot: null, diagnostics: [], status: 'idle' };
    case 'load-start':
      return { ...state, notice: action.notice, status: 'loading' };
    case 'snapshot':
      return {
        ...state,
        snapshot: action.snapshot,
        recent: action.recent,
        diagnostics: action.snapshot.diagnostics,
        status: 'ready',
        notice: action.notice,
      };
    case 'recent':
      return { ...state, recent: action.recent };
    case 'error':
      return { ...state, notice: action.notice, status: 'error' };
  }
}

function failureMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'error' in error) {
    const inner = (error as { error?: unknown }).error;
    if (inner && typeof inner === 'object' && 'message' in inner) {
      return String((inner as { message: unknown }).message);
    }
  }
  return error instanceof Error ? error.message : String(error);
}

async function unwrap<T>(envelope: ApiEnvelope<T>): Promise<T> {
  if (!envelope.ok) throw new Error(envelope.error.message);
  return envelope.data;
}

export interface WorkspaceController {
  readonly client: AgentClient;
  selectRoot(id: string): void;
  loadActiveRoot(): Promise<void>;
  openSource(source: ParamSourceRef): Promise<void>;
}

export function createWorkspaceController(
  state: WorkspaceState,
  dispatch: (action: WorkspaceAction) => void,
  client: AgentClient = createAgentClient(createMockAgentTransport()),
): WorkspaceController {
  return {
    client,
    selectRoot(id) {
      dispatch({ type: 'select', id });
    },
    async loadActiveRoot() {
      const root = state.roots.find((item) => item.id === state.activeId);
      if (!root) return;
      dispatch({ type: 'load-start', notice: `正在扫描工作区：${root.label}` });
      try {
        const opened = await unwrap(await client.openWorkspace({ root: root.path }));
        dispatch({
          type: 'snapshot',
          snapshot: opened.snapshot,
          recent: opened.recent,
          notice: `已扫描 ${opened.snapshot.packages.length} 个包 / ${opened.snapshot.paramSources.length} 个参数源（Phase 2 mock）`,
        });
      } catch (error) {
        dispatch({ type: 'error', notice: `扫描失败：${failureMessage(error)}` });
      }
    },
    async openSource(source) {
      if (!source.editableInVscode) return;
      try {
        await unwrap(
          await client.openInVscode({
            path: source.filePath,
            line: source.line,
            column: source.column,
          }),
        );
      } catch (error) {
        dispatch({ type: 'error', notice: `打开参数源失败：${failureMessage(error)}` });
      }
    },
  };
}

export function createWorkspaceAgentClient(transport: AgentTransport): AgentClient {
  return createAgentClient(transport);
}
