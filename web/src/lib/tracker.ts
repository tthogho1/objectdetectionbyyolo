import { TRACK_IOU_THRESHOLD, TRACK_MAX_MISSED } from '../constants';
import type { Bbox, Detection } from '../types';
import { iou } from './detection';

interface Track {
  trackId: number;
  label: string;
  bbox: Bbox;
  missedFrames: number;
}

/**
 * Minimal IoU tracker (detailed design ACT-01).
 * `update` returns the detections that started a new track, i.e. objects that newly appeared.
 */
export class Tracker {
  private tracks: Track[] = [];
  private nextTrackId = 1;
  private readonly iouThreshold: number;
  private readonly maxMissed: number;

  constructor(opts?: { iouThreshold?: number; maxMissed?: number }) {
    this.iouThreshold = opts?.iouThreshold ?? TRACK_IOU_THRESHOLD;
    this.maxMissed = opts?.maxMissed ?? TRACK_MAX_MISSED;
  }

  update(dets: readonly Detection[]): Detection[] {
    const pairs: { t: number; d: number; score: number }[] = [];
    this.tracks.forEach((track, t) => {
      dets.forEach((det, d) => {
        if (det.label !== track.label) return;
        const score = iou(track.bbox, det.bbox);
        if (score >= this.iouThreshold) pairs.push({ t, d, score });
      });
    });
    pairs.sort((a, b) => b.score - a.score);

    const trackUsed = new Set<number>();
    const detUsed = new Set<number>();
    for (const { t, d } of pairs) {
      if (trackUsed.has(t) || detUsed.has(d)) continue;
      trackUsed.add(t);
      detUsed.add(d);
      this.tracks[t].bbox = dets[d].bbox;
      this.tracks[t].missedFrames = 0;
    }

    this.tracks.forEach((track, t) => {
      if (!trackUsed.has(t)) track.missedFrames += 1;
    });
    this.tracks = this.tracks.filter(track => track.missedFrames < this.maxMissed);

    const appeared: Detection[] = [];
    dets.forEach((det, d) => {
      if (detUsed.has(d)) return;
      this.tracks.push({ trackId: this.nextTrackId++, label: det.label, bbox: det.bbox, missedFrames: 0 });
      appeared.push(det);
    });
    return appeared;
  }

  /** Drop tracks whose class is no longer a target. */
  prune(labels: ReadonlySet<string>): void {
    this.tracks = this.tracks.filter(track => labels.has(track.label));
  }

  reset(): void {
    this.tracks = [];
  }

  get size(): number {
    return this.tracks.length;
  }
}
