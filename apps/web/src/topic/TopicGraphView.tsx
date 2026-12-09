import { useState, type ReactElement } from 'react';
import type { QoS, TopicEndpoint, TopicInfo } from '../services/m3Client';
import { edgeKey, endpointText, qosText, topicWarningText } from './model';

export interface TopicGraphViewProps {
  topics: readonly TopicInfo[];
}

function Endpoints({
  label,
  endpoints,
}: {
  label: string;
  endpoints: readonly TopicEndpoint[];
}): ReactElement {
  return (
    <div className="topic-endpoints">
      <span className="topic-endpoint-label">{label}</span>
      {endpoints.length === 0 ? (
        <span className="topic-endpoint-empty">—</span>
      ) : (
        endpoints.map((endpoint, index) => (
          <span className="topic-endpoint" key={`${endpoint.gid}-${index}`}>
            {endpointText(endpoint)}
          </span>
        ))
      )}
    </div>
  );
}

function QosBadge({ qos }: { qos: QoS }): ReactElement {
  return (
    <span className="topic-qos" data-testid="topic-qos">
      {qosText(qos)}
    </span>
  );
}

/** 中心话题列表 + 选中话题的 pub/sub 端点、QoS 徽标与不兼容警告；纯展示，不改写数据。 */
export function TopicGraphView({ topics }: TopicGraphViewProps): ReactElement {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const selected = topics.find((topic) => topic.name === selectedName) ?? topics[0] ?? null;

  return (
    <section className="topic-graph" data-testid="topic-graph">
      <header className="topic-graph-header">
        <strong>话题流向</strong>
        <span data-testid="topic-graph-count">{topics.length} 个话题</span>
      </header>
      <div className="topic-graph-body">
        <ul className="topic-list" aria-label="话题列表">
          {topics.map((topic) => (
            <li key={topic.name}>
              <button
                type="button"
                className={`topic-graph-topic${!topic.compatible ? ' incompatible' : ''}`}
                data-testid="topic-graph-topic"
                data-name={topic.name}
                data-compatible={topic.compatible ? 'true' : 'false'}
                aria-pressed={selected?.name === topic.name}
                onClick={() => setSelectedName(topic.name)}
              >
                <span className="topic-name">{topic.name}</span>
                <span className="topic-type">{topic.messageType}</span>
                <QosBadge qos={topic.qos} />
                {!topic.compatible ? (
                  <span className="topic-warning" data-testid="topic-warning" role="alert">
                    不兼容
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        {selected ? (
          <div className="topic-detail" data-testid="topic-graph-detail" data-name={selected.name}>
            <div className="topic-detail-title">
              {selected.name} <small>{selected.messageType}</small>
            </div>
            <QosBadge qos={selected.qos} />
            <Endpoints label="publishers" endpoints={selected.publishers} />
            <Endpoints label="subscribers" endpoints={selected.subscribers} />
            {!selected.compatible ? (
              <div className="topic-warning" data-testid="topic-warning" role="alert">
                {topicWarningText(selected)}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="topic-empty">暂无话题快照</div>
        )}
      </div>
      <div className="topic-edges" aria-label="流向边">
        {topics.map((topic) => {
          const publisher = topic.publishers[0] ? endpointText(topic.publishers[0]) : '?';
          const subscriber = topic.subscribers[0] ? endpointText(topic.subscribers[0]) : '?';
          return (
            <div
              className={`topic-graph-edge${topic.compatible ? '' : ' incompatible'}`}
              data-testid="topic-graph-edge"
              data-key={edgeKey(topic)}
              data-topic={topic.name}
              key={edgeKey(topic)}
            >
              <span className="edge-node">{publisher}</span>
              <span className="edge-flow" aria-hidden="true">
                ──▶
              </span>
              <span className="edge-node">{subscriber}</span>
              <span className="edge-topic">{topic.name}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default TopicGraphView;
