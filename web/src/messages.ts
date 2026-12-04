import { GALLERY_LIMIT } from './constants';
import type { CameraErrorCode } from './types';

const images = (n: number) => (n === 1 ? '1 image' : `${n} images`);

export const MESSAGES = {
  I01: '🔒 All images are processed on your device and never uploaded.',
  I02: 'Loading model…',
  I03: 'Select at least one class to start auto-crop.',
  I04: 'Creating ZIP…',
  I05: 'No crops yet. Start auto-crop and point the camera at a target.',
  W01: `Gallery limit (${GALLERY_LIMIT}) reached. Auto-crop stopped. Download or delete images to continue.`,
  W02: 'Failed to crop an image. Continuing.',
  E01: 'Failed to load the model. Please reload the page.',
  E02: 'Camera is not supported in this browser. Try Upload Image instead.',
  E03: 'Camera access was denied. Allow camera access in your browser settings, or try Upload Image.',
  E04: 'No camera found. Try Upload Image instead.',
  E05: 'Could not start the camera. It may be in use by another app.',
  E06: 'Failed to create the ZIP. Try deleting some images or downloading them individually.',
  E07: 'Detection failed for this image. Please try another image.',
  C01: (n: number) => `Delete all ${images(n)}?`,
  C02: (n: number) => `Switching modes will discard ${images(n)} in the gallery. Continue?`,
} as const;

export const CAMERA_ERROR_MESSAGES: Record<CameraErrorCode, string> = {
  CAMERA_UNSUPPORTED: MESSAGES.E02,
  CAMERA_DENIED: MESSAGES.E03,
  CAMERA_NOT_FOUND: MESSAGES.E04,
  CAMERA_IN_USE: MESSAGES.E05,
  CAMERA_UNKNOWN: MESSAGES.E05,
};
