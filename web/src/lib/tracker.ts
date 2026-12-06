import { TRACK_IOU_THRESHOLD, TRACK_MAX_MISSED } from '../constants';
import type { Bbox, Detection } from '../types';
import { iou } from './detection';
import { logger } from './logger';
import { ensureWasmReady } from './wasm';
import { Tracker as WasmTracker } from '../../pkg/yolo_wasm';

interface Track {
  trackId: number;
  label: string;
  bbox: Bbox;
  missedFrames: number;
}

/**
 * Minimal IoU tracker (detailed design ACT-01).
 * `update` returns the detections that started a new track, i.e. objects that newly appeared.
 *
 * Runs a pure-JS implementation until the WASM module (which hosts the same
 * algorithm natively, see rust/src/tracker.rs) finishes loading, then swaps
 * to the WASM-backed tracker at the next `reset()` call -- a point where
 * state is cleared anyway, so the swap is always consistent.
 */
export class Tracker {
  private tracks: Track[] = [];
  private nextTrackId = 1;
  private readonly iouThreshold: number;
  private readonly maxMissed: number;
  private wasmTracker: WasmTracker | null = null;
  private pendingSwap = false;

  constructor(opts?: { iouThreshold?: number; maxMissed?: number }) {
    this.iouThreshold = opts?.iouThreshold ?? TRACK_IOU_THRESHOLD;
    this.maxMissed = opts?.maxMissed ?? TRACK_MAX_MISSED;
    this.loadWasm();
  }

  private loadWasm(): void {
    void ensureWasmReady()
      .then(() => {
        if (this.tracks.length === 0) {
          this.wasmTracker = new WasmTracker(this.iouThreshold, this.maxMissed);
        } else {
          // Tracks are mid-flight; swap at the next reset() instead of
          // discarding in-progress state.
          this.pendingSwap = true;
        }
      })
      .catch(err => {
        logger.debug('Tracker WASM init failed, staying on JS fallback', { error: err });
      });
  }

  update(dets: readonly Detection[]): Detection[] {
    if (this.wasmTracker) {
      return this.wasmTracker.update(dets) as Detection[];
    }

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
    if (this.wasmTracker) {
      this.wasmTracker.prune(Array.from(labels));
      return;
    }
    this.tracks = this.tracks.filter(track => labels.has(track.label));
  }

  reset(): void {
    if (this.pendingSwap) {
      this.wasmTracker = new WasmTracker(this.iouThreshold, this.maxMissed);
      this.pendingSwap = false;
    }
    if (this.wasmTracker) {
      this.wasmTracker.reset();
    }
    this.tracks = [];
  }

  get size(): number {
    return this.wasmTracker ? this.wasmTracker.size : this.tracks.length;
  }
}
