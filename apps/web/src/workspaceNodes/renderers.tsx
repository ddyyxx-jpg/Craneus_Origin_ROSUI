import { useState, type ReactElement } from 'react';
import { Presets as ReactPresets, type ClassicScheme, type RenderEmit } from 'rete-react-plugin';
import { useWorkspaceData } from '../workspace/dataStore';
import type { ParamSourceRef } from '../services/agentClient';
import type { DriverInfo, QoS, TopicInfo } from '../services/m3Client';
import { WorkspaceDriverNode, WorkspaceParamNode, WorkspaceTopicNode } from './nodes';

const RefSocket = ReactPresets.classic.RefSocket as unknown as (props: {
  name: string;
  side: 'input' | 'output';
  socketKey: string;
  nodeId: string;
  emit: RenderEmit<ClassicScheme>;
  payload: unknown;
  'data-testid': string;
}) => ReactElement;

interface ParamGroupEntry {
  readonly name: string;
  readonly path: string;
  readonly children: ParamGroupEntry[];
  readonly sources: ParamSourceRef[];
}

function paramGroups(sources: readonly ParamSourceRef[]): ParamGroupEntry[] {
  const roots: ParamGroupEntry[] = [];
  for (const source of sources) {
    const parts = source.keyPath.split('.').filter(Boolean);
    let siblings = roots;
    let path = '';
    let leaf = source;
    for (const part of parts.slice(0, -1)) {
      path = path ? `${path}.${part}` : part;
      let entry = siblings.find((item) => item.name === part);
      if (!entry) {
        entry = { name: part, path, children: [], sources: [] };
        siblings.push(entry);
      }
      siblings = entry.children;
    }
    leaf = { ...source, name: parts.at(-1) ?? source.keyPath };
    const existing = siblings.find((item) => item.name === leaf.name);
    if (existing) existing.sources.push(leaf);
    else siblings.push({ name: leaf.name, path: source.keyPath, children: [], sources: [leaf] });
  }
  return roots;
}

/** 每次渲染优先取最新 snapshot；仅当快照来源为空才回退节点内 data.sources。 */
export function resolveParamSources(
  dataSources: readonly ParamSourceRef[],
  snapshotSources: readonly ParamSourceRef[] | undefined,
): ParamSourceRef[] {
  const raw = snapshotSources?.length ? snapshotSources : dataSources;
  // 旧 JSON 可能缺字段；过滤后再交给 paramGroups，避免 .split/.map 抛错。
  return raw.filter(
    (source) => source && typeof source.keyPath === 'string' && typeof source.valueType === 'string',
  );
}

function formatValue(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value ?? null);
}

function ParamTreeGroup({
  entry,
  depth,
}: {
  entry: ParamGroupEntry;
  depth: number;
}): ReactElement {
  const [expanded, setExpanded] = useState(true);
  return (
    <div className="param-tree-group" data-testid="param-tree-group" data-depth={depth} data-path={entry.path}>
      <button
        type="button"
        className="param-tree-toggle"
        data-testid="param-tree-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? '▾' : '▸'} {entry.name}
      </button>
      {expanded ? (
        <div className="param-tree-children">
          {entry.children.map((child) => (
            <ParamTreeGroup key={child.path} entry={child} depth={depth + 1} />
          ))}
          {entry.sources.map((source) => (
            <div
              className="param-tree-row"
              data-testid="param-tree-row"
              data-key-path={source.keyPath}
              key={source.keyPath}
            >
              <span data-testid="param-tree-name">{source.keyPath}</span>
              <span data-testid="param-tree-type">{source.valueType}</span>
              <span data-testid="param-tree-value">{formatValue(source.value)}</span>
              <span data-testid="param-default-value">
                {formatValue(source.defaultValue ?? source.value)}
              </span>
              {source.launchArg ? (
                <span data-testid="param-launch-arg" className="param-launch-arg">launch_arg</span>
              ) : null}
              <span data-testid="param-tree-source">
                {source.relativePath ?? source.filePath}:{source.line}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NodeShell({
  data,
  emit,
  kind,
  children,
}: {
  data: {
    id: string;
    label: string;
    inputs: Record<string, { socket: unknown; label?: string } | undefined>;
    outputs: Record<string, { socket: unknown; label?: string } | undefined>;
  };
  emit: RenderEmit<ClassicScheme>;
  kind: string;
  children: ReactElement;
}): ReactElement {
  const inputs = data.inputs ?? {};
  const outputs = data.outputs ?? {};
  return (
    <div className="node-shell" data-testid="node" data-node-id={data.id} data-node-kind={kind}>
      <div className="title" data-testid="title">{data.label}</div>
      <div className="output" data-testid="output-out">
        <span className="output-title" data-testid="output-title">out</span>
        <RefSocket
          name="output-socket"
          side="output"
          socketKey="out"
          nodeId={data.id}
          emit={emit}
          payload={outputs.out?.socket}
          data-testid="output-socket"
        />
      </div>
      <div className="input" data-testid={`input-${kind.toLowerCase()}`}>
        <RefSocket
          name="input-socket"
          side="input"
          socketKey={Object.keys(inputs)[0] ?? ''}
          nodeId={data.id}
          emit={emit}
          payload={Object.values(inputs)[0]?.socket}
          data-testid="input-socket"
        />
        <span className="input-title" data-testid="input-title">{kind}</span>
      </div>
      {children}
    </div>
  );
}

export function WorkspaceParamNodeComponent({
  data,
  emit,
}: {
  data: WorkspaceParamNode;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  const snapshot = useWorkspaceData().snapshot;
  const sources = resolveParamSources(data.sources, snapshot?.paramSources);
  return (
    <NodeShell data={data} emit={emit} kind="WorkspaceParam">
      <div className="param-tree" data-testid="param-tree" data-count={sources.length}>
        {paramGroups(sources).map((entry) => (
          <ParamTreeGroup key={entry.path} entry={entry} depth={0} />
        ))}
      </div>
    </NodeShell>
  );
}

function QosBadge({ qos }: { qos: QoS }): ReactElement {
  return (
    <span data-testid="topic-qos" className="topic-qos">
      {qos.reliability}/{qos.durability}/{qos.history}/{qos.depth}
    </span>
  );
}

export function driverCardMarkup(driver: DriverInfo, onStart: (driver: DriverInfo) => void): ReactElement {
  return (
    <div className={`driver-card${driver.enabled ? '' : ' driver-card-disabled'}`} data-testid="driver-card" data-enabled={driver.enabled ? 'true' : 'false'}>
      <div data-testid="driver-name">{driver.name}</div>
      <div data-testid="driver-package">{driver.packageName}</div>
      <div data-testid="driver-executable">{driver.executable}</div>
      <div data-testid="driver-launch">{driver.launchFile}</div>
      <div data-testid="driver-enabled">{driver.enabled ? 'enabled' : 'disabled'}</div>
      {driver.enabled ? (
        <button type="button" data-testid="driver-start" onClick={() => onStart(driver)}>启动（dry-run）</button>
      ) : (
        <>
          <span data-testid="driver-disabled">{driver.reason ?? '在 launch 中启用'}</span>
          <button
            type="button"
            className="driver-enable-link"
            data-testid="driver-enable-link"
            title="仅提示：请在 launch 文件中取消注释该 node；此处不修改文件"
            onClick={() => undefined}
          >
            在 launch 中启用
          </button>
        </>
      )}
    </div>
  );
}

export function topicCardMarkup(topic: TopicInfo): ReactElement {
  return (
    <div className="topic-card" data-testid="topic-node" data-name={topic.name}>
      <div data-testid="topic-name">{topic.name}</div>
      <div data-testid="topic-type">{topic.messageType}</div>
      <div data-testid="topic-publishers">
        {topic.publishers.map((item) => `${item.node} @ ${item.namespace} (${item.gid})`).join(', ')}
      </div>
      <div data-testid="topic-subscribers">
        {topic.subscribers.map((item) => `${item.node} @ ${item.namespace} (${item.gid})`).join(', ')}
      </div>
      <QosBadge qos={topic.qos} />
      {!topic.compatible ? (
        <div className="topic-warning" data-testid="topic-warning" role="alert">
          {topic.warnings.join('；')}
        </div>
      ) : null}
    </div>
  );
}

export function WorkspaceDriverNodeComponent({
  data,
  emit,
}: {
  data: WorkspaceDriverNode;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  const stored = useWorkspaceData().drivers.find((driver) => driver.id === data.driver?.id);
  const driver = stored ?? (data.driver?.name && data.driver?.packageName ? data.driver : undefined);
  if (!driver) return <NodeShell data={data} emit={emit} kind="WorkspaceDriver"><div className="driver-card-empty" data-testid="driver-card-empty">暂无驱动详情</div></NodeShell>;
  return (
    <NodeShell data={data} emit={emit} kind="WorkspaceDriver">
      {driverCardMarkup(driver, (selected) => data.onStartDriver(selected))}
    </NodeShell>
  );
}

export function WorkspaceTopicNodeComponent({
  data,
  emit,
}: {
  data: WorkspaceTopicNode;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  const stored = useWorkspaceData().topics.find((topic) => topic.name === data.topic?.name);
  const topic = stored ?? (data.topic?.name && Array.isArray(data.topic.publishers) && Array.isArray(data.topic.subscribers) && data.topic.qos ? data.topic : undefined);
  return (
    <NodeShell data={data} emit={emit} kind="WorkspaceTopic">
      {topic ? topicCardMarkup(topic) : <div className="topic-card-empty" data-testid="topic-card-empty">暂无话题详情</div>}
    </NodeShell>
  );
}
