import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import type { TopicInfo } from '../services/m3Client';
import { TopicGraphView } from './TopicGraphView';

const topics: TopicInfo[] = [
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
    name: '/cmd_vel_chassis',
    messageType: 'geometry_msgs/msg/Twist',
    publishers: [{ node: 'nav_executor', namespace: '/', gid: 'gid://fixture/nav_executor' }],
    subscribers: [{ node: 'chassis_driver', namespace: '/', gid: 'gid://fixture/chassis_driver' }],
    qos: { reliability: 'reliable', durability: 'volatile', history: 'keep_last', depth: 10 },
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
    warnings: ['pub/sub QoS 不兼容：reliability=best_effort 与 reliable 不匹配；仅展示警告，不改写数据'],
  },
];

describe('TopicGraphView', () => {
  const html = renderToStaticMarkup(createElement(TopicGraphView, { topics }));

  it('renders the graph, three topics and one animated edge per topic', () => {
    expect(html).toContain('data-testid="topic-graph"');
    expect(html.match(/data-testid="topic-graph-topic"/g)).toHaveLength(3);
    expect(html.match(/data-testid="topic-graph-edge"/g)).toHaveLength(3);
  });

  it('renders QoS quadruples and endpoint identity', () => {
    expect(html.match(/data-testid="topic-qos"/g)).toHaveLength(4);
    expect(html).toContain('reliable/transient_local/keep_last/1');
    expect(html).toContain('gid://fixture/gimbal_driver');
  });

  it('edges show first publisher/subscriber with namespace, gid and topic', () => {
    expect(html).toContain('gimbal_driver @ / (gid://fixture/gimbal_driver)');
    expect(html).toContain('nav_executor @ / (gid://fixture/nav_executor)');
    expect(html).toContain('/serial/gimbal_status');
  });

  it('warns only on the incompatible topic', () => {
    expect(html.match(/data-testid="topic-warning"/g)).toHaveLength(1);
    expect(html).toContain('不兼容');
  });
});
