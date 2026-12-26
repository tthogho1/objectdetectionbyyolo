// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { initSync } from '../../pkg/yolo_wasm';
import { buildZip } from '../../src/lib/zip';
import { logger } from '../../src/lib/logger';
import type { GalleryItem } from '../../src/types';

// Load the real WASM from disk: fetch() of the .wasm URL fails in vitest, which
// would silently select the fflate fallback. Requires web/pkg to be built.
vi.mock('../../src/lib/wasm', () => ({
  ensureWasmReady: async () => {
    initSync({ module: readFileSync(new URL('../../pkg/yolo_wasm_bg.wasm', import.meta.url)) });
  },
}));

const originalTz = process.env.TZ;

/** Decode the DOS date/time of the first local file header. */
async function firstEntryTime(blob: Blob): Promise<number[]> {
  const view = new DataView(await blob.arrayBuffer());
  const time = view.getUint16(10, true);
  const date = view.getUint16(12, true);
  return [(date >> 9) + 1980, (date >> 5) & 15, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2];
}

describe('buildZip (WASM)', () => {
  beforeAll(() => {
    process.env.TZ = 'Asia/Tokyo';
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('UT-ZIP-012 更新日時がローカル時刻で格納される（日付またぎ）', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const capturedAt = Date.UTC(2026, 11, 26, 21, 30, 12); // 2026-12-27 06:30:12 JST
    expect(new Date(capturedAt).getTimezoneOffset()).toBe(-540);
    const item: GalleryItem = {
      id: '1',
      blob: new Blob([Uint8Array.from([1, 2, 3])]),
      objectUrl: 'blob:test/1',
      label: 'person',
      confidence: 0.9,
      capturedAt,
      fileName: 'a.jpg',
      width: 10,
      height: 10,
    };

    expect(await firstEntryTime(await buildZip([item]))).toEqual([2026, 12, 27, 6, 30, 12]);
    expect(warn).not.toHaveBeenCalled(); // the WASM path ran, not the fallback
  });
});
