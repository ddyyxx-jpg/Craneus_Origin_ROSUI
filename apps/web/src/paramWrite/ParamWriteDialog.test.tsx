import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ParamSourceRef } from '../paramNodes';
import type { ApiEnvelope } from '../services/agentClient';
import type { PreviewParamWriteData } from '../services/m2Client';
import { DEFAULT_M2_SETTINGS } from '../settings';
import { ParamWriteDialog } from './ParamWriteDialog';
import type { ParamWriteClient } from './model';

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

function client(overrides: Partial<ParamWriteClient> = {}): ParamWriteClient {
  return {
    previewParamWrite: vi.fn(async (): Promise<ApiEnvelope<PreviewParamWriteData>> => ({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'not invoked in static render' },
    })),
    writeParam: vi.fn(async () => ({
      ok: true,
      data: { protocol: 2 as const, sourceId: 'src-1', rewrittenPath: '/ws/config/params.yaml', backupPath: null, bytesWritten: 7, wouldWrite: true },
    })) as ParamWriteClient['writeParam'],
    ...overrides,
  };
}

describe('ParamWriteDialog markup', () => {
  it('renders preview/apply controls, VSCode button and write-disabled notice with param-write-* testids', () => {
    const html = renderToStaticMarkup(
      createElement(ParamWriteDialog, {
        open: true,
        source: { source, expectedValue: 1.2, newValue: 2.5 },
        settings: DEFAULT_M2_SETTINGS,
        client: client(),
        onClose: () => undefined,
      }),
    );
    for (const testid of [
      'param-write-dialog',
      'param-write-close',
      'param-write-preview',
      'param-write-apply',
      'param-write-items',
      'param-write-item',
      'param-write-key-path',
      'param-write-status',
      'param-write-before',
      'param-write-after',
      'param-write-new-value',
      'param-write-open-vscode',
      'param-write-write-disabled',
    ]) {
      expect(html).toContain(`data-testid="${testid}"`);
    }
    expect(html).toContain('在 VSCode 打开');
    expect(html).not.toContain('code-mirror');
    expect(html).not.toContain('monaco');
  });

  it('stays hidden and sends no callbacks when closed', () => {
    const onClose = vi.fn();
    const html = renderToStaticMarkup(
      createElement(ParamWriteDialog, {
        open: false,
        source: { source, expectedValue: 1.2, newValue: 2.5 },
        settings: { ...DEFAULT_M2_SETTINGS, allowProductionWrite: true },
        client: client(),
        onClose,
      }),
    );
    expect(html).toBe('');
    expect(onClose).not.toHaveBeenCalled();
  });
});
