import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ParamSourceRef } from '../paramNodes';
import type { ApiEnvelope } from '../services/agentClient';
import type { PreviewParamWriteData, WriteParamData } from '../services/m2Client';
import { DEFAULT_M2_SETTINGS } from '../settings';
import { ParamWriteDialog } from './ParamWriteDialog';
import { applyConfirmed, createWriteItems, previewAll, type ParamWriteClient } from './model';

const source = new ParamSourceRef({
  sourceId: 'src-1',
  filePath: '/ws/config/params.yaml',
  relativePath: 'config/params.yaml',
  line: 12,
  column: 3,
  keyPath: 'nav.max_speed',
  valueType: 'double',
  value: 1.2,
});

const preview: ApiEnvelope<PreviewParamWriteData> = {
  ok: true,
  data: {
    protocol: 2,
    sourceId: 'src-1',
    keyPath: 'nav.max_speed',
    line: 12,
    column: 3,
    before: 'nav:\n  max_speed: 1.2\n',
    after: 'nav:\n  max_speed: 2.5\n',
    unifiedDiff: [
      '--- config/params.yaml',
      '+++ config/params.yaml',
      '@@ -10,3 +10,3 @@',
      ' nav:',
      '-  max_speed: 1.2',
      '+  max_speed: 2.5',
    ].join('\n'),
    wouldWrite: true,
  },
};

const writeOk: ApiEnvelope<WriteParamData> = {
  ok: true,
  data: {
    protocol: 2,
    sourceId: 'src-1',
    rewrittenPath: '/ws/config/params.yaml',
    backupPath: '/ws/.rosui/backups/params.yaml.bak',
    bytesWritten: 24,
    wouldWrite: true,
  },
};

function client(
  previewResponse: ApiEnvelope<PreviewParamWriteData> = preview,
  writeResponse: ApiEnvelope<WriteParamData> = writeOk,
): ParamWriteClient & {
  previewParamWrite: ReturnType<typeof vi.fn>;
  writeParam: ReturnType<typeof vi.fn>;
} {
  return {
    previewParamWrite: vi.fn(async () => previewResponse),
    writeParam: vi.fn(async () => writeResponse),
  };
}

describe('ParamWriteDialog preview-to-apply gate', () => {
  it('renders all required controls and keeps openInVscode drove by the settings dryRun flag', () => {
    const api = client();
    const openInVscode = vi.fn();
    const settings = { ...DEFAULT_M2_SETTINGS, vscodeDryRun: false };
    const html = renderToStaticMarkup(
      createElement(ParamWriteDialog, {
        open: true,
        source: { source, expectedValue: 1.2, newValue: 2.5 },
        settings,
        client: api,
        onClose: () => undefined,
        openInVscode,
      }),
    );
    for (const testid of [
      'param-write-dialog',
      'param-write-preview',
      'param-write-apply',
      'param-write-open-vscode',
      'param-write-write-disabled',
    ]) {
      expect(html).toContain(`data-testid="${testid}"`);
    }
    expect(openInVscode).not.toHaveBeenCalled();
    expect(api.previewParamWrite).not.toHaveBeenCalled();
    expect(api.writeParam).not.toHaveBeenCalled();
  });

  it('previewAll does not write; applyConfirmed writes only confirmed items with dryRun:false', async () => {
    const api = client();
    const previewed = await previewAll(api, createWriteItems([{ source, expectedValue: 1.2, newValue: 2.5 }]));
    expect(api.previewParamWrite).toHaveBeenCalledTimes(1);
    expect(api.writeParam).not.toHaveBeenCalled();

    const armed = {
      ...previewed,
      items: previewed.items.map((item) => ({ ...item, confirmed: true })),
    };
    const applied = await applyConfirmed(api, armed, { ...DEFAULT_M2_SETTINGS, allowProductionWrite: true });
    expect(applied.phase).toBe('applied');
    expect(api.writeParam).toHaveBeenCalledWith({
      sourceId: 'src-1',
      filePath: '/ws/config/params.yaml',
      keyPath: 'nav.max_speed',
      expectedValue: 1.2,
      newValue: 2.5,
      dryRun: false,
      allowWrite: true,
    });
  });
});
