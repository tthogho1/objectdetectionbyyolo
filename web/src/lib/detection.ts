import { INFERENCE_LONG_SIDE } from '../constants';
import type { Bbox, Detection } from '../types';

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Clamp each coordinate to [0, 1] and make sure x1 <= x2, y1 <= y2. */
export function clampBbox(b: Bbox): Bbox {
  const [a, b1, c, d] = b.map(clamp01);
  return [Math.min(a, c), Math.min(b1, d), Math.max(a, c), Math.max(b1, d)];
}

/** Intersection over union. Returns 0 when the union is empty. */
export function iou(a: Bbox, b: Bbox): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

/** Keep detections whose label is a target and whose confidence >= threshold. */
export function filterTargets(
  dets: readonly Detection[],
  targets: ReadonlySet<string>,
  threshold: number
): Detection[] {
  return dets.filter(d => targets.has(d.label) && d.confidence >= threshold);
}

export interface PixelRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

function axisToPixels(lo: number, hi: number, size: number): [number, number] {
  let start = Math.floor(lo * size);
  const len = Math.max(1, Math.ceil(hi * size) - start);
  if (start + len > size) start = Math.max(0, size - len);
  return [start, Math.min(len, size)];
}

/** Convert a normalized bbox to a pixel rect inside a w×h image (at least 1×1). */
export function toPixelRect(b: Bbox, w: number, h: number): PixelRect {
  const [x1, y1, x2, y2] = clampBbox(b);
  const [sx, sw] = axisToPixels(x1, x2, w);
  const [sy, sh] = axisToPixels(y1, y2, h);
  return { sx, sy, sw, sh };
}

/** Size of the inference canvas: long side INFERENCE_LONG_SIDE, same aspect ratio. */
export function inferenceSize(w: number, h: number): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: 640, height: 480 };
  const scale = INFERENCE_LONG_SIDE / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}
