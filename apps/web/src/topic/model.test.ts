import { describe, expect, it } from 'vitest';
import type { TopicInfo } from '../services/m3Client';
import { edgeKey, endpointText, qosText, topicWarningText } from './model';

const fixture: TopicInfo[] = [
  {
    name: '/serial/gimbal_status',
    messageType: 'serial_msgs/msg/GimbalStatus',
    publishers: [{ node: 'gimbal_driver', namespace: '/', gid: 'gid://fixture/gimbal_driver' }],
    subscribers: [{ node: 'nav_executor', namespace: '/', gid: 'gid://fixture/nav_executor' }],
    qos: { reliability: 'reliable', durability: 'transient_local', history: 'keep_last', depth: 1 },
    compatible: true,
    warnings: [],
  },
  {
    name: 'TopoPlanner/connector_debug_markers',
    messageType: 'visualization_msgs/msg/MarkerArray',
    publishers: [{ node: 'topo_planner', namespace: '/', gid: 'gid://fixture/topo_planner' }],
    subscribers: [{ node: 'rviz2', namespace: '/', gid: 'gid://fixture/rviz2' }],
    qos: { reliability: 'best_effort', durability: 'volatile', history: 'keep_last', depth: 5 },
    compatible: false,
    warnings: ['pub/sub QoS 不兼容：reliability=best_effort 与 reliable 不匹配'],
  },
];

describe('topic model', () => {
  it('formats the four QoS fields in order', () => {
    expect(qosText(fixture[0]!.qos)).toBe('reliable/transient_local/keep_last/1');
    expect(qosText(fixture[1]!.qos)).toBe('best_effort/volatile/keep_last/5');
  });

  it('renders endpoint node/namespace/gid and stable edge keys', () => {
    expect(endpointText(fixture[0]!.publishers[0]!)).toBe(
      'gimbal_driver @ / (gid://fixture/gimbal_driver)',
    );
    expect(edgeKey(fixture[0]!)).toBe('gimbal_driver->nav_executor:/serial/gimbal_status');
  });

  it('exposes warnings only for incompatible topics', () => {
    expect(topicWarningText(fixture[0]!)).toBe('');
    expect(topicWarningText(fixture[1]!)).toContain('QoS 不兼容');
  });
});
