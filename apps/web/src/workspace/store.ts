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
  | { type: 'error'; notice: string }
  | { type: 'load-error'; notice: string };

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
    case 'load-error':
      return {
        ...state,
        snapshot: null,
        diagnostics: [],
        notice: action.notice,
        status: 'error',
      };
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
  rescan(): Promise<void>;
  openSource(source: ParamSourceRef): Promise<void>;
  loadRecent(): Promise<void>;
  dispose(): void;
}

export function createWorkspaceController(
  state: WorkspaceState,
  dispatch: (action: WorkspaceAction) => void,
  client: AgentClient = createAgentClient(createMockAgentTransport()),
  getState: () => WorkspaceState = () => state,
): WorkspaceController {
  const pending = new Map<number, AbortController>();
  let generation = 0;
  let activeRecentController: AbortController | null = null;
  let recentGeneration = 0;

  function finish(requestId: number): void {
    if (pending.get(requestId) !== undefined) pending.delete(requestId);
  }

  function isStale(requestId: number, currentGeneration: number): boolean {
    return currentGeneration !== generation || !pending.has(requestId);
  }

  return {
    client,
    selectRoot(id) {
      generation += 1;
      for (const controller of pending.values()) controller.abort();
      pending.clear();
      dispatch({ type: 'select', id });
    },
    async loadActiveRoot() {
      const current = getState();
      const root = current.roots.find((item) => item.id === current.activeId);
      if (!root) return;
      const requestId = ++generation;
      const controller = new AbortController();
      pending.set(requestId, controller);
      dispatch({ type: 'load-start', notice: `正在扫描工作区：${root.label}` });
      try {
        const opened = await unwrap(
          await client.openWorkspace({ root: root.path, signal: controller.signal }),
        );
        if (isStale(requestId, generation)) return;
        dispatch({
          type: 'snapshot',
          snapshot: opened.snapshot,
          recent: opened.recent,
          notice: `已扫描 ${opened.snapshot.packages.length} 个包 / ${opened.snapshot.paramSources.length} 个参数源（Phase 2 mock）`,
        });
      } catch (error) {
        if (isStale(requestId, generation)) return;
        dispatch({ type: 'load-error', notice: `扫描失败：${failureMessage(error)}` });
      } finally {
        finish(requestId);
      }
    },
    async rescan() {
      const current = getState();
      const root = current.roots.find((item) => item.id === current.activeId);
      if (!root) return;
      const requestId = ++generation;
      const controller = new AbortController();
      pending.set(requestId, controller);
      dispatch({ type: 'load-start', notice: `正在重新扫描工作区：${root.label}` });
      try {
        const scanned = await unwrap(
          await client.scanWorkspace({
            root: root.path,
            workspaceId: current.activeId,
            signal: controller.signal,
          }),
        );
        if (isStale(requestId, generation)) return;
        dispatch({
          type: 'snapshot',
          snapshot: scanned.snapshot,
          recent: current.recent,
          notice: `已重新扫描 ${scanned.snapshot.packages.length} 个包 / ${scanned.snapshot.paramSources.length} 个参数源`,
        });
      } catch (error) {
        if (isStale(requestId, generation)) return;
        dispatch({ type: 'load-error', notice: `重新扫描失败：${failureMessage(error)}` });
      } finally {
        finish(requestId);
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
    async loadRecent() {
      // 每次请求持有自己的 controller 和 generation：新请求取代旧请求，
      // 旧响应即使晚到也不会 dispatch；dispose 同样使所有在途请求失效。
      const currentRecentGeneration = ++recentGeneration;
      const recentController = new AbortController();
      activeRecentController = recentController;
      try {
        const recent = await unwrap(await client.recentWorkspaces({ signal: recentController.signal }));
        if (
          currentRecentGeneration === recentGeneration &&
          activeRecentController === recentController &&
          !recentController.signal.aborted
        ) {
          dispatch({ type: 'recent', recent: recent.workspaces });
        }
      } catch {
        // Recent workspaces are supplementary; a failure must not alter scan status/snapshot.
      } finally {
        if (activeRecentController === recentController) activeRecentController = null;
      }
    },
    dispose() {
      generation += 1;
      recentGeneration += 1;
      for (const controller of pending.values()) controller.abort();
      pending.clear();
      activeRecentController?.abort();
      activeRecentController = null;
    },
  };
}

export function createWorkspaceAgentClient(transport: AgentTransport): AgentClient {
  return createAgentClient(transport);
}
