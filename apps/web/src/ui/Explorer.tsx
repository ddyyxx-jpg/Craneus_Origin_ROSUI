import type { LaunchInfo, ParamFileInfo, ParamSourceRef, RecentWorkspace } from '../services/agentClient';
import type { WorkspaceRootView, WorkspaceState } from '../workspace/store';

export interface WorkspaceRoot extends WorkspaceRootView {}

/**
 * Static roots are kept here only to preserve the Phase 1 shell contract.
 * WS-B injects the current workspace state; scanning is owned by the agent client.
 */
export const WORKSPACE_ROOTS: readonly WorkspaceRoot[] = [
  {
    id: 'nav2027_ws',
    path: '/home/ddyyxx/ROSWORK/nav2027_ws',
    label: 'nav2027_ws',
  },
  {
    id: 'adaptive_lio_ws',
    path: '/home/ddyyxx/ROSWORK/adaptive_lio_ws',
    label: 'adaptive_lio_ws',
  },
  {
    id: 'craneus_pcd2pgm_advanced',
    path: '/home/ddyyxx/ROSWORK/craneus_pcd2pgm_advanced',
    label: 'craneus_pcd2pgm_advanced',
  },
];

function isOpenable(value: string): boolean {
  return /^\/[\w./-]+$/.test(value);
}

function shortLabel(workspace: RecentWorkspace, roots: readonly WorkspaceRoot[]): string {
  const byRoot = roots.find((root) => root.path === workspace.root);
  if (byRoot) return byRoot.label;
  const byId = roots.find((root) => root.id === workspace.workspaceId);
  if (byId) return byId.label;
  return workspace.label || workspace.workspaceId;
}

function resolveRecentId(
  workspace: RecentWorkspace,
  roots: readonly WorkspaceRoot[],
): string | undefined {
  const byRoot = roots.find((root) => root.path === workspace.root);
  if (byRoot) return byRoot.id;
  const byId = roots.find((root) => root.id === workspace.workspaceId);
  return byId?.id;
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return `[${value.map((item) => formatValue(item)).join(', ')}]`;
  return JSON.stringify(value) ?? String(value);
}

export function Explorer({
  state,
  roots = state.roots,
  activeId = state.activeId,
  onSelect,
  onOpenSource,
}: {
  state: WorkspaceState;
  roots?: readonly WorkspaceRoot[];
  activeId?: string;
  onSelect?: (id: string) => void;
  onOpenSource?: (source: ParamSourceRef) => void;
}) {
  const snapshot = state.snapshot;
  const packages = snapshot?.packages ?? [];
  const launchFiles: readonly LaunchInfo[] = snapshot?.launchFiles ?? [];
  const parameterFiles: readonly ParamFileInfo[] = snapshot?.parameterFiles ?? [];
  const sources: readonly ParamSourceRef[] = snapshot?.paramSources ?? [];
  const groups = [...new Set(sources.map((source) => source.group ?? 'UNGROUPED'))];

  return (
    <section className="explorer-dock" data-testid="workspace-explorer" data-state={state.status}>
      <div className="dock-title">Explorer</div>
      <div className="explorer-section-title">工作区（Phase 2 接入，当前为静态占位）</div>
      <div className="workspace-list">
        {roots.map((root) => (
          <button
            key={root.id}
            type="button"
            className="workspace-root"
            data-testid="workspace-root"
            data-workspace-id={root.id}
            aria-current={root.id === activeId ? 'page' : undefined}
            onClick={() => onSelect?.(root.id)}
          >
            <span className="workspace-root-label">{root.label}</span>
          </button>
        ))}
      </div>
      {state.recent.length > 0 && (
        <div className="workspace-group" data-testid="workspace-recent">
          <div className="workspace-group-title">最近工作区</div>
          {state.recent.map((workspace) => {
            const targetId = resolveRecentId(workspace, roots);
            const label = shortLabel(workspace, roots);
            const content = (
              <>
                <span className="workspace-row-name">{label}</span>{' '}
                <span className="workspace-row-meta">最近打开</span>
              </>
            );
            return targetId ? (
              <button
                key={`${workspace.workspaceId}:${workspace.root}`}
                type="button"
                className="workspace-row workspace-recent-button"
                data-testid="workspace-recent-item"
                data-workspace-id={targetId}
                onClick={() => onSelect?.(targetId)}
              >
                {content}
              </button>
            ) : (
              <div key={`${workspace.workspaceId}:${workspace.root}`} className="workspace-row" data-testid="workspace-recent-item">
                {content}
              </div>
            );
          })}
        </div>
      )}
      <div className="explorer-section-title" data-testid="workspace-scan-status" data-state={state.status}>
        {state.status === 'loading' ? '扫描中…' : state.status === 'error' ? '扫描失败' : state.status === 'ready' ? '已扫描' : 'Packages'}
      </div>
      <div className="workspace-scan-detail" data-testid="workspace-scan-detail">
        {state.notice}
      </div>
      {packages.length > 0 ? (
        <div data-testid="workspace-packages">
          {packages.map((pkg) => (
            <div key={`${pkg.name}:${pkg.relativePath}`} className="workspace-group" data-testid="workspace-package">
              <div className="workspace-group-title">{pkg.name}</div>
              <div className="workspace-row-meta">{pkg.relativePath}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="workspace-empty" data-testid="explorer-packages-placeholder">
          packages（占位）
        </div>
      )}
      {snapshot && (
        <>
          <div className="explorer-section-title">Sources（Phase 2 只读）</div>
          {groups.map((group) => (
            <div key={group} className="workspace-group" data-testid="workspace-param-group">
              <div className="workspace-group-title">{group === 'UNGROUPED' ? '未分组' : group}</div>
              {sources
                .filter((source) => (source.group ?? 'UNGROUPED') === group)
                .map((source) => (
                  <div key={source.sourceId} className="workspace-row" data-testid="param-source-row" data-source-id={source.sourceId}>
                    <span className="workspace-row-name">{source.keyPath}</span>{' '}
                    <span className="workspace-row-meta">
                      {source.relativePath}:{source.line}:{source.column} = {formatValue(source.value)}
                    </span>
                    {source.editableInVscode && isOpenable(source.filePath) && (
                      <button type="button" data-testid="param-source-open" onClick={() => onOpenSource?.(source)}>
                        打开
                      </button>
                    )}
                  </div>
                ))}
            </div>
          ))}
          <div className="workspace-empty" data-testid="workspace-file-counts">
            launch {launchFiles.length} / params {parameterFiles.length}
          </div>
        </>
      )}
      <p className="explorer-notice" data-testid="workspace-scan-notice">
        扫描接口将在 Phase 2 接入。
      </p>
    </section>
  );
}
