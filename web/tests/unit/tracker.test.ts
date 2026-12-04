import { describe, expect, it } from 'vitest';
import { Tracker } from '../../src/lib/tracker';
import type { Bbox, Detection } from '../../src/types';

const det = (label: string, bbox: Bbox, confidence = 0.9): Detection => ({ bbox, label, confidence });
const A: Bbox = [0, 0, 1, 1];
const none = (t: Tracker, n: number) => {
  for (let i = 0; i < n; i++) t.update([]);
};

describe('Tracker.update', () => {
  it('UT-TRK-001 初回の検出はすべて新規として返る', () => {
    const t = new Tracker();
    const dets = [det('person', A), det('dog', [0, 0, 0.2, 0.2])];
    const r = t.update(dets);
    expect(r).toHaveLength(2);
    expect(r[0]).toBe(dets[0]);
    expect(r[1]).toBe(dets[1]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-002 同じ物体が次フレームも映れば新規にならない', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    expect(t.update([det('person', A)])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-003 ラベルが違えば同位置でも別物体', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    const d = det('dog', A);
    const r = t.update([d]);
    expect(r).toEqual([d]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-004 IoU がしきい値ちょうど（0.5 指定）は同一物体', () => {
    const t = new Tracker({ iouThreshold: 0.5 });
    t.update([det('person', [0, 0, 1, 1])]);
    expect(t.update([det('person', [0, 0, 0.5, 1])])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-005 既定しきい値 0.3 のわずか下（0.29）は新規', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 1, 1])]);
    const d = det('person', [0, 0, 0.29, 1]);
    expect(t.update([d])).toEqual([d]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-006 既定しきい値 0.3 のわずか上（0.31）は同一物体', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 1, 1])]);
    expect(t.update([det('person', [0, 0, 0.31, 1])])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-007 IoU がしきい値のわずか下（0.5 指定で 0.49）は新規', () => {
    const t = new Tracker({ iouThreshold: 0.5 });
    t.update([det('person', [0, 0, 1, 1])]);
    const d = det('person', [0, 0, 0.49, 1]);
    expect(t.update([d])).toEqual([d]);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-008 連続未検出 14 回では track が残る', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    none(t, 14);
    expect(t.size).toBe(1);
    expect(t.update([det('person', A)])).toEqual([]);
  });

  it('UT-TRK-009 連続未検出 15 回で track が消え再出現は新規', () => {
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

  it('UT-TRK-010 再検出で missed が 0 に戻る', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    none(t, 10);
    t.update([det('person', A)]);
    none(t, 14);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-011 1 つの track に割り当てられる det は 1 つだけ', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 1, 1])]);
    const high = det('person', [0, 0, 0.9, 1]);
    const low = det('person', [0, 0, 0.8, 1]);
    const r = t.update([high, low]);
    expect(r).toHaveLength(1);
    expect(r[0]).toBe(low);
    expect(t.size).toBe(2);
  });

  it('UT-TRK-012 IoU が高い方の det が優先して割り当てられる', () => {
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

  it('UT-TRK-013 複数 track・複数 det の対応付け', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.4, 1]), det('person', [0.6, 0, 1, 1])]);
    expect(t.size).toBe(2);
    const dog = det('dog', [0.4, 0, 0.6, 1]);
    const r = t.update([det('person', [0.62, 0, 1, 1]), det('person', [0.01, 0, 0.41, 1]), dog]);
    expect(r).toEqual([dog]);
    expect(t.size).toBe(3);
  });

  it('UT-TRK-014 空配列の update は何も返さず missed だけ進む', () => {
    const empty = new Tracker();
    expect(empty.update([])).toEqual([]);
    expect(empty.size).toBe(0);

    const t = new Tracker();
    t.update([det('person', A)]);
    expect(t.update([])).toEqual([]);
    expect(t.size).toBe(1);
  });

  it('UT-TRK-015 移動する物体は直近 bbox に追従する', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.4, 1])]);
    for (const x of [0.1, 0.2, 0.3, 0.4, 0.5]) {
      expect(t.update([det('person', [x, 0, x + 0.4, 1])])).toEqual([]);
    }
    expect(t.size).toBe(1);
  });

  it('UT-TRK-016 新規 det は入力順で返る', () => {
    const t = new Tracker();
    const r = t.update([
      det('cat', [0, 0, 0.1, 0.1]),
      det('dog', [0.5, 0.5, 0.6, 0.6]),
      det('bird', [0.8, 0.8, 0.9, 0.9]),
    ]);
    expect(r.map(d => d.label)).toEqual(['cat', 'dog', 'bird']);
  });

  it('UT-TRK-017 入力配列と det を変更しない', () => {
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
    ['引数なし', () => new Tracker()],
    ['空の opts', () => new Tracker({})],
  ])('UT-TRK-018 既定値は iou 0.3 / maxMissed 15 (%s)', (_n, make) => {
    // iou 0.3 の境界
    const t1 = make();
    t1.update([det('person', [0, 0, 1, 1])]);
    expect(t1.update([det('person', [0, 0, 0.29, 1])])).toHaveLength(1);
    const t2 = make();
    t2.update([det('person', [0, 0, 1, 1])]);
    expect(t2.update([det('person', [0, 0, 0.31, 1])])).toEqual([]);
    // maxMissed 15 の境界
    const t3 = make();
    t3.update([det('person', A)]);
    none(t3, 14);
    expect(t3.size).toBe(1);
    t3.update([]);
    expect(t3.size).toBe(0);
  });

  it('UT-TRK-019 maxMissed を指定（3）した場合の削除タイミング', () => {
    const t = new Tracker({ maxMissed: 3 });
    t.update([det('person', A)]);
    none(t, 2);
    expect(t.size).toBe(1);
    t.update([]);
    expect(t.size).toBe(0);
  });
});

describe('Tracker.prune', () => {
  it('UT-TRK-020 対象外クラスの track だけ消える', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.2, 0.2]), det('dog', [0.5, 0.5, 0.7, 0.7])]);
    expect(t.size).toBe(2);
    t.prune(new Set(['person']));
    expect(t.size).toBe(1);
    expect(t.update([det('person', [0, 0, 0.2, 0.2])])).toEqual([]);
  });

  it('UT-TRK-021 空集合なら全 track が消える', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.2, 0.2]), det('dog', [0.5, 0.5, 0.7, 0.7])]);
    t.prune(new Set());
    expect(t.size).toBe(0);
  });

  it('UT-TRK-022 すべて含む集合なら何も消えない', () => {
    const t = new Tracker();
    t.update([det('person', [0, 0, 0.2, 0.2]), det('dog', [0.5, 0.5, 0.7, 0.7])]);
    t.prune(new Set(['person', 'dog', 'cat']));
    expect(t.size).toBe(2);
  });

  it('UT-TRK-023 prune で消えたクラスは再出現時に新規になる', () => {
    const t = new Tracker();
    t.update([det('dog', A)]);
    t.prune(new Set(['person']));
    const d = det('dog', A);
    expect(t.update([d])).toEqual([d]);
  });
});

describe('Tracker.reset', () => {
  it('UT-TRK-024 reset で全 track が消え同じ物体が新規になる', () => {
    const t = new Tracker();
    t.update([det('person', A)]);
    t.reset();
    expect(t.size).toBe(0);
    const d = det('person', A);
    expect(t.update([d])).toEqual([d]);
  });

  it('UT-TRK-025 track がない状態の reset / prune は何も起こさない', () => {
    const t = new Tracker();
    expect(() => t.reset()).not.toThrow();
    expect(() => t.prune(new Set(['person']))).not.toThrow();
    expect(t.size).toBe(0);
  });
});

describe('Tracker.size', () => {
  it('UT-TRK-026 size が track 数を反映する', () => {
    const t = new Tracker();
    expect(t.size).toBe(0);
    const keep1 = det('cat', [0, 0, 0.1, 0.1]);
    const keep2 = det('dog', [0.5, 0.5, 0.6, 0.6]);
    t.update([keep1, keep2, det('bird', [0.8, 0.8, 0.9, 0.9])]);
    expect(t.size).toBe(3);
    // bird は 15 回連続で未検出にし、他の 2 つは検出し続ける
    for (let i = 0; i < 15; i++) t.update([keep1, keep2]);
    expect(t.size).toBe(2);
    t.reset();
    expect(t.size).toBe(0);
  });
});
