// @vitest-environment node
// 結合テスト: IT-GAL-017 ファイル名重複時の ZIP 内の名前（blob → buildZip → unzipSync のデータ受け渡し）
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildZip } from '../../src/lib/zip';
import type { GalleryItem } from '../../src/types';

const item = (id: string, bytes: number[]): GalleryItem => ({
  id,
  blob: new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }),
  objectUrl: `blob:${id}`,
  label: 'a',
  confidence: 0.9,
  capturedAt: Date.UTC(2026, 11, 4),
  fileName: 'a.jpg', // 3件とも同一ファイル名
  width: 1,
  height: 1,
});

describe('ZIP のファイル名重複', () => {
  it('IT-GAL-017 同一 fileName の3件が a.jpg / a_2.jpg / a_3.jpg として上書きされずに入る', async () => {
    const items = [item('1', [0xff, 0xd8, 1]), item('2', [0xff, 0xd8, 2, 2]), item('3', [0xff, 0xd8, 3, 3, 3])];
    const blob = await buildZip(items); // items は表示順（新しい順）
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));

    expect(Object.keys(files).sort()).toEqual(['a.jpg', 'a_2.jpg', 'a_3.jpg']);
    expect(Array.from(files['a.jpg'])).toEqual([0xff, 0xd8, 1]);
    expect(Array.from(files['a_2.jpg'])).toEqual([0xff, 0xd8, 2, 2]);
    expect(Array.from(files['a_3.jpg'])).toEqual([0xff, 0xd8, 3, 3, 3]);
  });
});
