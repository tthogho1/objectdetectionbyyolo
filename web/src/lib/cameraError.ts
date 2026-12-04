import type { CameraErrorCode } from '../types';

export function isCameraSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
}

/** Map a getUserMedia rejection to an error code (detailed design 2-4). */
export function classifyCameraError(e: unknown): CameraErrorCode {
  const name = typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'CAMERA_DENIED';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'CAMERA_NOT_FOUND';
    case 'NotReadableError':
    case 'AbortError':
      return 'CAMERA_IN_USE';
    default:
      return 'CAMERA_UNKNOWN';
  }
}
