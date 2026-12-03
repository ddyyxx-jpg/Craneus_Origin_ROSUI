export const M2_SETTINGS_STORAGE_KEY = 'rosui.m2.settings.v1';

export interface M2Settings {
  allowProductionWrite: boolean;
  vscodeDryRun: boolean;
  watcherEnabled: boolean;
  watcherIntervalMs: number;
  executionDryRun: boolean;
}

export const DEFAULT_M2_SETTINGS: M2Settings = Object.freeze({
  allowProductionWrite: false,
  vscodeDryRun: true,
  watcherEnabled: false,
  watcherIntervalMs: 1000,
  executionDryRun: true,
});

type SettingsListener = (settings: M2Settings) => void;
const listeners = new Set<SettingsListener>();

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const PARAM_WATCHER_INTERVAL_MIN_MS = 300;
export const PARAM_WATCHER_INTERVAL_MAX_MS = 5000;

export function clampWatcherInterval(intervalMs: number): number {
  const value = Number.isFinite(intervalMs) ? Math.floor(intervalMs) : DEFAULT_M2_SETTINGS.watcherIntervalMs;
  return Math.min(Math.max(value, PARAM_WATCHER_INTERVAL_MIN_MS), PARAM_WATCHER_INTERVAL_MAX_MS);
}

export function normalizeM2Settings(input: unknown): M2Settings {
  if (!isRecord(input)) return { ...DEFAULT_M2_SETTINGS };
  const interval = input.watcherIntervalMs;
  return {
    allowProductionWrite:
      typeof input.allowProductionWrite === 'boolean'
        ? input.allowProductionWrite
        : DEFAULT_M2_SETTINGS.allowProductionWrite,
    vscodeDryRun:
      typeof input.vscodeDryRun === 'boolean' ? input.vscodeDryRun : DEFAULT_M2_SETTINGS.vscodeDryRun,
    watcherEnabled:
      typeof input.watcherEnabled === 'boolean'
        ? input.watcherEnabled
        : DEFAULT_M2_SETTINGS.watcherEnabled,
    watcherIntervalMs:
      typeof interval === 'number'
        ? clampWatcherInterval(interval)
        : DEFAULT_M2_SETTINGS.watcherIntervalMs,
    executionDryRun:
      typeof input.executionDryRun === 'boolean'
        ? input.executionDryRun
        : DEFAULT_M2_SETTINGS.executionDryRun,
  };
}

export function loadM2Settings(): M2Settings {
  const store = storage();
  if (!store) return { ...DEFAULT_M2_SETTINGS };
  try {
    const raw = store.getItem(M2_SETTINGS_STORAGE_KEY);
    return raw === null ? { ...DEFAULT_M2_SETTINGS } : normalizeM2Settings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_M2_SETTINGS };
  }
}

export function saveM2Settings(settings: M2Settings): M2Settings {
  const next = normalizeM2Settings(settings);
  const store = storage();
  if (store) {
    try {
      store.setItem(M2_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // localStorage may be full or blocked; in-memory subscribers still update.
    }
  }
  for (const listener of listeners) listener(next);
  return next;
}

export function subscribeM2Settings(listener: SettingsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
