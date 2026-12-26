import { zipSync, type Zippable } from 'fflate';
import type { GalleryItem } from '../types';
import { dedupeFileNames } from './fileName';

/** Bundle gallery images into an uncompressed (store) ZIP, in gallery order. */
export async function buildZip(items: readonly GalleryItem[]): Promise<Blob> {
  if (items.length === 0) throw new Error('No images to zip');
  const names = dedupeFileNames(items.map(i => i.fileName));
  const buffers = await Promise.all(items.map(i => i.blob.arrayBuffer()));

  const files: Zippable = {};
  items.forEach((item, k) => {
    files[names[k]] = [new Uint8Array(buffers[k]), { level: 0, mtime: new Date(item.capturedAt) }];
  });
  const data = zipSync(files, { level: 0 });
  return new Blob([data], { type: 'application/zip' });
}

