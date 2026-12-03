import { useEffect, useRef } from 'react';
import type { AgentClient, ParamSourceRef, WorkspaceSnapshot } from '../services/agentClient';
import { clampWatcherInterval } from '../settings';

export const PARAM_WATCHER_DEBOUNCE_MS = 250;

export interface UseParamWatcherOptions {
  enabled: boolean;
  intervalMs: number;
  root: string;
  workspaceId: string;
  client: Pick<AgentClient, 'scanWorkspace'>;
  onSnapshot: (snapshot: WorkspaceSnapshot) => void;
}

export function paramSourcesSignature(sources: readonly ParamSourceRef[]): string {
  return JSON.stringify(
    sources.map((source) => [
      source.sourceId,
      source.filePath,
      source.keyPath,
      source.line,
      source.column,
      source.valueType,
      source.value,
      source.editableInVscode,
    ]),
  );
}

export function useParamWatcher(options: UseParamWatcherOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    if (!options.enabled) return;

    const intervalMs = clampWatcherInterval(options.intervalMs);
    const debounceMs = Math.min(Math.max(Math.floor(intervalMs / 4), 200), 300);
    let disposed = false;
    let inFlight = false;
    let scanController: AbortController | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let signature: string | null = null;

    const clearDebounce = (): void => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = null;
    };

    const scan = async (): Promise<void> => {
      if (disposed || inFlight) return;
      // 页面隐藏时跳过本轮扫描；下一轮仍由 schedule 的 timer 正常触发。
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      inFlight = true;
      const current = optionsRef.current;
      const controller = new AbortController();
      scanController = controller;
      try {
        const envelope = await current.client.scanWorkspace({
          root: current.root,
          workspaceId: current.workspaceId,
          signal: controller.signal,
        });
        if (disposed || !envelope.ok) return;
        const next = envelope.data.snapshot;
        const nextSignature = paramSourcesSignature(next.paramSources);
        if (signature === null) {
          signature = nextSignature;
          return;
        }
        if (nextSignature === signature) return;
        signature = nextSignature;
        clearDebounce();
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          if (!disposed) optionsRef.current.onSnapshot(next);
        }, debounceMs);
      } catch {
        // Polling failures are transient; keep the previous signature and retry.
      } finally {
        inFlight = false;
        if (scanController === controller) scanController = null;
      }
    };

    const schedule = (): void => {
      if (disposed) return;
      void scan();
      pollTimer = setTimeout(() => {
        pollTimer = null;
        schedule();
      }, intervalMs);
    };

    schedule();
    return () => {
      disposed = true;
      if (pollTimer !== null) clearTimeout(pollTimer);
      clearDebounce();
      scanController?.abort();
      scanController = null;
    };
  }, [options.enabled, options.intervalMs, options.root, options.workspaceId, options.client, options.onSnapshot]);
}
