/** [x1, y1, x2, y2], normalized 0-1 to the input image size. */
export type Bbox = [number, number, number, number];

/** Must stay in sync with `Detection` in rust/src/lib.rs. */
export interface Detection {
  bbox: Bbox;
  label: string; // COCO-80 class name
  confidence: number; // 0.0 - 1.0
}

// ---- Worker messages ----
export type DetectRequest = {
  type: 'detect';
  frameId?: number;
  imageData: Uint8Array;
  width: number;
  height: number;
};

/** Must stay in sync with `Model::load` in rust/src/yolo/mod.rs. */
export type ModelId = 'v8n' | '11n';

export type WorkerRequest = { type: 'init'; modelPath: string; modelType: ModelId } | DetectRequest;

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'detections'; frameId?: number; detections: Detection[]; inferenceMs?: number }
  | { type: 'error'; phase: 'init' | 'detect'; message: string; frameId?: number };

// ---- UI side ----
export type FacingMode = 'environment' | 'user';
export type WorkerStatus = 'loading' | 'ready' | 'error';
export type AutoCropStatus = 'loading' | 'stopped' | 'running' | 'limit' | 'error';
export type CameraErrorCode =
  | 'CAMERA_UNSUPPORTED'
  | 'CAMERA_DENIED'
  | 'CAMERA_NOT_FOUND'
  | 'CAMERA_IN_USE'
  | 'CAMERA_UNKNOWN';

export interface PendingFrame {
  frameId: number;
  capturedAt: number; // epoch ms
  bitmap: ImageBitmap | null; // only while auto-crop is ON
}

export interface GalleryItem {
  id: string;
  blob: Blob;
  objectUrl: string;
  label: string;
  confidence: number;
  capturedAt: number;
  fileName: string;
  width: number;
  height: number;
}

export interface AutoCropSettings {
  enabled: boolean;
  targetClasses: ReadonlySet<string>;
  threshold: number;
}
