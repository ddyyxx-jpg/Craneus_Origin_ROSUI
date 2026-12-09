import type { QoS, TopicEndpoint, TopicInfo } from '../services/m3Client';

/** QoS 四元组的统一展示口径：reliability/durability/history/depth。 */
export function qosText(qos: QoS): string {
  return `${qos.reliability}/${qos.durability}/${qos.history}/${qos.depth}`;
}

/** 端点展示：节点名、ROS 命名空间与确定性 gid。 */
export function endpointText(endpoint: TopicEndpoint): string {
  return `${endpoint.node} @ ${endpoint.namespace} (${endpoint.gid})`;
}

/** 不兼容原因拼接；兼容 topic 返回空串，调用方据此决定是否渲染 warning。 */
export function topicWarningText(topic: TopicInfo): string {
  return topic.compatible ? '' : topic.warnings.join('；');
}

/** 一条流向边的可读 key，供 React key / e2e 定位使用。 */
export function edgeKey(topic: TopicInfo): string {
  const publisher = topic.publishers[0]?.node ?? '?';
  const subscriber = topic.subscribers[0]?.node ?? '?';
  return `${publisher}->${subscriber}:${topic.name}`;
}
