import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DriverInfo, TopicInfo } from '../services/m3Client';
import type { WorkspaceSnapshot } from '../services/agentClient';
import { setWorkspaceData } from '../workspace/dataStore';
import { driverCommand, driverCwd, driverEnvLines, InspectorPane } from './InspectorPane';

const ROOT = '/home/ddyyxx/ROSWORK/nav2027_ws';

const snapshot: WorkspaceSnapshot = {
  workspaceId: 'inspector-test',
  root: ROOT,
  packages: [],
  launchFiles: [],
  parameterFiles: [],
  paramSources: [],
  diagnostics: [],
  scannedAt: '2026-12-08T00:00:00Z',
};

afterEach(() => setWorkspaceData({ snapshot: null }));

const driver: DriverInfo = {
  id: 'livox_ros_driver2',
  name: 'livox_ros_driver2',
  packageName: 'livox_ros_driver2',
  executable: 'livox_ros_driver2_node',
  launchFile: 'launch/livox_Lidar.launch.py',
  enabled: true,
  sourcePath: 'nav2027_ws/src/livox_ros_driver2/launch/livox_Lidar.launch.py',
  sourceLine: 12,
};

const topic: TopicInfo = {
  name: '/serial/gimbal_status',
  messageType: 'serial_msgs/msg/GimbalStatus',
  publishers: [{ node: 'gimbal_driver', namespace: '/', gid: 'gid://fixture/gimbal_driver' }],
  subscribers: [{ node: 'nav_executor', namespace: '/', gid: 'gid://fixture/nav_executor' }],
  qos: { reliability: 'reliable', durability: 'transient_local', history: 'keep_last', depth: 1 },
  compatible: true,
  warnings: [],
};

describe('InspectorPane', () => {
  it('renders empty state and all four driver tab testids', () => {
    const empty = renderToStaticMarkup(createElement(InspectorPane, { selected: null }));
    expect(empty).toContain('data-testid="inspector-pane"');
    expect(empty).toContain('data-testid="inspector-empty"');
    expect(empty).toContain('只读详情');
    expect(empty).not.toContain('查看与编辑');
    const html = renderToStaticMarkup(createElement(InspectorPane, { selected: { kind: 'driver', driver } }));
    for (const testId of [
      'inspector-driver-command',
      'inspector-driver-cwd',
      'inspector-driver-env',
      'inspector-driver-log',
    ]) {
      expect(html).toContain(`data-testid="${testId}"`);
    }
    expect(html).toContain('ros2 run livox_ros_driver2 livox_ros_driver2_node');
  });

  it('renders param and topic details', () => {
    const paramHtml = renderToStaticMarkup(
      createElement(InspectorPane, {
        selected: {
          kind: 'param',
          source: {
            sourceId: 'p1',
            filePath: '/ws/params.yaml',
            relativePath: 'params.yaml',
            line: 4,
            column: 7,
            keyPath: 'nav.max_speed',
            group: null,
            name: 'max_speed',
            valueType: 'double',
            value: 1.25,
            editableInVscode: true,
          },
        },
      }),
    );
    expect(paramHtml).toContain('data-testid="inspector-param-detail"');
    expect(paramHtml).toContain('nav.max_speed');
    const topicHtml = renderToStaticMarkup(createElement(InspectorPane, { selected: { kind: 'topic', topic } }));
    expect(topicHtml).toContain('data-testid="inspector-topic-detail"');
    expect(topicHtml).toContain('reliable/transient_local/keep_last/1');
  });

  it('formats command, root-based cwd and mock env lines', () => {
    expect(driverCommand(driver)).toBe('ros2 run livox_ros_driver2 livox_ros_driver2_node');
    expect(driverEnvLines(ROOT)).toEqual([
      'ROS_DOMAIN_ID=0',
      `ROS_PACKAGE_PATH=${ROOT}/src`,
      `AMENT_PREFIX_PATH=${ROOT}/install`,
    ]);
  });

  it('uses absolute snapshot.root for cwd and env, not relative sourcePath first segment', () => {
    expect(driverCwd()).toBe('');
    setWorkspaceData({ snapshot });
    expect(driverCwd()).toBe(ROOT);
    expect(driverCwd()).not.toBe(driver.sourcePath.split('/')[0]);
    expect(driverEnvLines(driverCwd())).toEqual(driverEnvLines(ROOT));
  });
});
