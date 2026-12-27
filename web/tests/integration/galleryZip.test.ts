// @vitest-environment node
// Integration test: IT-GAL-017 Names in the ZIP when file names are duplicated (data passed from blob → buildZip → unzipSync)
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
  fileName: 'a.jpg', // all 3 have the same file name
  width: 1,
  height: 1,
});

describe('Duplicate file names in the ZIP', () => {
  it('IT-GAL-017 3 items with the same fileName are stored as a.jpg / a_2.jpg / a_3.jpg without being overwritten', async () => {
    const items = [item('1', [0xff, 0xd8, 1]), item('2', [0xff, 0xd8, 2, 2]), item('3', [0xff, 0xd8, 3, 3, 3])];
    const blob = await buildZip(items); // items are in display order (newest first)
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));

    expect(Object.keys(files).sort()).toEqual(['a.jpg', 'a_2.jpg', 'a_3.jpg']);
    expect(Array.from(files['a.jpg'])).toEqual([0xff, 0xd8, 1]);
    expect(Array.from(files['a_2.jpg'])).toEqual([0xff, 0xd8, 2, 2]);
    expect(Array.from(files['a_3.jpg'])).toEqual([0xff, 0xd8, 3, 3, 3]);
  });
});
