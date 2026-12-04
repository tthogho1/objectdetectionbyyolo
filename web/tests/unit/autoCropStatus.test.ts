import { describe, expect, it } from 'vitest';
import { deriveAutoCropStatus } from '../../src/lib/autoCropStatus';
import type { AutoCropStatus, WorkerStatus } from '../../src/types';

interface In {
  workerStatus: WorkerStatus;
  cameraFailed: boolean;
  limitReached: boolean;
  enabled: boolean;
}
const base: In = { workerStatus: 'ready', cameraFailed: false, limitReached: false, enabled: false };
const derive = (o: Partial<In>) => deriveAutoCropStatus({ ...base, ...o });

describe('deriveAutoCropStatus', () => {
  it('UT-AST-001 workerStatus=error は error', () => {
    expect(derive({ workerStatus: 'error' })).toBe('error');
  });

  it('UT-AST-002 cameraFailed=true は error', () => {
    expect(derive({ cameraFailed: true })).toBe('error');
  });

  it('UT-AST-003 workerStatus=loading は loading', () => {
    expect(derive({ workerStatus: 'loading' })).toBe('loading');
  });

  it('UT-AST-004 limitReached=true は limit', () => {
    expect(derive({ limitReached: true })).toBe('limit');
  });

  it('UT-AST-005 enabled=true は running', () => {
    expect(derive({ enabled: true })).toBe('running');
  });

  it('UT-AST-006 すべて偽（ready・停止）は stopped', () => {
    expect(derive({})).toBe('stopped');
  });

  it.each<[WorkerStatus, boolean, boolean, boolean]>([
    ['error', true, true, true],
    ['error', false, true, true],
    ['error', false, false, true],
    ['loading', true, true, true],
    ['ready', true, true, true],
    ['ready', true, false, true],
  ])('UT-AST-007 error の優先 (%s, cam=%s, limit=%s, en=%s)', (workerStatus, cameraFailed, limitReached, enabled) => {
    expect(deriveAutoCropStatus({ workerStatus, cameraFailed, limitReached, enabled })).toBe('error');
  });

  it.each<[boolean, boolean]>([
    [true, true],
    [true, false],
    [false, true],
  ])('UT-AST-008 loading の優先 (limit=%s, en=%s)', (limitReached, enabled) => {
    expect(
      deriveAutoCropStatus({ workerStatus: 'loading', cameraFailed: false, limitReached, enabled })
    ).toBe('loading');
  });

  it('UT-AST-009 limit は running に優先', () => {
    expect(derive({ limitReached: true, enabled: true })).toBe('limit');
  });

  it('UT-AST-010 全 24 通りの網羅', () => {
    // 設計書 5-2 の表から独立に書き起こした期待値関数
    const expected = (w: WorkerStatus, cam: boolean, lim: boolean, en: boolean): AutoCropStatus => {
      if (w === 'error' || cam) return 'error';
      if (w === 'loading') return 'loading';
      if (lim) return 'limit';
      if (en) return 'running';
      return 'stopped';
    };
    const counts: Record<string, number> = {};
    let total = 0;
    for (const w of ['loading', 'ready', 'error'] as WorkerStatus[]) {
      for (const cam of [false, true]) {
        for (const lim of [false, true]) {
          for (const en of [false, true]) {
            const actual = deriveAutoCropStatus({
              workerStatus: w,
              cameraFailed: cam,
              limitReached: lim,
              enabled: en,
            });
            expect(actual, `${w}/${cam}/${lim}/${en}`).toBe(expected(w, cam, lim, en));
            counts[actual] = (counts[actual] ?? 0) + 1;
            total++;
          }
        }
      }
    }
    expect(total).toBe(24);
    expect(counts).toEqual({ error: 16, loading: 4, limit: 2, running: 1, stopped: 1 });
  });

  it('UT-AST-011 カメラ障害と上限が同時でも error', () => {
    expect(derive({ cameraFailed: true, limitReached: true })).toBe('error');
    expect(derive({ cameraFailed: false, limitReached: true })).toBe('limit');
  });
});
