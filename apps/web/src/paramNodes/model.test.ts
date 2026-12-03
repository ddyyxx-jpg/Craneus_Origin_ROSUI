import { describe, expect, it } from 'vitest';
import {
  decodeGroupPayload,
  decodeParamPayload,
  encodeGroupPayload,
  encodeParamPayload,
  filterParamSources,
  flattenGroups,
  groupParamSources,
  normalizeParamSource,
  ParamSourceRef,
  type ParamSourceValue,
} from './model';

const sourceA: ParamSourceValue = {
  sourceId: 'a',
  filePath: '/workspace/config/params.yaml',
  relativePath: 'config/params.yaml',
  line: 12,
  column: 3,
  keyPath: 'nav.max_speed',
  group: 'nav',
  name: 'max_speed',
  valueType: 'double',
  value: 1.2,
};
const sourceB: ParamSourceValue = {
  sourceId: 'b',
  filePath: '/workspace/config/params.yaml',
  relativePath: 'config/params.yaml',
  line: 18,
  column: 5,
  keyPath: 'nav.enabled',
  group: 'nav',
  valueType: 'boolean',
  value: true,
};
const sourceC: ParamSourceValue = {
  sourceId: 'c',
  filePath: '/workspace/other.yaml',
  line: 4,
  column: 1,
  keyPath: 'lidar.mode',
  group: null,
  valueType: 'string',
  value: 'scan',
};

describe('paramNodes/model', () => {
  it('normalizes DTO including 1-based line/column and keyPath', () => {
    const ref = new ParamSourceRef(sourceA);
    expect(ref.filePath).toBe('/workspace/config/params.yaml');
    expect(ref.line).toBe(12);
    expect(ref.column).toBe(3);
    expect(ref.keyPath).toBe('nav.max_speed');
    expect(ref.openRequest()).toEqual({ path: sourceA.filePath, line: 12, column: 3 });
  });

  it('rejects invalid line/column and unknown valueType', () => {
    expect(() => normalizeParamSource({ ...sourceA, line: 0 })).toThrow(/1-based line/);
    expect(() => normalizeParamSource({ ...sourceA, column: 0 })).toThrow(/1-based 整数/);
    expect(() => normalizeParamSource({ ...sourceA, valueType: 'weird' as ParamSourceValue['valueType'] })).toThrow(/未知参数来源类型/);
  });

  it('groups by group in first-seen order and filters by keyPath/file/type', () => {
    const groups = groupParamSources([sourceA, sourceB, sourceC]);
    expect(groups.map((entry) => entry.group)).toEqual(['nav', null]);
    expect(flattenGroups(groups).map((source) => source.keyPath)).toEqual([
      'nav.max_speed', 'nav.enabled', 'lidar.mode',
    ]);
    expect(filterParamSources(flattenGroups(groups), 'enabled').map((source) => source.keyPath)).toEqual(['nav.enabled']);
    expect(filterParamSources(flattenGroups(groups), 'other.yaml').map((source) => source.keyPath)).toEqual(['lidar.mode']);
  });

  it('round-trips source DTO through GraphIR-compatible static string payload', () => {
    const encoded = encodeParamPayload({ version: 1, source: sourceA, currentValue: 3.4 });
    const decoded = decodeParamPayload(encoded);
    expect(decoded?.source.keyPath).toBe('nav.max_speed');
    expect(decoded?.currentValue).toBe(3.4);
    expect(decodeParamPayload('not json')).toBeUndefined();
    expect(decodeParamPayload(JSON.stringify({ version: 2, source: sourceA }))).toBeUndefined();
  });

  it('round-trips group DTO through static string payload', () => {
    const encoded = encodeGroupPayload({ version: 1, group: 'nav', sources: [sourceA, sourceB] });
    const decoded = decodeGroupPayload(encoded);
    expect(decoded?.group).toBe('nav');
    expect(decoded?.sources).toHaveLength(2);
    expect(decodeGroupPayload('{}')).toBeUndefined();
  });
});
