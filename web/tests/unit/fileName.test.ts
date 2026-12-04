import { describe, expect, it } from 'vitest';
import { buildFileName, buildZipName, dedupeFileNames, formatTimestamp } from '../../src/lib/fileName';
import { COCO_CLASSES } from '../../src/lib/cocoClasses';

// ローカル成分で構築（タイムゾーン非依存）
const D1 = new Date(2026, 11, 4, 15, 30, 12, 123);
const D2 = new Date(2026, 0, 2, 3, 4, 5, 6);

describe('formatTimestamp', () => {
  it('UT-FNM-001 ミリ秒ありの日時文字列', () => {
    expect(formatTimestamp(D1, true)).toBe('20261204-153012-123');
  });

  it('UT-FNM-002 ミリ秒なしの日時文字列', () => {
    expect(formatTimestamp(D1, false)).toBe('20261204-153012');
  });

  it('UT-FNM-003 月日時分秒がすべて 1 桁でゼロ埋め', () => {
    expect(formatTimestamp(D2, true)).toBe('20260102-030405-006');
    expect(formatTimestamp(D2, false)).toBe('20260102-030405');
  });

  it.each<[number, string]>([
    [0, '-000'],
    [5, '-005'],
    [45, '-045'],
    [999, '-999'],
  ])('UT-FNM-004 ミリ秒のゼロ埋め (%d ms)', (ms, suffix) => {
    const d = new Date(2026, 11, 4, 15, 30, 12, ms);
    expect(formatTimestamp(d, true).endsWith(suffix)).toBe(true);
  });

  it('UT-FNM-005 年末 23:59:59.999 と年始 00:00:00.000', () => {
    expect(formatTimestamp(new Date(2026, 11, 31, 23, 59, 59, 999), true)).toBe('20261231-235959-999');
    expect(formatTimestamp(new Date(2027, 0, 1, 0, 0, 0, 0), true)).toBe('20270101-000000-000');
  });
});

describe('buildFileName', () => {
  it('UT-FNM-006 基本形式（空白を含むラベル）', () => {
    expect(buildFileName('cell phone', D1, 0.87)).toBe('cell-phone_20261204-153012-123_87.jpg');
  });

  it('UT-FNM-007 空白なしラベルはそのまま', () => {
    expect(buildFileName('person', D1, 0.5)).toBe('person_20261204-153012-123_50.jpg');
  });

  it.each<[string, string]>([
    ['traffic   light', 'traffic-light'],
    ['  cell phone  ', 'cell-phone'],
    ['hair\tdrier', 'hair-drier'],
    ['sports\nball', 'sports-ball'],
    ['teddy bear', 'teddy-bear'],
  ])('UT-FNM-008 連続空白・前後空白・タブ・改行 %j', (label, expected) => {
    const name = buildFileName(label, D1, 0.5);
    expect(name.startsWith(expected + '_')).toBe(true);
    expect(name.startsWith('-')).toBe(false);
  });

  it.each<[number, string]>([
    [0, '_0.jpg'],
    [0.25, '_25.jpg'],
    [0.874, '_87.jpg'],
    [0.875, '_88.jpg'],
    [0.996, '_100.jpg'],
    [1, '_100.jpg'],
  ])('UT-FNM-009 confidence の百分率丸め (%d)', (conf, suffix) => {
    const name = buildFileName('person', D1, conf);
    expect(name.endsWith(suffix)).toBe(true);
    expect(name.slice(0, -4)).not.toContain('.');
  });

  it('UT-FNM-010 空白入りの COCO ラベルをすべて変換する', () => {
    const labels = COCO_CLASSES.filter(l => /\s/.test(l));
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const name = buildFileName(label, D1, 0.5);
      expect(name).not.toMatch(/\s/);
      expect(name).toMatch(/^[a-z-]+_\d{8}-\d{6}-\d{3}_\d+\.jpg$/);
    }
  });
});

describe('buildZipName', () => {
  it('UT-FNM-011 crops_YYYYMMDD-HHmmss.zip', () => {
    expect(buildZipName(D1)).toBe('crops_20261204-153012.zip');
  });

  it('UT-FNM-012 ミリ秒は名前に含まれずゼロ埋めされる', () => {
    expect(buildZipName(D2)).toBe('crops_20260102-030405.zip');
    const a = new Date(2026, 11, 4, 15, 30, 12, 1);
    const b = new Date(2026, 11, 4, 15, 30, 12, 999);
    expect(buildZipName(a)).toBe(buildZipName(b));
  });
});

describe('dedupeFileNames', () => {
  it('UT-FNM-013 重複なしはそのまま', () => {
    expect(dedupeFileNames(['a.jpg', 'b.jpg', 'c.jpg'])).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
  });

  it('UT-FNM-014 2 件重複で 2 件目に _2', () => {
    expect(dedupeFileNames(['a.jpg', 'a.jpg'])).toEqual(['a.jpg', 'a_2.jpg']);
  });

  it('UT-FNM-015 3 件以上の重複で _2, _3', () => {
    expect(dedupeFileNames(['a.jpg', 'a.jpg', 'a.jpg', 'a.jpg'])).toEqual([
      'a.jpg',
      'a_2.jpg',
      'a_3.jpg',
      'a_4.jpg',
    ]);
  });

  it('UT-FNM-016 採番後の名前が後続の既存名と衝突', () => {
    const r = dedupeFileNames(['a.jpg', 'a_2.jpg', 'a.jpg']);
    expect(r).toEqual(['a.jpg', 'a_2.jpg', 'a_3.jpg']);
    expect(new Set(r).size).toBe(r.length);
  });

  it('UT-FNM-017 採番後の名前が先行の名前と衝突', () => {
    const r = dedupeFileNames(['a.jpg', 'a.jpg', 'a_2.jpg']);
    expect(r).toHaveLength(3);
    expect(new Set(r).size).toBe(3);
    expect(r.slice(0, 2)).toEqual(['a.jpg', 'a_2.jpg']);
  });

  it('UT-FNM-018 拡張子なしの名前', () => {
    expect(dedupeFileNames(['a', 'a'])).toEqual(['a', 'a_2']);
  });

  it('UT-FNM-019 拡張子違い・大文字小文字違いは別名', () => {
    expect(dedupeFileNames(['a.jpg', 'a.png', 'A.jpg'])).toEqual(['a.jpg', 'a.png', 'A.jpg']);
  });

  it('UT-FNM-020 空配列', () => {
    expect(dedupeFileNames([])).toEqual([]);
  });

  it('UT-FNM-021 結果は全件一意で入力と同じ長さ・順序、入力を変更しない', () => {
    const input = [...Array.from({ length: 50 }, () => 'x.jpg'), 'p.jpg', 'q.png'];
    const snapshot = [...input];
    const r = dedupeFileNames(input);
    expect(r).toHaveLength(input.length);
    expect(new Set(r).size).toBe(r.length);
    expect(input).toEqual(snapshot);
    expect(r[0]).toBe('x.jpg');
    expect(r[50]).toBe('p.jpg');
    expect(r[51]).toBe('q.png');
  });
});
