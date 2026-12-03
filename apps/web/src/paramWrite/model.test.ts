import { describe, expect, it, vi } from 'vitest';
import type { ApiEnvelope } from '../services/agentClient';
import type { PreviewParamWriteData, WriteParamData } from '../services/m2Client';
import { DEFAULT_M2_SETTINGS } from '../settings';
import { ParamSourceRef } from '../paramNodes';
import {
  applyConfirmed,
  createWriteItems,
  extractUnifiedDiff,
  previewAll,
  paramWriteInputKind,
  parseNewValue,
  previewRequestFor,
  writeRequestFor,
} from './model';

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

const previewData: PreviewParamWriteData = {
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
    '   enabled: true',
    '-  max_speed: 1.2',
    '+  max_speed: 2.5',
    '   min_speed: 0.1',
  ].join('\n'),
  wouldWrite: true,
};

const writeData: WriteParamData = {
  protocol: 2,
  sourceId: 'src-1',
  rewrittenPath: '/ws/config/params.yaml',
  backupPath: '/ws/.rosui/backups/params.yaml.bak',
  bytesWritten: 42,
  wouldWrite: true,
};

function previewOk(data: PreviewParamWriteData = previewData): ApiEnvelope<PreviewParamWriteData> {
  return { ok: true, data };
}

function writeOk(data: WriteParamData = writeData): ApiEnvelope<WriteParamData> {
  return { ok: true, data };
}

describe('paramWrite/model', () => {
  it('maps value types to editable scalar inputs and parses new values', () => {
    expect(paramWriteInputKind('double')).toBe('number');
    expect(paramWriteInputKind('integer')).toBe('number');
    expect(paramWriteInputKind('boolean')).toBe('boolean');
    expect(paramWriteInputKind('string')).toBe('text');
    expect(paramWriteInputKind('string_array')).toBe('readonly');
    expect(paramWriteInputKind('nested')).toBe('readonly');
    expect(parseNewValue('3.5', 'number', 1)).toBe(3.5);
    expect(parseNewValue('not-a-number', 'number', 1)).toBe(1);
    expect(parseNewValue('1.5', 'number', 1, 'integer')).toBe(1);
    expect(parseNewValue('2', 'number', 1, 'integer')).toBe(2);
    expect(parseNewValue('true', 'boolean', false)).toBe(true);
    expect(parseNewValue('hello', 'text', '')).toBe('hello');
  });

  it('extractUnifiedDiff keeps changed lines with three lines of context', () => {
    const lines = extractUnifiedDiff(previewData.unifiedDiff);
    expect(lines.map((line) => line.text)).toEqual([
      '@@ -10,3 +10,3 @@',
      ' nav:',
      '   enabled: true',
      '-  max_speed: 1.2',
      '+  max_speed: 2.5',
      '   min_speed: 0.1',
    ]);
    expect(lines.filter((line) => line.kind === 'removed')).toHaveLength(1);
    expect(lines.filter((line) => line.kind === 'added')).toHaveLength(1);
  });

  it('preview sends dryRun:true-equivalent preview route contract and validates protocol 2', async () => {
    const previewParamWrite = vi.fn(async () => previewOk());
    const writeParam = vi.fn(async () => writeOk());
    const item = createWriteItems([{ source, expectedValue: 1.2, newValue: 2.5 }])[0]!;
    expect(previewRequestFor(item)).toEqual({
      sourceId: 'src-1',
      filePath: '/ws/config/params.yaml',
      keyPath: 'nav.max_speed',
      expectedValue: 1.2,
      newValue: 2.5,
    });
    const state = await previewAll({ previewParamWrite, writeParam }, [item]);
    expect(state.phase).toBe('previewed');
    expect(previewParamWrite).toHaveBeenCalledTimes(1);
    expect(writeParam).not.toHaveBeenCalled();
    expect(state.items[0]?.preview).toEqual(previewData);
  });

  it('apply only writes confirmed items with dryRun:false and allowWrite from settings', async () => {
    const previewParamWrite = vi.fn(async () => previewOk());
    const writeParam = vi.fn(async () => writeOk());
    const items = createWriteItems([
      { source, expectedValue: 1.2, newValue: 2.5 },
      { source, expectedValue: false, newValue: true },
    ]);
    const client = { previewParamWrite, writeParam };
    const previewed = await previewAll(client, items);
    const armed = {
      ...previewed,
      items: previewed.items.map((item, index) => ({ ...item, confirmed: index === 0 })),
    };
    const settings = { ...DEFAULT_M2_SETTINGS, allowProductionWrite: true };

    const applied = await applyConfirmed(client, armed, settings);

    expect(writeParam).toHaveBeenCalledTimes(1);
    expect(writeParam).toHaveBeenCalledWith({
      sourceId: 'src-1',
      filePath: '/ws/config/params.yaml',
      keyPath: 'nav.max_speed',
      expectedValue: 1.2,
      newValue: 2.5,
      dryRun: false,
      allowWrite: true,
    });
    expect(applied.phase).toBe('applied');
    expect(applied.items[0]?.status).toBe('applied');
    expect(applied.items[1]?.status).toBe('previewed');
    expect(writeRequestFor(armed.items[0]!, settings).allowWrite).toBe(true);
  });

  it('WRITE_DISABLED denial keeps file unchanged and never sends real write when setting is off', async () => {
    const writeParam = vi.fn(async () => writeOk());
    const previewed = await previewAll(
      { previewParamWrite: vi.fn(async () => previewOk()), writeParam },
      createWriteItems([{ source, expectedValue: 1.2, newValue: 2.5 }]),
    );
    const armed = {
      ...previewed,
      items: previewed.items.map((item) => ({ ...item, confirmed: true })),
    };

    const denied = await applyConfirmed(
      { previewParamWrite: vi.fn(async () => previewOk()), writeParam },
      armed,
      DEFAULT_M2_SETTINGS,
    );

    expect(writeParam).not.toHaveBeenCalled();
    expect(denied.fileUnchanged).toBe(true);
    expect(denied.items[0]?.error).toContain('WRITE_DISABLED');
    expect(denied.items[0]?.error).toContain('文件未改动');
  });

  it('error envelope from write is surfaced with unchanged-file notice', async () => {
    const writeParam = vi.fn(async (): Promise<ApiEnvelope<WriteParamData>> => ({
      ok: false,
      error: { code: 'WRITE_DISABLED', message: 'write disabled' },
    }));
    const previewed = await previewAll(
      { previewParamWrite: vi.fn(async () => previewOk()), writeParam },
      createWriteItems([{ source, expectedValue: 1.2, newValue: 2.5 }]),
    );
    const armed = {
      ...previewed,
      items: previewed.items.map((item) => ({ ...item, confirmed: true })),
    };

    const failed = await applyConfirmed(
      { previewParamWrite: vi.fn(async () => previewOk()), writeParam },
      armed,
      { ...DEFAULT_M2_SETTINGS, allowProductionWrite: true },
    );

    expect(writeParam).toHaveBeenCalledTimes(1);
    expect(failed.phase).toBe('error');
    expect(failed.items[0]?.error).toContain('WRITE_DISABLED');
    expect(failed.items[0]?.error).toContain('文件未改动');
  });
});
