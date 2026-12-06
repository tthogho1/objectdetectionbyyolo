import { crop_to_jpeg } from '../../pkg/yolo_wasm';
import { JPEG_QUALITY } from '../constants';
import { logger } from './logger';
import type { Bbox } from '../types';
import { toPixelRect } from './detection';
import { ensureWasmReady } from './wasm';

export interface CropResult {
  blob: Blob;
  width: number;
  height: number;
}

export class CropError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CropError';
  }
}

interface RawFrame {
  data: Uint8Array;
  width: number;
  height: number;
}

// Cache the full-frame RGBA extraction per ImageBitmap so that cropping
// multiple detections out of the same frame only reads pixels once.
const frameCache = new WeakMap<ImageBitmap, RawFrame>();

function extractRgba(src: ImageBitmap): RawFrame {
  const cached = frameCache.get(src);
  if (cached) return cached;

  let imageData: ImageData;
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(src.width, src.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new CropError('2d context unavailable');
    ctx.drawImage(src, 0, 0);
    imageData = ctx.getImageData(0, 0, src.width, src.height);
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = src.width;
    canvas.height = src.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new CropError('2d context unavailable');
    ctx.drawImage(src, 0, 0);
    imageData = ctx.getImageData(0, 0, src.width, src.height);
  }

  const frame: RawFrame = { data: new Uint8Array(imageData.data.buffer), width: src.width, height: src.height };
  frameCache.set(src, frame);
  return frame;
}

/** Cut `bbox` out of the full-resolution frame and encode it as JPEG via WASM. */
export async function cropToJpeg(src: ImageBitmap, bbox: Bbox): Promise<CropResult> {
  const { sw, sh } = toPixelRect(bbox, src.width, src.height);

  try {
    await ensureWasmReady();
    const { data, width, height } = extractRgba(src);
    const quality = Math.max(1, Math.min(100, Math.round(JPEG_QUALITY * 100)));
    const jpegBytes = crop_to_jpeg(data, width, height, Float32Array.from(bbox), quality);
    const blob = new Blob([jpegBytes.slice().buffer], { type: 'image/jpeg' });
    return { blob, width: sw, height: sh };
  } catch (err) {
    logger.warn('crop_to_jpeg (WASM) failed, falling back to canvas', { error: err });
  }

  const { sx, sy } = toPixelRect(bbox, src.width, src.height);

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(sw, sh);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new CropError('2d context unavailable');
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    return { blob, width: sw, height: sh };
  }

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CropError('2d context unavailable');
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  const blob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
  );
  if (!blob) throw new CropError('JPEG encoding failed');
  return { blob, width: sw, height: sh };
}
