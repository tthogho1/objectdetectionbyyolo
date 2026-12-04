import { describe, expect, it } from 'vitest';
import { clampBbox, filterTargets, inferenceSize, iou, toPixelRect } from '../../src/lib/detection';
import type { Bbox, Detection } from '../../src/types';

const det = (label: string, confidence: number, bbox: Bbox = [0, 0, 1, 1]): Detection => ({
  bbox,
  label,
  confidence,
});

describe('clampBbox', () => {
  it('UT-DET-001 範囲内の値はそのまま返す', () => {
    expect(clampBbox([0.1, 0.2, 0.5, 0.9])).toEqual([0.1, 0.2, 0.5, 0.9]);
  });

  it('UT-DET-002 0 と 1 ちょうどはそのまま返す', () => {
    expect(clampBbox([0, 0, 1, 1])).toEqual([0, 0, 1, 1]);
  });

  it.each<[Bbox, Bbox]>([
    [[-0.1, 0.2, 1.2, 0.9], [0, 0.2, 1, 0.9]],
    [[-5, -5, 5, 5], [0, 0, 1, 1]],
    [[1.5, 1.5, 2, 2], [1, 1, 1, 1]],
    [[-2, -1, -0.5, -0.1], [0, 0, 0, 0]],
  ])('UT-DET-003 範囲外を 0〜1 に丸める %j -> %j', (input, expected) => {
    expect(clampBbox(input)).toEqual(expected);
  });

  it.each<[string, Bbox, Bbox]>([
    ['x のみ反転', [0.8, 0.1, 0.2, 0.9], [0.2, 0.1, 0.8, 0.9]],
    ['y のみ反転', [0.1, 0.9, 0.5, 0.2], [0.1, 0.2, 0.5, 0.9]],
    ['両方反転', [0.8, 0.9, 0.2, 0.1], [0.2, 0.1, 0.8, 0.9]],
    ['反転かつ範囲外', [1.5, 0.9, -0.5, 0.1], [0, 0.1, 1, 0.9]],
  ])('UT-DET-004 x1>x2 / y1>y2 を入れ替える（%s）', (_name, input, expected) => {
    expect(clampBbox(input)).toEqual(expected);
  });

  it.each<[Bbox, Bbox]>([
    [[NaN, 0.2, 0.5, 0.9], [0, 0.2, 0.5, 0.9]],
    [[0.1, 0.2, Infinity, 0.9], [0, 0.2, 0.1, 0.9]],
  ])('UT-DET-005 NaN / Infinity は 0 として扱う %j', (input, expected) => {
    let result: Bbox | undefined;
    expect(() => {
      result = clampBbox(input);
    }).not.toThrow();
    expect(result).toEqual(expected);
    const [x1, y1, x2, y2] = result!;
    result!.forEach(v => {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    });
    expect(x1).toBeLessThanOrEqual(x2);
    expect(y1).toBeLessThanOrEqual(y2);
  });

  it('UT-DET-006 入力配列を変更しない', () => {
    const b: Bbox = [0.8, 0.9, 0.2, 0.1];
    const r = clampBbox(b);
    expect(b).toEqual([0.8, 0.9, 0.2, 0.1]);
    expect(r).not.toBe(b);
  });
});

describe('iou', () => {
  it('UT-DET-007 同一ボックスの IoU は 1', () => {
    const a: Bbox = [0.1, 0.2, 0.6, 0.8];
    expect(iou(a, [...a] as Bbox)).toBeCloseTo(1);
  });

  it('UT-DET-008 重なりがなければ IoU は 0', () => {
    expect(iou([0, 0, 0.25, 0.25], [0.5, 0.5, 1, 1])).toBe(0);
  });

  it('UT-DET-009 辺だけ接するボックスの IoU は 0', () => {
    expect(iou([0, 0, 0.5, 1], [0.5, 0, 1, 1])).toBe(0);
  });

  it('UT-DET-010 部分的な重なり', () => {
    expect(iou([0, 0, 1, 1], [0.5, 0, 1.5, 1])).toBeCloseTo(1 / 3);
  });

  it('UT-DET-011 包含関係の IoU', () => {
    expect(iou([0, 0, 1, 1], [0, 0, 0.5, 0.5])).toBe(0.25);
  });

  it('UT-DET-012 和集合が 0 なら 0', () => {
    const a: Bbox = [0.5, 0.5, 0.5, 0.5];
    const r = iou(a, [...a] as Bbox);
    expect(Number.isNaN(r)).toBe(false);
    expect(r).toBe(0);
  });

  it('UT-DET-013 引数の順序に依存しない', () => {
    const pairs: [Bbox, Bbox][] = [
      [[0, 0, 1, 1], [0.5, 0, 1.5, 1]],
      [[0, 0, 1, 1], [0, 0, 0.5, 0.5]],
    ];
    for (const [a, b] of pairs) {
      expect(iou(a, b)).toBe(iou(b, a));
    }
  });
});

describe('filterTargets', () => {
  it('UT-DET-014 confidence がしきい値ちょうどなら残す', () => {
    const r = filterTargets([det('person', 0.5)], new Set(['person']), 0.5);
    expect(r).toHaveLength(1);
  });

  it('UT-DET-015 しきい値をわずかに下回ると除外する', () => {
    const dets = [det('person', 0.49), det('person', 0.5), det('person', 0.51)];
    const r = filterTargets(dets, new Set(['person']), 0.5);
    expect(r.map(d => d.confidence)).toEqual([0.5, 0.51]);
  });

  it('UT-DET-016 対象外ラベルは除外する', () => {
    const dets = [det('person', 0.9), det('dog', 0.9), det('cell phone', 0.9)];
    const r = filterTargets(dets, new Set(['person', 'cell phone']), 0.5);
    expect(r.map(d => d.label)).toEqual(['person', 'cell phone']);
  });

  it('UT-DET-017 入力の順序を保つ', () => {
    const dets = [det('dog', 0.6), det('person', 0.9), det('dog', 0.7), det('person', 0.3)];
    const r = filterTargets(dets, new Set(['dog', 'person']), 0.5);
    expect(r).toEqual([dets[0], dets[1], dets[2]]);
  });

  it('UT-DET-018 空入力・空 targets は空配列', () => {
    expect(filterTargets([], new Set(['person']), 0.5)).toEqual([]);
    expect(filterTargets([det('person', 0.9), det('dog', 0.9)], new Set(), 0.5)).toEqual([]);
  });

  it('UT-DET-019 入力配列を変更しない', () => {
    const dets = [det('person', 0.9), det('dog', 0.9), det('person', 0.1)];
    const snapshot = [...dets];
    const r = filterTargets(dets, new Set(['person']), 0.5);
    expect(dets).toHaveLength(3);
    expect(dets).toEqual(snapshot);
    dets.forEach((d, i) => expect(d).toBe(snapshot[i]));
    expect(r).not.toBe(dets);
  });
});

describe('toPixelRect', () => {
  it('UT-DET-020 整数ピクセルに乗る座標', () => {
    expect(toPixelRect([0.25, 0.25, 0.5, 0.5], 640, 640)).toEqual({ sx: 160, sy: 160, sw: 160, sh: 160 });
  });

  it('UT-DET-021 小数座標は floor / ceil で外側に広げる', () => {
    expect(toPixelRect([0.25, 0.25, 0.5, 0.5], 10, 10)).toEqual({ sx: 2, sy: 2, sw: 3, sh: 3 });
    const b = toPixelRect([0.25, 0.25, 0.55, 0.55], 10, 10);
    expect(b.sw).toBe(4);
    expect(b.sh).toBe(4);
  });

  it('UT-DET-022 幅・高さ 0 のボックスは最小 1px', () => {
    expect(toPixelRect([0.5, 0.5, 0.5, 0.5], 10, 10)).toEqual({ sx: 5, sy: 5, sw: 1, sh: 1 });
  });

  it('UT-DET-023 右下端でも画像外にはみ出さない', () => {
    expect(toPixelRect([1, 1, 1, 1], 10, 10)).toEqual({ sx: 9, sy: 9, sw: 1, sh: 1 });
  });

  it('UT-DET-024 範囲外の座標は画像全体に収まる', () => {
    expect(toPixelRect([-0.5, -0.5, 1.5, 1.5], 20, 10)).toEqual({ sx: 0, sy: 0, sw: 20, sh: 10 });
  });

  it('UT-DET-025 反転した座標を正規化する', () => {
    expect(toPixelRect([0.75, 0.75, 0.25, 0.25], 100, 100)).toEqual({ sx: 25, sy: 25, sw: 50, sh: 50 });
  });

  it('UT-DET-026 縦横が異なる画像サイズ', () => {
    expect(toPixelRect([0.25, 0.5, 0.75, 1], 1280, 720)).toEqual({ sx: 320, sy: 360, sw: 640, sh: 360 });
  });

  it('UT-DET-027 1x1 画像', () => {
    expect(toPixelRect([0, 0, 1, 1], 1, 1)).toEqual({ sx: 0, sy: 0, sw: 1, sh: 1 });
  });
});

describe('inferenceSize', () => {
  it.each<[number, number, number, number]>([
    [1280, 720, 640, 360],
    [1920, 1080, 640, 360],
    [800, 600, 640, 480],
  ])('UT-DET-028 横長の推論サイズ %dx%d', (w, h, width, height) => {
    expect(inferenceSize(w, h)).toEqual({ width, height });
  });

  it('UT-DET-029 縦長の推論サイズ', () => {
    expect(inferenceSize(720, 1280)).toEqual({ width: 360, height: 640 });
  });

  it('UT-DET-030 長辺がすでに 640', () => {
    expect(inferenceSize(640, 480)).toEqual({ width: 640, height: 480 });
    expect(inferenceSize(480, 640)).toEqual({ width: 480, height: 640 });
  });

  it('UT-DET-031 短辺の四捨五入', () => {
    expect(inferenceSize(1000, 999)).toEqual({ width: 640, height: 639 });
  });

  it('UT-DET-032 短辺が極小でも最小 1', () => {
    const r = inferenceSize(10000, 1);
    expect(r).toEqual({ width: 640, height: 1 });
    expect(r.width).toBeGreaterThanOrEqual(1);
    expect(r.height).toBeGreaterThanOrEqual(1);
  });

  it.each<[number, number]>([
    [0, 0],
    [0, 720],
    [1280, 0],
    [NaN, 720],
    [1280, NaN],
    [-1, 720],
  ])('UT-DET-033 無効な寸法は 640x480 (%d, %d)', (w, h) => {
    expect(inferenceSize(w, h)).toEqual({ width: 640, height: 480 });
  });

  it('UT-DET-034 小さい映像は 640 に拡大される', () => {
    expect(inferenceSize(320, 320)).toEqual({ width: 640, height: 640 });
    expect(inferenceSize(160, 120)).toEqual({ width: 640, height: 480 });
  });
});
