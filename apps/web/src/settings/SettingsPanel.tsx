import { useEffect, useRef, useState, type ChangeEvent, type FocusEvent } from 'react';
import {
  clampWatcherInterval,
  loadM2Settings,
  saveM2Settings,
  type M2Settings,
} from './store';

export interface SettingsPanelProps {
  settings?: M2Settings;
  onChange?: (settings: M2Settings) => void;
}

type BooleanKey = 'allowProductionWrite' | 'vscodeDryRun' | 'watcherEnabled' | 'executionDryRun';

const BOOLEAN_FIELDS: ReadonlyArray<{
  key: BooleanKey;
  label: string;
  testId: string;
}> = [
  {
    key: 'allowProductionWrite',
    label: '允许生产写回',
    testId: 'settings-allow-production-write',
  },
  { key: 'vscodeDryRun', label: 'VSCode 仅预览', testId: 'settings-vscode-dry-run' },
  { key: 'watcherEnabled', label: '启用参数轮询', testId: 'settings-watcher-enabled' },
  { key: 'executionDryRun', label: '执行仅预览', testId: 'settings-execution-dry-run' },
];

export function SettingsPanel(props: SettingsPanelProps) {
  const { settings, onChange } = props;
  const [internalSettings, setInternalSettings] = useState<M2Settings>(() =>
    settings ?? loadM2Settings(),
  );
  const values = settings ?? internalSettings;
  const [intervalDraft, setIntervalDraft] = useState(() => String(values.watcherIntervalMs));
  const intervalCommitted = useRef(true);

  useEffect(() => {
    if (intervalCommitted.current) setIntervalDraft(String(values.watcherIntervalMs));
  }, [values.watcherIntervalMs]);

  function commit(next: M2Settings): void {
    const saved = saveM2Settings(next);
    if (settings === undefined) setInternalSettings(saved);
    onChange?.(saved);
  }

  function updateBoolean(key: BooleanKey, checked: boolean): void {
    commit({ ...values, [key]: checked });
  }

  function updateInterval(event: ChangeEvent<HTMLInputElement>): void {
    intervalCommitted.current = false;
    setIntervalDraft(event.target.value);
  }

  function commitInterval(_event: FocusEvent<HTMLInputElement>): void {
    intervalCommitted.current = true;
    commit({ ...values, watcherIntervalMs: clampWatcherInterval(Number(intervalDraft)) });
  }

  return (
    <section className="m2-settings" data-testid="settings-panel">
      {BOOLEAN_FIELDS.map((field) => {
        const id = `settings-${field.key}`;
        return (
          <div className="m2-settings-row" key={field.key}>
            <label htmlFor={id}>{field.label}</label>
            <input
              id={id}
              type="checkbox"
              data-testid={field.testId}
              checked={values[field.key]}
              onChange={(event) => updateBoolean(field.key, event.target.checked)}
            />
          </div>
        );
      })}
      <div className="m2-settings-row">
        <label htmlFor="settings-watcherIntervalMs">轮询间隔（毫秒）</label>
        <input
          id="settings-watcherIntervalMs"
          type="number"
          min={1}
          step={1}
          data-testid="settings-watcher-interval-ms"
          value={intervalDraft}
          onChange={updateInterval}
          onBlur={commitInterval}
        />
      </div>
    </section>
  );
}

export type { M2Settings };
