import { JPEG_QUALITY } from '../constants';
import type { Bbox } from '../types';
import { toPixelRect } from './detection';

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

/** Cut `bbox` out of the full-resolution frame and encode it as JPEG. */
export async function cropToJpeg(src: ImageBitmap, bbox: Bbox): Promise<CropResult> {
  const { sx, sy, sw, sh } = toPixelRect(bbox, src.width, src.height);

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
