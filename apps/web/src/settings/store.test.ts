import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_M2_SETTINGS,
  M2_SETTINGS_STORAGE_KEY,
  loadM2Settings,
  normalizeM2Settings,
  saveM2Settings,
  subscribeM2Settings,
  type M2Settings,
} from './store';

class MemoryStorage implements Storage {
  private readonly entries = new Map<string, string>();

  get length(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.entries.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.entries.delete(key);
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, String(value));
  }
}

function installStorage(): MemoryStorage {
  const store = new MemoryStorage();
  vi.stubGlobal('localStorage', store);
  return store;
}

describe('M2 settings store', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the frozen default values and storage key', () => {
    installStorage();
    expect(DEFAULT_M2_SETTINGS).toEqual({
      allowProductionWrite: false,
      vscodeDryRun: true,
      watcherEnabled: false,
      watcherIntervalMs: 1000,
      executionDryRun: true,
    });
    expect(M2_SETTINGS_STORAGE_KEY).toBe('rosui.m2.settings.v1');
    expect(loadM2Settings()).toEqual(DEFAULT_M2_SETTINGS);
  });

  it('round-trips saved settings through localStorage', () => {
    const store = installStorage();
    const settings: M2Settings = {
      allowProductionWrite: true,
      vscodeDryRun: false,
      watcherEnabled: true,
      watcherIntervalMs: 500,
      executionDryRun: false,
    };
    saveM2Settings(settings);
    expect(JSON.parse(store.getItem(M2_SETTINGS_STORAGE_KEY) ?? 'null')).toEqual(settings);
    expect(loadM2Settings()).toEqual(settings);
  });

  it('falls back field by field for malformed persisted values', () => {
    const store = installStorage();
    store.setItem(M2_SETTINGS_STORAGE_KEY, JSON.stringify({
      allowProductionWrite: 'yes',
      vscodeDryRun: false,
      watcherIntervalMs: -10,
      executionDryRun: 0,
    }));
    expect(loadM2Settings()).toEqual({
      allowProductionWrite: false,
      vscodeDryRun: false,
      watcherEnabled: false,
      watcherIntervalMs: 300,
      executionDryRun: true,
    });

    store.setItem(M2_SETTINGS_STORAGE_KEY, 'not-json');
    expect(loadM2Settings()).toEqual(DEFAULT_M2_SETTINGS);
  });

  it('notifies subscribers after save and supports unsubscribe', () => {
    installStorage();
    const listener = vi.fn();
    const unsubscribe = subscribeM2Settings(listener);
    saveM2Settings({ ...DEFAULT_M2_SETTINGS, watcherEnabled: true });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ ...DEFAULT_M2_SETTINGS, watcherEnabled: true });
    unsubscribe();
    saveM2Settings(DEFAULT_M2_SETTINGS);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('normalizes unknown input without mutating the frozen defaults', () => {
    expect(normalizeM2Settings(undefined)).toEqual(DEFAULT_M2_SETTINGS);
    expect(normalizeM2Settings({ watcherIntervalMs: 1.9 })).toEqual({
      ...DEFAULT_M2_SETTINGS,
      watcherIntervalMs: 300,
    });
    expect(normalizeM2Settings({ watcherIntervalMs: 99999 })).toEqual({
      ...DEFAULT_M2_SETTINGS,
      watcherIntervalMs: 5000,
    });
    expect(normalizeM2Settings({ watcherIntervalMs: 500 })).toEqual({
      ...DEFAULT_M2_SETTINGS,
      watcherIntervalMs: 500,
    });
    expect(DEFAULT_M2_SETTINGS.watcherIntervalMs).toBe(1000);
  });
});
