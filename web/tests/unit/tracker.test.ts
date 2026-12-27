import { describe, expect, it } from 'vitest';
import { Tracker } from '../../src/lib/tracker';
import type { Bbox, Detection } from '../../src/types';

const det = (label: string, bbox: Bbox, confidence = 0.9): Detection => ({ bbox, label, confidence });
const A: Bbox = [0, 0, 1, 1];
const none = (t: Tracker, n: number) => {
  for (let i = 0; i < n; i++) t.update([]);
};

describe('Tracker.update', () => {
  it('UT-TRK-001 all detections in the first frame are returned as new', () => {
    const t = new Tracker();
    const dets = [det('person', A), det('dog', [0, 0, 0.2, 0.2])];
    const r = t.update(dets);
    expect(r).toHaveLength(2);
    expect(r[0]).toBe(dets[0]);
    expect(r[1]).toBe(dets[1]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-002 the same object in the next frame is not new', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    expect(t.update([det('person', A)])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-003 a different label in the same place is a different object', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    const d = det('dog', A);
    const r = t.update([d]);
    expect(r).toEqual([d]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-004 IoU exactly at the threshold (set to 0.5) is the same object', () => {
    const t = new Tracker({ iouThreshold: 0.5 });
    t.update([det('person', [0, 0, 1, 1])]);
    expect(t.update([det('person', [0, 0, 0.5, 1])])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-005 slightly below the default threshold 0.3 (0.29) is new', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 1, 1])]);
    const d = det('person', [0, 0, 0.29, 1]);
    expect(t.update([d])).toEqual([d]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-006 slightly above the default threshold 0.3 (0.31) is the same object', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 1, 1])]);
    expect(t.update([det('person', [0, 0, 0.31, 1])])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-007 IoU slightly below the threshold (0.49 when set to 0.5) is new', () => {
    const t = new Tracker({ iouThreshold: 0.5 });
    t.update([det('person', [0, 0, 1, 1])]);
    const d = det('person', [0, 0, 0.49, 1]);
    expect(t.update([d])).toEqual([d]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-008 the track remains after 14 consecutive misses', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    none(t, 14);
    expect(t.size).toBe(1);
    expect(t.update([det('person', A)])).toEqual([]);
  });

  it('UT-TRK-009 the track disappears after 15 consecutive misses, and reappearance is new', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    none(t, 14);
    expect(t.size).toBe(1);
    t.update([]);
    expect(t.size).toBe(0);
    const d = det('person', A);
    expect(t.update([d])).toEqual([d]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-010 re-detection returns missed to 0', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    none(t, 10);
    t.update([det('person', A)]);
    none(t, 14);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-011 only one det is assigned to one track', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 1, 1])]);
    const high = det('person', [0, 0, 0.9, 1]);
    const low = det('person', [0, 0, 0.8, 1]);
    const r = t.update([high, low]);
    expect(r).toHaveLength(1);
    expect(r[0]).toBe(low);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-012 the det with the higher IoU is assigned first', () => {
    const mk = () => {
      const t = new Tracker();
      t.update([det('person', [0, 0, 1, 1])]);
      return t;
    };
    const lowA = det('person', [0, 0, 0.5, 1]);
    const highA = det('person', [0, 0, 0.9, 1]);
    const ra = mk().update([lowA, highA]);
    expect(ra).toHaveLength(1);
    expect(ra[0]).toBe(lowA);

    const highB = det('person', [0, 0, 0.9, 1]);
    const lowB = det('person', [0, 0, 0.5, 1]);
    const rb = mk().update([highB, lowB]);
    expect(rb).toHaveLength(1);
    expect(rb[0]).toBe(lowB);
  });

  it('UT-TRK-013 matching several tracks with several dets', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.4, 1]), det('person', [0.6, 0, 1, 1])]);
    expect(t.size).toBe(2);
    const dog = det('dog', [0.4, 0, 0.6, 1]);
    const r = t.update([det('person', [0.62, 0, 1, 1]), det('person', [0.01, 0, 0.41, 1]), dog]);
    expect(r).toEqual([dog]);
    expect(t.size).toBe(3);
  });

  it('UT-TRK-014 update with an empty array returns nothing and only advances missed', () => {
    const empty = new Tracker();
    expect(empty.update([])).toEqual([]);
    expect(empty.size).toBe(0);

    const t = new Tracker();
    t.update([det('person', A)]);
    expect(t.update([])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-015 a moving object is followed by its latest bbox', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.4, 1])]);
    for (const x of [0.1, 0.2, 0.3, 0.4, 0.5]) {
      expect(t.update([det('person', [x, 0, x + 0.4, 1])])).toEqual([]);
    }
    expect(t.size).toBe(1);
  });

  it('UT-TRK-016 new dets are returned in input order', () => {
    const t = new Tracker();
    const r = t.update([
      det('cat', [0, 0, 0.1, 0.1]),
      det('dog', [0.5, 0.5, 0.6, 0.6]),
      det('bird', [0.8, 0.8, 0.9, 0.9]),
    ]);
    expect(r.map(d => d.label)).toEqual(['cat', 'dog', 'bird']);
  });

  it('UT-TRK-017 does not modify the input array or dets', () => {
    const t = new Tracker();
    const make = () =>
      Object.freeze([Object.freeze(det('person', A)), Object.freeze(det('dog', [0, 0, 0.2, 0.2]))]);
    const dets = make();
    const snapshot = JSON.stringify(dets);
    expect(() => t.update(dets)).not.toThrow();
    expect(() => t.update(dets)).not.toThrow();
    expect(dets).toHaveLength(2);
    expect(JSON.stringify(dets)).toBe(snapshot);
  });
});

describe('Tracker constructor', () => {
  it.each<[string, () => Tracker]>([
    ['no arguments', () => new Tracker()],
    ['empty opts', () => new Tracker({})],
  ])('UT-TRK-018 defaults are iou 0.3 / maxMissed 15 (%s)', (_n, make) => {
    // Boundary of iou 0.3
    const t1 = make();
    t1.update([det('person', [0, 0, 1, 1])]);
    expect(t1.update([det('person', [0, 0, 0.29, 1])])).toHaveLength(1);
    const t2 = make();
    t2.update([det('person', [0, 0, 1, 1])]);
    expect(t2.update([det('person', [0, 0, 0.31, 1])])).toEqual([]);
    // Boundary of maxMissed 15
    const t3 = make();
    t3.update([det('person', A)]);
    none(t3, 14);
    expect(t3.size).toBe(1);
    t3.update([]);
    expect(t3.size).toBe(0);
  });

  it('UT-TRK-019 when a track is deleted if maxMissed is set (3)', () => {
    const t = new Tracker({ maxMissed: 3 });
    t.update([det('person', A)]);
    none(t, 2);
    expect(t.size).toBe(1);
    t.update([]);
    expect(t.size).toBe(0);
  });
});

describe('Tracker.prune', () => {
  it('UT-TRK-020 only tracks of non-target classes disappear', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.2, 0.2]), det('dog', [0.5, 0.5, 0.7, 0.7])]);
    expect(t.size).toBe(2);
    t.prune(new Set(['person']));
    expect(t.size).toBe(1);
    expect(t.update([det('person', [0, 0, 0.2, 0.2])])).toEqual([]);
  });

  it('UT-TRK-021 an empty set removes all tracks', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.2, 0.2]), det('dog', [0.5, 0.5, 0.7, 0.7])]);
    t.prune(new Set());
    expect(t.size).toBe(0);
  });

  it('UT-TRK-022 a set containing everything removes nothing', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.2, 0.2]), det('dog', [0.5, 0.5, 0.7, 0.7])]);
    t.prune(new Set(['person', 'dog', 'cat']));
    expect(t.size).toBe(2);
  });

  it('UT-TRK-023 a class removed by prune is new when it reappears', () => {
    const t = new Tracker();
    t.update([det('dog', A)]);
    t.prune(new Set(['person']));
    const d = det('dog', A);
    expect(t.update([d])).toEqual([d]);
  });
});

describe('Tracker.reset', () => {
  it('UT-TRK-024 reset removes all tracks, and the same object becomes new', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    t.reset();
    expect(t.size).toBe(0);
    const d = det('person', A);
    expect(t.update([d])).toEqual([d]);
  });

  it('UT-TRK-025 reset / prune with no tracks do nothing', () => {
    const t = new Tracker();
    expect(() => t.reset()).not.toThrow();
    expect(() => t.prune(new Set(['person']))).not.toThrow();
    expect(t.size).toBe(0);
  });
});

describe('Tracker.size', () => {
  it('UT-TRK-026 size reflects the number of tracks', () => {
    const t = new Tracker();
    expect(t.size).toBe(0);
    const keep1 = det('cat', [0, 0, 0.1, 0.1]);
    const keep2 = det('dog', [0.5, 0.5, 0.6, 0.6]);
    t.update([keep1, keep2, det('bird', [0.8, 0.8, 0.9, 0.9])]);
    expect(t.size).toBe(3);
    // bird is missed 15 times in a row while the other 2 keep being detected
    for (let i = 0; i < 15; i++) t.update([keep1, keep2]);
    expect(t.size).toBe(2);
    t.reset();
    expect(t.size).toBe(0);
  });
});
