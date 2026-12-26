// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { buildZip } from '../../src/lib/zip';
import { GALLERY_LIMIT } from '../../src/constants';
import type { GalleryItem } from '../../src/types';

const item = (id: string, fileName: string, bytes: ArrayLike<number>, capturedAt = 1_700_000_000_000): GalleryItem => ({
  id,
  blob: new Blob([Uint8Array.from(bytes)]),
  objectUrl: 'blob:test/' + id,
  label: 'person',
  confidence: 0.9,
  capturedAt,
  fileName,
  width: 10,
  height: 10,
});

const unzip = async (blob: Blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()));

describe('buildZip', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('UT-ZIP-001 1 件の ZIP を作り中身が一致', async () => {
    const files = await unzip(await buildZip([item('1', 'a.jpg', [1, 2, 3, 4])]));
    expect(Object.keys(files)).toEqual(['a.jpg']);
    expect(Array.from(files['a.jpg'])).toEqual([1, 2, 3, 4]);
  });

  it('UT-ZIP-002 複数件でファイル名・バイト列が一致', async () => {
    const files = await unzip(
      await buildZip([item('1', 'a.jpg', [1]), item('2', 'b.jpg', [2, 2]), item('3', 'c.jpg', [3, 3, 3])])
    );
    expect(new Set(Object.keys(files))).toEqual(new Set(['a.jpg', 'b.jpg', 'c.jpg']));
    expect(Array.from(files['a.jpg'])).toEqual([1]);
    expect(Array.from(files['b.jpg'])).toEqual([2, 2]);
    expect(Array.from(files['c.jpg'])).toEqual([3, 3, 3]);
  });

  it('UT-ZIP-003 並び順がギャラリー（入力）順', async () => {
    const files = await unzip(
      await buildZip([item('1', 'c.jpg', [1]), item('2', 'a.jpg', [2]), item('3', 'b.jpg', [3])])
    );
    expect(Object.keys(files)).toEqual(['c.jpg', 'a.jpg', 'b.jpg']);
  });

  it('UT-ZIP-004 Blob の MIME タイプが application/zip', async () => {
    const blob = await buildZip([item('1', 'a.jpg', [1, 2])]);
    expect(blob.type).toBe('application/zip');
    expect(blob.size).toBeGreaterThan(0);
    const head = new Uint8Array(await blob.arrayBuffer()).slice(0, 4);
    expect(Array.from(head)).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it('UT-ZIP-005 名前が重複する場合に _2 が付き全件が格納される', async () => {
    const files = await unzip(
      await buildZip([item('1', 'a.jpg', [1]), item('2', 'a.jpg', [2]), item('3', 'a.jpg', [3])])
    );
    expect(Object.keys(files)).toEqual(['a.jpg', 'a_2.jpg', 'a_3.jpg']);
    expect(Array.from(files['a.jpg'])).toEqual([1]);
    expect(Array.from(files['a_2.jpg'])).toEqual([2]);
    expect(Array.from(files['a_3.jpg'])).toEqual([3]);
  });

  it('UT-ZIP-006 圧縮されない（store）', async () => {
    const blob = await buildZip([item('1', 'z.bin', new Uint8Array(10_000))]);
    expect(blob.size).toBeGreaterThanOrEqual(10_000);
    const files = await unzip(blob);
    expect(files['z.bin']).toHaveLength(10_000);
    expect(Array.from(files['z.bin']).every(v => v === 0)).toBe(true);
  });

  it('UT-ZIP-007 items が空なら Error', async () => {
    await expect(buildZip([])).rejects.toThrow('No images to zip');
  });

  it('UT-ZIP-008 0 バイトの Blob を含む', async () => {
    const blob = await buildZip([item('1', 'empty.jpg', []), item('2', 'a.jpg', [1])]);
    const files = await unzip(blob);
    expect(files['empty.jpg']).toHaveLength(0);
    expect(Array.from(files['a.jpg'])).toEqual([1]);
  });

  it('UT-ZIP-009 上限相当の 200 件', async () => {
    expect(GALLERY_LIMIT).toBe(200);
    const items = Array.from({ length: GALLERY_LIMIT }, (_, i) =>
      item(String(i), `img-${String(i).padStart(3, '0')}.jpg`, new Uint8Array(16).fill(i % 256))
    );
    const files = await unzip(await buildZip(items));
    const keys = Object.keys(files);
    expect(keys).toHaveLength(200);
    expect(keys).toEqual(items.map(i => i.fileName));
    items.forEach((it, i) => {
      expect(Array.from(files[it.fileName])).toEqual(new Array(16).fill(i % 256));
    });
  });

  it('UT-ZIP-010 Blob 読み込み失敗時に reject が伝播する', async () => {
    const bad = {
      ...item('2', 'b.jpg', [2]),
      blob: { arrayBuffer: () => Promise.reject(new Error('boom')) } as unknown as Blob,
    };
    await expect(buildZip([item('1', 'a.jpg', [1]), bad])).rejects.toThrow('boom');
  });

  it('UT-ZIP-011 入力 items を変更しない', async () => {
    const items = Object.freeze([
      Object.freeze(item('1', 'a.jpg', [1])),
      Object.freeze(item('2', 'a.jpg', [2])),
    ]);
    await expect(buildZip(items)).resolves.toBeInstanceOf(Blob);
    expect(items.map(i => i.fileName)).toEqual(['a.jpg', 'a.jpg']);
  });

  it('UT-ZIP-012 更新日時がローカル時刻で格納される（日付またぎ）', async () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    const capturedAt = Date.UTC(2026, 11, 26, 21, 30, 12); // 2026-12-27 06:30:12 JST
    expect(new Date(capturedAt).getTimezoneOffset()).toBe(-540);
    const blob = await buildZip([item('1', 'a.jpg', [1], capturedAt)]);
    // DOS date/time of the first local file header.
    const view = new DataView(await blob.arrayBuffer());
    const time = view.getUint16(10, true);
    const date = view.getUint16(12, true);
    expect([(date >> 9) + 1980, (date >> 5) & 15, date & 31]).toEqual([2026, 12, 27]);
    expect([time >> 11, (time >> 5) & 63, (time & 31) * 2]).toEqual([6, 30, 12]);
  });
});
