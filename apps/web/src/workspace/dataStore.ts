import { useSyncExternalStore } from 'react';
import type { WorkspaceSnapshot } from '../services/agentClient';
import type { DriverInfo, TopicInfo } from '../services/m3Client';

export interface WorkspaceData {
  snapshot: WorkspaceSnapshot | null;
  drivers: DriverInfo[];
  topics: TopicInfo[];
}

const initialData: WorkspaceData = { snapshot: null, drivers: [], topics: [] };
let data = initialData;
const listeners = new Set<() => void>();

/** 只更新显式给出的字段；该 UI 数据源不写 GraphIR，也不写服务端文件。 */
export function setWorkspaceData(partial: Partial<WorkspaceData>): void {
  data = { ...data, ...partial };
  for (const listener of listeners) listener();
}

export function getWorkspaceData(): WorkspaceData {
  return data;
}

export function useWorkspaceData(): WorkspaceData {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getWorkspaceData,
    () => initialData,
  );
}
