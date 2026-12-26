import { zipSync, type Zippable } from 'fflate';
import { build_zip } from '../../pkg/yolo_wasm';
import type { GalleryItem } from '../types';
import { dedupeFileNames } from './fileName';
import { ensureWasmReady } from './wasm';
import { logger } from './logger';

/**
 * Shift epoch ms so that reading it as UTC gives the local date and time.
 * ZIP timestamps have no time zone and are read as local time, but the WASM side has no zone data.
 */
function toLocalWallClockMs(epochMs: number): number {
  return epochMs - new Date(epochMs).getTimezoneOffset() * 60_000;
}

/** Bundle gallery images into an uncompressed (store) ZIP, in gallery order. */
export async function buildZip(items: readonly GalleryItem[]): Promise<Blob> {
  if (items.length === 0) throw new Error('No images to zip');
  const names = dedupeFileNames(items.map(i => i.fileName));
  const buffers = await Promise.all(items.map(i => i.blob.arrayBuffer()));

  try {
    await ensureWasmReady();
    const lengths = Uint32Array.from(buffers.map(b => b.byteLength));
    const mtimes = Float64Array.from(items.map(i => toLocalWallClockMs(i.capturedAt)));
    const data = new Uint8Array(buffers.reduce((n, b) => n + b.byteLength, 0));
    let offset = 0;
    for (const b of buffers) {
      data.set(new Uint8Array(b), offset);
      offset += b.byteLength;
    }
    const zipBytes = build_zip(names, data, lengths, mtimes);
    return new Blob([zipBytes.slice().buffer], { type: 'application/zip' });
  } catch (err) {
    logger.warn('build_zip (WASM) failed, falling back to fflate', { error: err });
  }

  const files: Zippable = {};
  items.forEach((item, k) => {
    files[names[k]] = [new Uint8Array(buffers[k]), { level: 0, mtime: new Date(item.capturedAt) }];
  });
  const data = zipSync(files, { level: 0 });
  return new Blob([data], { type: 'application/zip' });
}

