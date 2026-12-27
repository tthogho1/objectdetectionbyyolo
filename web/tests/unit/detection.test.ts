import { describe, expect, it } from 'vitest';
import { clampBbox, filterTargets, inferenceSize, iou, toPixelRect } from '../../src/lib/detection';
import type { Bbox, Detection } from '../../src/types';

const det = (label: string, confidence: number, bbox: Bbox = [0, 0, 1, 1]): Detection => ({
  bbox,
  label,
  confidence,
});

describe('clampBbox', () => {
  it('UT-DET-001 values in range are returned unchanged', () => {
    expect(clampBbox([0.1, 0.2, 0.5, 0.9])).toEqual([0.1, 0.2, 0.5, 0.9]);
  });

  it('UT-DET-002 exactly 0 and 1 are returned unchanged', () => {
    expect(clampBbox([0, 0, 1, 1])).toEqual([0, 0, 1, 1]);
  });

  it.each<[Bbox, Bbox]>([
    [[-0.1, 0.2, 1.2, 0.9], [0, 0.2, 1, 0.9]],
    [[-5, -5, 5, 5], [0, 0, 1, 1]],
    [[1.5, 1.5, 2, 2], [1, 1, 1, 1]],
    [[-2, -1, -0.5, -0.1], [0, 0, 0, 0]],
  ])('UT-DET-003 clamps out-of-range values to 0 to 1 %j -> %j', (input, expected) => {
    expect(clampBbox(input)).toEqual(expected);
  });

  it.each<[string, Bbox, Bbox]>([
    ['only x reversed', [0.8, 0.1, 0.2, 0.9], [0.2, 0.1, 0.8, 0.9]],
    ['only y reversed', [0.1, 0.9, 0.5, 0.2], [0.1, 0.2, 0.5, 0.9]],
    ['both reversed', [0.8, 0.9, 0.2, 0.1], [0.2, 0.1, 0.8, 0.9]],
    ['reversed and out of range', [1.5, 0.9, -0.5, 0.1], [0, 0.1, 1, 0.9]],
  ])('UT-DET-004 swaps x1>x2 / y1>y2 (%s)', (_name, input, expected) => {
    expect(clampBbox(input)).toEqual(expected);
  });

  it.each<[Bbox, Bbox]>([
    [[NaN, 0.2, 0.5, 0.9], [0, 0.2, 0.5, 0.9]],
    [[0.1, 0.2, Infinity, 0.9], [0, 0.2, 0.1, 0.9]],
  ])('UT-DET-005 NaN / Infinity are treated as 0 %j', (input, expected) => {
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

  it('UT-DET-006 does not modify the input array', () => {
    const b: Bbox = [0.8, 0.9, 0.2, 0.1];
    const r = clampBbox(b);
    expect(b).toEqual([0.8, 0.9, 0.2, 0.1]);
    expect(r).not.toBe(b);
  });
});

describe('iou', () => {
  it('UT-DET-007 the IoU of identical boxes is 1', () => {
    const a: Bbox = [0.1, 0.2, 0.6, 0.8];
    expect(iou(a, [...a] as Bbox)).toBeCloseTo(1);
  });

  it('UT-DET-008 the IoU is 0 when there is no overlap', () => {
    expect(iou([0, 0, 0.25, 0.25], [0.5, 0.5, 1, 1])).toBe(0);
  });

  it('UT-DET-009 the IoU of boxes touching only at an edge is 0', () => {
    expect(iou([0, 0, 0.5, 1], [0.5, 0, 1, 1])).toBe(0);
  });

  it('UT-DET-010 partial overlap', () => {
    expect(iou([0, 0, 1, 1], [0.5, 0, 1.5, 1])).toBeCloseTo(1 / 3);
  });

  it('UT-DET-011 IoU with containment', () => {
    expect(iou([0, 0, 1, 1], [0, 0, 0.5, 0.5])).toBe(0.25);
  });

  it('UT-DET-012 a union of 0 gives 0', () => {
    const a: Bbox = [0.5, 0.5, 0.5, 0.5];
    const r = iou(a, [...a] as Bbox);
    expect(Number.isNaN(r)).toBe(false);
    expect(r).toBe(0);
  });

  it('UT-DET-013 does not depend on argument order', () => {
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
  it('UT-DET-014 confidence exactly at the threshold is kept', () => {
    const r = filterTargets([det('person', 0.5)], new Set(['person']), 0.5);
    expect(r).toHaveLength(1);
  });

  it('UT-DET-015 slightly below the threshold is excluded', () => {
    const dets = [det('person', 0.49), det('person', 0.5), det('person', 0.51)];
    const r = filterTargets(dets, new Set(['person']), 0.5);
    expect(r.map(d => d.confidence)).toEqual([0.5, 0.51]);
  });

  it('UT-DET-016 non-target labels are excluded', () => {
    const dets = [det('person', 0.9), det('dog', 0.9), det('cell phone', 0.9)];
    const r = filterTargets(dets, new Set(['person', 'cell phone']), 0.5);
    expect(r.map(d => d.label)).toEqual(['person', 'cell phone']);
  });

  it('UT-DET-017 keeps the input order', () => {
    const dets = [det('dog', 0.6), det('person', 0.9), det('dog', 0.7), det('person', 0.3)];
    const r = filterTargets(dets, new Set(['dog', 'person']), 0.5);
    expect(r).toEqual([dets[0], dets[1], dets[2]]);
  });

  it('UT-DET-018 empty input or empty targets give an empty array', () => {
    expect(filterTargets([], new Set(['person']), 0.5)).toEqual([]);
    expect(filterTargets([det('person', 0.9), det('dog', 0.9)], new Set(), 0.5)).toEqual([]);
  });

  it('UT-DET-019 does not modify the input array', () => {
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
  it('UT-DET-020 coordinates that fall on whole pixels', () => {
    expect(toPixelRect([0.25, 0.25, 0.5, 0.5], 640, 640)).toEqual({ sx: 160, sy: 160, sw: 160, sh: 160 });
  });

  it('UT-DET-021 fractional coordinates are expanded outward with floor / ceil', () => {
    expect(toPixelRect([0.25, 0.25, 0.5, 0.5], 10, 10)).toEqual({ sx: 2, sy: 2, sw: 3, sh: 3 });
    const b = toPixelRect([0.25, 0.25, 0.55, 0.55], 10, 10);
    expect(b.sw).toBe(4);
    expect(b.sh).toBe(4);
  });

  it('UT-DET-022 a box with width or height 0 becomes at least 1px', () => {
    expect(toPixelRect([0.5, 0.5, 0.5, 0.5], 10, 10)).toEqual({ sx: 5, sy: 5, sw: 1, sh: 1 });
  });

  it('UT-DET-023 does not go outside the image even at the bottom right', () => {
    expect(toPixelRect([1, 1, 1, 1], 10, 10)).toEqual({ sx: 9, sy: 9, sw: 1, sh: 1 });
  });

  it('UT-DET-024 out-of-range coordinates fit within the whole image', () => {
    expect(toPixelRect([-0.5, -0.5, 1.5, 1.5], 20, 10)).toEqual({ sx: 0, sy: 0, sw: 20, sh: 10 });
  });

  it('UT-DET-025 normalizes reversed coordinates', () => {
    expect(toPixelRect([0.75, 0.75, 0.25, 0.25], 100, 100)).toEqual({ sx: 25, sy: 25, sw: 50, sh: 50 });
  });

  it('UT-DET-026 image sizes with different width and height', () => {
    expect(toPixelRect([0.25, 0.5, 0.75, 1], 1280, 720)).toEqual({ sx: 320, sy: 360, sw: 640, sh: 360 });
  });

  it('UT-DET-027 1x1 image', () => {
    expect(toPixelRect([0, 0, 1, 1], 1, 1)).toEqual({ sx: 0, sy: 0, sw: 1, sh: 1 });
  });
});

describe('inferenceSize', () => {
  it.each<[number, number, number, number]>([
    [1280, 720, 640, 360],
    [1920, 1080, 640, 360],
    [800, 600, 640, 480],
  ])('UT-DET-028 inference size for landscape %dx%d', (w, h, width, height) => {
    expect(inferenceSize(w, h)).toEqual({ width, height });
  });

  it('UT-DET-029 inference size for portrait', () => {
    expect(inferenceSize(720, 1280)).toEqual({ width: 360, height: 640 });
  });

  it('UT-DET-030 long side is already 640', () => {
    expect(inferenceSize(640, 480)).toEqual({ width: 640, height: 480 });
    expect(inferenceSize(480, 640)).toEqual({ width: 480, height: 640 });
  });

  it('UT-DET-031 rounding of the short side', () => {
    expect(inferenceSize(1000, 999)).toEqual({ width: 640, height: 639 });
  });

  it('UT-DET-032 at least 1 even when the short side is tiny', () => {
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
  ])('UT-DET-033 invalid dimensions give 640x480 (%d, %d)', (w, h) => {
    expect(inferenceSize(w, h)).toEqual({ width: 640, height: 480 });
  });

  it('UT-DET-034 small video is enlarged to 640', () => {
    expect(inferenceSize(320, 320)).toEqual({ width: 640, height: 640 });
    expect(inferenceSize(160, 120)).toEqual({ width: 640, height: 480 });
  });
});
