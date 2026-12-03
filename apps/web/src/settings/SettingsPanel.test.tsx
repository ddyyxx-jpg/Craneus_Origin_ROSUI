import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_M2_SETTINGS } from './store';
import { SettingsPanel } from './SettingsPanel';

describe('SettingsPanel', () => {
  it('renders all five frozen settings with matching testids and defaults', () => {
    const props: Parameters<typeof SettingsPanel>[0] = { settings: DEFAULT_M2_SETTINGS };
    const html = renderToStaticMarkup(createElement(SettingsPanel, props));

    expect(html).toContain('data-testid="settings-panel"');
    expect(html).toContain('data-testid="settings-allow-production-write"');
    expect(html).toContain('data-testid="settings-vscode-dry-run"');
    expect(html).toContain('data-testid="settings-watcher-enabled"');
    expect(html).toContain('data-testid="settings-watcher-interval-ms"');
    expect(html).toContain('data-testid="settings-execution-dry-run"');
    expect((html.match(/type="checkbox"/g) ?? [])).toHaveLength(4);
    expect(html).toContain('value="1000"');
    expect(html).toContain('data-testid="settings-vscode-dry-run" checked=""');
    expect(html).toContain('data-testid="settings-execution-dry-run" checked=""');
    expect(html).not.toContain('data-testid="settings-allow-production-write" checked');
    expect(html).not.toContain('data-testid="settings-watcher-enabled" checked');
  });

  it('normalizes typed intervals at save time through the shared clamp', async () => {
    const { clampWatcherInterval } = await import('./store');
    expect(clampWatcherInterval(1)).toBe(300);
    expect(clampWatcherInterval(99999)).toBe(5000);
    expect(clampWatcherInterval(1500)).toBe(1500);
  });
});
