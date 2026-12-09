import { useState, type ReactElement } from 'react';
import type { ParamSourceRef } from '../services/agentClient';
import type { DriverInfo, TopicInfo } from '../services/m3Client';
import { getWorkspaceData } from '../workspace/dataStore';
import { qosText, endpointText } from '../topic/model';

export type InspectorSelection =
  | { kind: 'driver'; driver: DriverInfo }
  | { kind: 'param'; source: ParamSourceRef }
  | { kind: 'topic'; topic: TopicInfo }
  | null;

export interface InspectorPaneProps {
  selected: InspectorSelection;
}

type DriverTab = 'command' | 'cwd' | 'env' | 'log';

const DRIVER_TABS: readonly { id: DriverTab; label: string; testId: string }[] = [
  { id: 'command', label: 'command', testId: 'inspector-driver-command' },
  { id: 'cwd', label: 'cwd', testId: 'inspector-driver-cwd' },
  { id: 'env', label: 'env', testId: 'inspector-driver-env' },
  { id: 'log', label: '日志', testId: 'inspector-driver-log' },
];

/** 驱动启动命令与 M2 execution/plan 的 node 模板保持一致；不启动进程。 */
export function driverCommand(driver: DriverInfo): string {
  return `ros2 run ${driver.packageName} ${driver.executable}`;
}

/** 展示 env 行的固定顺序；root 来自 snapshot 绝对路径，不伪造真实进程环境。 */
export function driverEnvLines(root: string): string[] {
  return [
    'ROS_DOMAIN_ID=0',
    `ROS_PACKAGE_PATH=${root}/src`,
    `AMENT_PREFIX_PATH=${root}/install`,
  ];
}

/** cwd 取工作区 snapshot.root 绝对路径；无 snapshot 时为空串，不再用相对 sourcePath 首段。 */
export function driverCwd(): string {
  return getWorkspaceData().snapshot?.root ?? '';
}

function DriverDetail({ driver }: { driver: DriverInfo }): ReactElement {
  const [tab, setTab] = useState<DriverTab>('command');
  const cwd = driverCwd();
  return (
    <div className="inspector-driver">
      <div className="inspector-driver-title">
        {driver.name} <small>{driver.enabled ? 'enabled' : `disabled: ${driver.reason ?? ''}`}</small>
      </div>
      <div className="inspector-driver-tabs" role="tablist">
        {DRIVER_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            data-testid={item.testId}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="inspector-driver-body" role="tabpanel">
        {tab === 'command' ? (
          <pre data-testid="inspector-driver-command-output">{driverCommand(driver)}</pre>
        ) : null}
        {tab === 'cwd' ? (
          <pre data-testid="inspector-driver-cwd-output">{cwd}</pre>
        ) : null}
        {tab === 'env' ? (
          <pre data-testid="inspector-driver-env-output">
            {driverEnvLines(cwd).map((line) => `${line}\n`)}
          </pre>
        ) : null}
        {tab === 'log' ? (
          <div className="inspector-driver-log-empty" data-testid="inspector-driver-log-empty">
            暂无日志（M3 只读视图不启动进程）
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ParamDetail({ source }: { source: ParamSourceRef }): ReactElement {
  return (
    <div className="inspector-param" data-testid="inspector-param-detail">
      <div className="inspector-title">{source.keyPath}</div>
      <dl>
        <dt>类型</dt>
        <dd data-testid="inspector-param-type">{source.valueType}</dd>
        <dt>值</dt>
        <dd data-testid="inspector-param-value">{JSON.stringify(source.value)}</dd>
        <dt>来源</dt>
        <dd data-testid="inspector-param-source">
          {source.relativePath ?? source.filePath}:{source.line}:{source.column}
        </dd>
      </dl>
    </div>
  );
}

function TopicDetail({ topic }: { topic: TopicInfo }): ReactElement {
  return (
    <div className="inspector-topic" data-testid="inspector-topic-detail">
      <div className="inspector-title">{topic.name}</div>
      <div className="inspector-topic-type">{topic.messageType}</div>
      <div data-testid="inspector-topic-qos">{qosText(topic.qos)}</div>
      <div>publishers: {topic.publishers.map(endpointText).join('；')}</div>
      <div>subscribers: {topic.subscribers.map(endpointText).join('；')}</div>
      {!topic.compatible ? (
        <div className="topic-warning" data-testid="topic-warning" role="alert">
          {topic.warnings.join('；')}
        </div>
      ) : null}
    </div>
  );
}

/** 统一 Inspector：driver 显示 command/cwd/env/log 四个 tab，param/topic 展示对应详情。 */
export function InspectorPane({ selected }: InspectorPaneProps): ReactElement {
  return (
    <aside className="inspector-pane" data-testid="inspector-pane">
      <div className="inspector-pane-title">Inspector · 只读详情</div>
      {selected === null ? (
        <div className="inspector-empty" data-testid="inspector-empty">
          点击节点查看详情
        </div>
      ) : selected.kind === 'driver' ? (
        <DriverDetail driver={selected.driver} />
      ) : selected.kind === 'param' ? (
        <ParamDetail source={selected.source} />
      ) : (
        <TopicDetail topic={selected.topic} />
      )}
    </aside>
  );
}

export default InspectorPane;
