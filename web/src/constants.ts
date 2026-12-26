import type { FacingMode, ModelId } from './types';

export const MODELS: Record<ModelId, { label: string; path: string }> = {
  v8n: { label: 'YOLOv8n', path: '/yolov8n.safetensors' },
  '11n': { label: 'YOLO11n', path: '/yolo11n.safetensors' },
};
export const DEFAULT_MODEL: ModelId = '11n';

/** Long side (px) of the downscaled frame sent to the worker. */
export const INFERENCE_LONG_SIDE = 640;

export const CAMERA_IDEAL_WIDTH = 1280;
export const CAMERA_IDEAL_HEIGHT = 720;
export const DEFAULT_FACING_MODE: FacingMode = 'environment';

/** THRESHOLD_MIN matches the fixed conf threshold (0.25) inside the WASM. */
export const THRESHOLD_MIN = 0.25;
export const THRESHOLD_MAX = 0.95;
export const THRESHOLD_STEP = 0.05;
export const THRESHOLD_DEFAULT = 0.5;

export const TRACK_IOU_THRESHOLD = 0.3;
export const TRACK_MAX_MISSED = 15;

export const GALLERY_LIMIT = 200;
export const JPEG_QUALITY = 0.92;

export const FPS_WINDOW_MS = 1000;
export const DETECT_ERROR_LIMIT = 30;
export const DOWNLOAD_REVOKE_DELAY_MS = 1000;
export const TRANSIENT_MESSAGE_MS = 5000;

/** Keep in sync with the media query in App.css. */
export const LAYOUT_BREAKPOINT_PX = 900;
