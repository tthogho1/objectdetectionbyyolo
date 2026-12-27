# Detailed design: automatic cropping of objects detected by the camera

- Created: 2026-12-04
- Target: objectdetectionbyyolo (YOLOv8n / YOLO11n × Rust/Candle → WebAssembly × React)
- Input: `docs/specs/requirements-definition.md` (approved), `docs/specs/basic-design.md` (approved)
- Status: Approved (2026-12-05)
- Updated: 2026-12-05, reflects the implementation (`changes/20261205-auto-crop/`)
- Updated: 2026-12-26, reflects the addition of YOLO11n and model switching (`changes/20261226-yolo11-model-switch/`)

> There is no server API or DB, so `docs/specs/api/openapi.yaml` is not created. "API" here means the messages between the main thread and the Worker and the function interfaces of the TS modules.
> See 2-6 for the structure of the Rust/WASM inference code (added with model switching).

---

## 1. Processing sequences

### 1-1. Sequence diagrams

#### SEQ-01: Model initialization (E-01)

```mermaid
sequenceDiagram
  participant CM as CameraMode
  participant HW as useDetectorWorker
  participant W as worker.ts
  participant Wasm as WASM(lib.rs)
  participant Host as Static hosting

  CM->>HW: mount / model changed (status = 'loading')
  HW->>W: new Worker(worker.ts, {type: 'module'})
  HW->>W: postMessage({type: 'init', modelPath: MODELS[model].path, modelType: model})
  W->>Wasm: initWasm()
  W->>Wasm: init(modelPath, modelType)
  Wasm->>Host: fetch(modelPath)
  alt success
    Wasm-->>W: Ok
    W-->>HW: {type: 'ready'}
    HW->>CM: status = 'ready' → start the frame loop (SEQ-02)
  else fetch or load failed
    Wasm-->>W: Err(JsValue)
    W-->>HW: {type: 'error', phase: 'init', message}
    HW->>CM: status = 'error' → show MSG-E01
  end
  Note over CM,HW: worker.terminate() on unmount and when the model changes
```

#### SEQ-02: Frame loop and auto-crop (E-02 / M-03 / M-04 / M-06)

```mermaid
sequenceDiagram
  participant FL as useFrameLoop
  participant V as video
  participant W as worker.ts
  participant AC as handleResult (CameraMode)
  participant TR as Tracker
  participant CR as cropToJpeg
  participant G as useGallery

  FL->>FL: frameId = nextFrameId++, capturedAt = Date.now()
  alt auto-crop ON
    FL->>V: createImageBitmap(video) (full resolution)
    FL->>FL: draw bitmap scaled down onto the inference canvas
  else OFF
    FL->>FL: draw video scaled down onto the inference canvas (no bitmap)
  end
  FL->>FL: getImageData → inFlight = {frameId, bitmap, capturedAt}
  FL->>W: {type: 'detect', frameId, imageData, width, height} (transfer)
  W-->>FL: {type: 'detections', frameId, detections}
  FL->>AC: onResult(detections, inFlight)
  AC->>AC: setDetections (update the boxes)
  opt bitmap present and auto-crop ON
    AC->>TR: update(filterTargets(detections, targets, threshold))
    TR-->>AC: newDetections
    AC->>AC: truncate to remaining slots = GALLERY_LIMIT − count − crops in progress
    par for each new object (asynchronous, the loop does not wait)
      AC->>CR: cropToJpeg(bitmap, bbox)
      CR-->>AC: {blob, width, height}
      AC->>G: add(GalleryItem)
    end
    AC->>AC: bitmap.close() after all crops finish
  end
  opt bitmap present and nothing to crop
    AC->>AC: bitmap.close()
  end
  FL->>FL: requestAnimationFrame(sendFrame) (next frame)
```

#### SEQ-03: Continuing after a detection error

```mermaid
sequenceDiagram
  participant FL as useFrameLoop
  participant W as worker.ts
  FL->>W: {type: 'detect', frameId}
  W-->>FL: {type: 'error', phase: 'detect', frameId, message}
  FL->>FL: logger.warn, inFlight.bitmap?.close(), inFlight = null
  FL->>FL: requestAnimationFrame(sendFrame) (the loop does not stop)
```

#### SEQ-04: Camera start and switching (M-08)

```mermaid
sequenceDiagram
  participant UI as AutoCropPanel
  participant CS as useCameraStream
  participant MD as navigator.mediaDevices
  participant V as video
  participant CM as CameraMode

  CS->>CS: generation++ (invalidates older requests)
  CS->>MD: getUserMedia({video: {facingMode: {ideal}, width: {ideal: 1280}, height: {ideal: 720}}, audio: false})
  alt success
    MD-->>CS: stream
    alt generation is old
      CS->>CS: stop() all tracks of the stream (discard)
    else latest
      CS->>V: srcObject = stream
      CS->>MD: enumerateDevices()
      CS->>CS: canSwitch = number of videoinput ≥ 2
    end
  else failure
    CS->>CS: error = classifyCameraError(e)
    CS->>CM: stop auto-crop, show MSG-E02 to E05
  end
  UI->>CS: switchCamera()
  CS->>CS: stop() all tracks of the current stream
  CS->>CS: flip facingMode → run the start sequence above
  CS->>CM: onStreamChanged() → tracker.reset()
```

#### SEQ-05: Start/stop auto-crop (M-02 / F-11)

```mermaid
sequenceDiagram
  participant UI as AutoCropPanel
  participant CM as CameraMode
  participant TR as Tracker
  UI->>CM: start button
  CM->>CM: check canStart (ready, camera OK, targets ≥ 1, count < limit)
  CM->>TR: reset()
  CM->>CM: enabled = true, limitNotice = false
  UI->>CM: stop button
  CM->>CM: enabled = false (crops in progress finish and are added to the gallery)
  Note over CM: if count ≥ GALLERY_LIMIT after adding to the gallery, enabled = false, limitNotice = true (MSG-W01)
```

#### SEQ-06: Gallery deletion and download (M-06 / M-07)

```mermaid
sequenceDiagram
  participant GC as CropGallery
  participant G as useGallery
  participant Z as buildZip
  participant D as triggerDownload

  GC->>G: remove(id)
  G->>G: URL.revokeObjectURL(item.objectUrl) → remove from the list
  GC->>GC: window.confirm(MSG-C01)
  alt OK
    GC->>G: clear() → release all objectUrls
  end
  GC->>D: triggerDownload(item.objectUrl, item.fileName) (individual)
  GC->>GC: zipping = true (button disabled, MSG-I04)
  GC->>Z: buildZip(items)
  alt success
    Z-->>GC: Blob(application/zip)
    GC->>D: triggerDownload(blob, buildZipName(new Date()))
  else failure
    GC->>GC: show MSG-E06 (the gallery is kept)
  end
  GC->>GC: zipping = false
```

#### SEQ-07: Mode switching and the leave warning (DLG-02 / DLG-03)

```mermaid
sequenceDiagram
  participant App
  participant CM as CameraMode
  participant BU as useBeforeUnload
  CM->>App: onGalleryCountChange(items.length)
  CM->>BU: useBeforeUnload(items.length > 0)
  BU->>BU: register beforeunload on window only while true (calls preventDefault and sets returnValue)
  App->>App: Upload Image button
  alt mode = camera and galleryCount > 0
    App->>App: window.confirm(MSG-C02)
    alt cancel
      App->>App: do nothing
    end
  end
  App->>App: setMode('image') → CameraMode unmounts (cleanup)
```

### 1-2. Activity diagrams

#### ACT-01: `Tracker.update` (new-appearance check)

```mermaid
flowchart TD
  S(["update(dets)"]) --> P[Build candidate pairs:<br/>track × det with the same label and IoU ≥ TRACK_IOU_THRESHOLD]
  P --> Sort[Sort by IoU, descending]
  Sort --> Loop{Any unprocessed pairs?}
  Loop -->|Yes| Used{Is the track or det<br/>already assigned?}
  Used -->|Yes| Loop
  Used -->|No| Assign[Assign:<br/>track.bbox = det.bbox, missedFrames = 0]
  Assign --> Loop
  Loop -->|No| Miss[Unassigned tracks:<br/>missedFrames++]
  Miss --> Del[Remove tracks with missedFrames ≥ TRACK_MAX_MISSED]
  Del --> New[Unassigned dets:<br/>create a new track with missedFrames = 0]
  New --> R([Return the array of dets that created a new track])
```

#### ACT-02: Handling detection results, `handleResult`

```mermaid
flowchart TD
  S([detections received]) --> M{Does frameId match inFlight?}
  M -->|No| Warn["logger.warn and ignore (inFlight and the next frame request stay as they are)"]
  M -->|Yes| Ov[setDetections: show boxes]
  Ov --> B{bitmap present and enabled?}
  B -->|No| C1[close bitmap if present] --> Next
  B -->|Yes| F[filterTargets]
  F --> T[tracker.update → newDets]
  T --> L[Truncate newDets to the remaining slots]
  L --> E{Is newDets empty?}
  E -->|Yes| C1
  E -->|No| Crop[cropToJpeg for each det, asynchronous<br/>pendingCrops += n]
  Crop --> Next([Request the next frame])
  Crop -.->|Promise.allSettled done| Done["bitmap.close(), pendingCrops −= n<br/>gallery.add for successes, logger.warn for failures"]
  Done -.-> Lim{count ≥ GALLERY_LIMIT?}
  Lim -.->|Yes| Stop[enabled = false, limitNotice = true]
```

---

## 2. Class design

Built from React function components, custom hooks and pure function modules. `Tracker` is the only class (`class` syntax).

### 2-1. Class diagram

```mermaid
classDiagram
  direction LR
  class App {
    -mode: Mode
    -galleryCount: number
    +handleModeChange(next: Mode) void
  }
  class CameraMode {
    +onGalleryCountChange(count: number) void
    +onSwitchToImage() void
    -settings: AutoCropSettings
    -limitNotice: boolean
    -handleResult(dets, frame) void
  }
  class CameraView {
    +videoRef
    +aspectRatio: number
  }
  class BoundingBoxOverlay {
    +detections: Detection[]
    +isHighlighted(d) boolean
  }
  class AutoCropPanel {
    +status: AutoCropStatus
    +fps: number
    +canStart: boolean
    +onToggle() void
    +onSwitchCamera() void
  }
  class ClassSelector {
    +selected: ReadonlySet~string~
    +onChange(next: Set~string~) void
  }
  class CropGallery {
    +items: GalleryItem[]
    +onRemove(id) void
    +onClear() void
  }
  class GalleryCard {
    +item: GalleryItem
  }
  class ModelSelector {
    +model: ModelId
    +inferenceMs: number|null
  }
  class useDetectorWorker {
    <<hook>>
    +status: WorkerStatus
    +detect(req) void
    +handlersRef: DetectorHandlers
  }
  class useCameraStream {
    <<hook>>
    +facingMode: FacingMode
    +canSwitch: boolean
    +error: CameraErrorCode | null
    +switchCamera() void
  }
  class useFrameLoop {
    <<hook>>
    +fps: number
  }
  class useGallery {
    <<hook>>
    +items: GalleryItem[]
    +count() number
    +add(item) void
    +remove(id) void
    +clear() void
  }
  class useBeforeUnload {
    <<hook>>
  }
  class Tracker {
    -tracks: Track[]
    -nextTrackId: number
    +update(dets: Detection[]) Detection[]
    +reset() void
    +prune(labels: ReadonlySet~string~) void
  }
  class detection_ts {
    <<module>>
    +iou(a, b) number
    +clampBbox(b) Bbox
    +filterTargets(dets, targets, threshold) Detection[]
    +toPixelRect(b, w, h) PixelRect
    +inferenceSize(w, h) Size
  }
  class crop_ts {
    <<module>>
    +cropToJpeg(src, bbox) Promise~CropResult~
  }
  class fileName_ts {
    <<module>>
    +buildFileName(label, date, conf) string
    +buildZipName(date) string
    +dedupeFileNames(names) string[]
  }
  class zip_ts {
    <<module>>
    +buildZip(items) Promise~Blob~
  }
  class download_ts {
    <<module>>
    +triggerDownload(src, name) void
  }
  class worker_ts {
    <<worker>>
    +onmessage(WorkerRequest) void
  }

  App --> CameraMode
  App --> ImageDetector
  App --> ModelSelector
  ImageDetector ..> useDetectorWorker
  CameraMode --> CameraView
  CameraMode --> BoundingBoxOverlay
  CameraMode --> AutoCropPanel
  AutoCropPanel --> ClassSelector
  CameraMode --> CropGallery
  CropGallery --> GalleryCard
  CameraMode ..> useDetectorWorker
  CameraMode ..> useCameraStream
  CameraMode ..> useFrameLoop
  CameraMode ..> useGallery
  CameraMode ..> useBeforeUnload
  CameraMode ..> Tracker
  CameraMode ..> crop_ts
  CameraMode ..> fileName_ts
  Tracker ..> detection_ts
  crop_ts ..> detection_ts
  CropGallery ..> zip_ts
  CropGallery ..> download_ts
  zip_ts ..> fileName_ts
  useDetectorWorker ..> worker_ts : postMessage
  useFrameLoop ..> useDetectorWorker
  useFrameLoop ..> detection_ts
```

### 2-2. Classes and modules

| Name | Location | Responsibility | Main dependencies | New / changed |
| --- | --- | --- | --- | --- |
| App | `web/src/App.tsx` | Mode switching, header (privacy notice M-10), DLG-03 (decided from the gallery count reported by CameraMode) | CameraMode, ImageDetector, ModelSelector, BoundingBoxOverlay, DetectionCrops | Change |
| ModelSelector | `web/src/components/ModelSelector.tsx` | Model selection and inference time display (F-12). App holds the selected model | constants | New |
| CameraMode | `web/src/components/CameraMode.tsx` | Container for SCR-01. Combines the hooks and holds the auto-crop settings, state and `handleResult` | The hooks below, Tracker, crop, fileName | New (replaces `Camera.tsx`) |
| CameraView | `web/src/components/CameraView.tsx` | `<video>` and the inference `<canvas>` (hidden). The container follows the video's aspect ratio | — | New |
| BoundingBoxOverlay | `web/src/components/BoundingBoxOverlay.tsx` | Draws the boxes. Boxes for which `isHighlighted` is true get the highlight color | — | Moved from `App.tsx` and changed |
| AutoCropPanel | `web/src/components/AutoCropPanel.tsx` | Status, FPS, start/stop, switch camera, threshold, ClassSelector | ClassSelector | New |
| ClassSelector | `web/src/components/ClassSelector.tsx` | Search, checklist, select all / clear | `COCO_CLASSES` | New |
| CropGallery | `web/src/components/CropGallery.tsx` | Count, ZIP, delete all (DLG-01), card list, ZIP error display. Holds the UI state `zipping` / `zipError` (exception in 3-1) | GalleryCard, zip, download | New |
| GalleryCard | `web/src/components/GalleryCard.tsx` | Thumbnail, label, time, individual download, delete | download, time | New |
| StatusBanner | `web/src/components/StatusBanner.tsx` | Strip for information, warnings and errors (text comes from messages) | messages | New |
| useDetectorWorker | `web/src/hooks/useDetectorWorker.ts` | Creates, initializes and terminates the Worker; tracks its status and dispatches messages | worker.ts | New |
| useCameraStream | `web/src/hooks/useCameraStream.ts` | Gets, switches and stops the stream; classifies errors; counts cameras | cameraError | New |
| useFrameLoop | `web/src/hooks/useFrameLoop.ts` | Assigns frameIds, keeps the bitmap, scales down for inference, sends one frame at a time, measures FPS | useDetectorWorker, detection | New |
| useGallery | `web/src/hooks/useGallery.ts` | Gallery reducer (add/remove/clear) and release of Object URLs | — | New |
| useBeforeUnload | `web/src/hooks/useBeforeUnload.ts` | Conditional registration of `beforeunload` | — | New |
| Tracker | `web/src/lib/tracker.ts` | Simple IoU-based tracking (ACT-01) | detection | New |
| detection | `web/src/lib/detection.ts` | IoU, clamping, filtering, coordinate conversion, inference size calculation | — | New |
| crop | `web/src/lib/crop.ts` | Cropping and JPEG encoding | detection | New |
| fileName | `web/src/lib/fileName.ts` | Generates file names and avoids duplicates | — | New |
| zip | `web/src/lib/zip.ts` | Creates a ZIP (store) with fflate | fflate, fileName | New |
| download | `web/src/lib/download.ts` | Downloads through `<a download>` | — | New |
| cameraError | `web/src/lib/cameraError.ts` | Converts `getUserMedia` exceptions to error codes | — | New |
| logger | `web/src/lib/logger.ts` | Console output with levels (3-3) | — | New |
| time | `web/src/lib/time.ts` | `pad` (zero padding) and `formatClock` (HH:mm:ss). Shared by fileName and GalleryCard | — | New (added in review) |
| autoCropStatus | `web/src/lib/autoCropStatus.ts` | `deriveAutoCropStatus` (pure function that derives AutoCropStatus in the priority order of 5-2) | — | New (added in review) |
| cocoClasses | `web/src/lib/cocoClasses.ts` | `COCO_CLASSES` (same order and spelling as Rust `yolo/image_ops.rs`) | — | New |
| constants | `web/src/constants.ts` | Parameters (5-1) | — | New |
| messages | `web/src/messages.ts` | Display messages (5-3) | — | New |
| vite-env | `web/src/vite-env.d.ts` | Types for `import.meta.env` (`vite/client`) | — | New |
| types | `web/src/types.ts` | `Detection`, Worker message types, `GalleryItem` and others | — | Change |
| worker | `web/src/worker.ts` | Passes frameId through, `error` responses | web/pkg/yolo_wasm | Change |
| ImageDetector | `web/src/ImageDetector.tsx` | Existing. On `error`, clears `busy` and shows MSG-E01 for phase=init or MSG-E07 for detect. The error is cleared on a successful detection and when a new file is selected. Uses `useDetectorWorker` for the Worker. After a model switch, re-detects the displayed image once the model is ready. Tags each request with a frameId and, if another image is selected during detection, ignores responses for the previous image. `children` (BoundingBoxOverlay) is laid over the image inside `.image-frame` | useDetectorWorker | Changed (minor) |
| DetectionCrops | `web/src/DetectionCrops.tsx` | Unchanged | — | None |
| Camera | `web/src/Camera.tsx` | **Deleted** (split into CameraMode / CameraView / useFrameLoop) | — | Deleted |

### 2-3. Type definitions (`web/src/types.ts`)

```ts
export type Bbox = [number, number, number, number]; // x1,y1,x2,y2 (normalized 0-1)

export interface Detection {            // must match Detection in Rust lib.rs (unchanged)
  bbox: Bbox;
  label: string;
  confidence: number;
}

// ---- Worker messages ----
export type ModelId = 'v8n' | '11n'; // must match Model::load in Rust

export type WorkerRequest =
  | { type: 'init'; modelPath: string; modelType: ModelId }
  | { type: 'detect'; frameId?: number; imageData: Uint8Array; width: number; height: number };

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'detections'; frameId?: number; detections: Detection[]; inferenceMs?: number }
  | { type: 'error'; phase: 'init' | 'detect'; message: string; frameId?: number };

// ---- UI side ----
export type FacingMode = 'environment' | 'user';
export type WorkerStatus = 'loading' | 'ready' | 'error';
export type AutoCropStatus = 'loading' | 'stopped' | 'running' | 'limit' | 'error';
export type CameraErrorCode =
  | 'CAMERA_UNSUPPORTED' | 'CAMERA_DENIED' | 'CAMERA_NOT_FOUND' | 'CAMERA_IN_USE' | 'CAMERA_UNKNOWN';

export interface PendingFrame {
  frameId: number;
  capturedAt: number;          // epoch ms
  bitmap: ImageBitmap | null;  // only while auto-crop is ON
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
```

### 2-4. Specifications of the main functions and hooks

#### `lib/detection.ts`

| Function | Signature | Specification |
| --- | --- | --- |
| `clampBbox` | `(b: Bbox) => Bbox` | Clamps each value to [0,1]. Swaps them if x1>x2 / y1>y2 |
| `iou` | `(a: Bbox, b: Bbox) => number` | Intersection area / union area. 0 if the union is 0 |
| `filterTargets` | `(dets: Detection[], targets: ReadonlySet<string>, threshold: number) => Detection[]` | Keeps only items where `targets.has(label) && confidence >= threshold`. Order is preserved |
| `toPixelRect` | `(b: Bbox, w: number, h: number) => { sx: number; sy: number; sw: number; sh: number }` | After `clampBbox`: `sx = floor(x1*w)`, `sy = floor(y1*h)`, `sw = max(1, ceil(x2*w) − sx)`, `sh = max(1, ceil(y2*h) − sy)`. Kept within `sx+sw ≤ w` (sx is moved back if it would overflow) |
| `inferenceSize` | `(w: number, h: number) => { width: number; height: number }` | Sets the long side to `INFERENCE_LONG_SIDE` (640) and rounds the short side to keep the ratio (minimum 1). `{640, 480}` if w or h is 0 |

#### `lib/tracker.ts`

```ts
export class Tracker {
  constructor(opts?: { iouThreshold?: number; maxMissed?: number }); // defaults: TRACK_IOU_THRESHOLD / TRACK_MAX_MISSED
  update(dets: Detection[]): Detection[]; // ACT-01. Returns newly appeared dets in input order
  prune(labels: ReadonlySet<string>): void; // removes tracks whose class is not in labels (when target classes change)
  reset(): void;
  get size(): number;                      // for tests
}
```

- Assignment is greedy (descending IoU). At most one det per track
- `update([])` only increments `missedFrames` on every track and returns an empty array
- Complexity O(T×D log(T×D)). T and D are expected to be a few dozen at most

#### `lib/crop.ts`

```ts
export interface CropResult { blob: Blob; width: number; height: number }
export async function cropToJpeg(src: ImageBitmap, bbox: Bbox): Promise<CropResult>;
```

- `toPixelRect(bbox, src.width, src.height)` determines the crop area
- If `typeof OffscreenCanvas !== 'undefined'`: `OffscreenCanvas(sw, sh)` → `drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh)` → `convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })`
- Otherwise: `document.createElement('canvas')` → `toBlob(cb, 'image/jpeg', JPEG_QUALITY)` wrapped in a Promise
- Throws `CropError` if `getContext('2d')` or the Blob is null

#### `lib/fileName.ts`

| Function | Specification | Example |
| --- | --- | --- |
| `formatTimestamp(d: Date, withMs: boolean)` | `YYYYMMDD-HHmmss` in local time (plus `-SSS` if withMs). Every part is zero-padded | `20261204-153012-123` |
| `buildFileName(label, d, confidence)` | `` `${label.trim().replace(/\s+/g, '-')}_${formatTimestamp(d, true)}_${Math.round(confidence*100)}.jpg` `` | `cell-phone_20261204-153012-123_87.jpg` |
| `buildZipName(d)` | `` `crops_${formatTimestamp(d, false)}.zip` `` | `crops_20261204-153012.zip` |
| `dedupeFileNames(names: string[])` | Adds `_2`, `_3`… before the extension from the second occurrence of a name on. If the result also collides, the number keeps increasing until it is unique | `a.jpg, a.jpg` → `a.jpg, a_2.jpg` |

#### `lib/zip.ts`

```ts
export async function buildZip(items: readonly GalleryItem[]): Promise<Blob>;
```

- `names = dedupeFileNames(items.map(i => i.fileName))`
- `const bufs = await Promise.all(items.map(i => i.blob.arrayBuffer()))`
- `zipSync({ [names[k]]: [new Uint8Array(bufs[k]), { level: 0, mtime: new Date(items[k].capturedAt) }] … }, { level: 0 })`
- Returns `new Blob([u8], { type: 'application/zip' })`. Throws `Error` if `items` is empty (already disabled in the UI)
- The order is the gallery's display order (newest first)

#### `lib/download.ts`

```ts
export function triggerDownload(src: Blob | string, fileName: string): void;
```

- If `src` is a Blob, calls `URL.createObjectURL` and then `revokeObjectURL` `DOWNLOAD_REVOKE_DELAY_MS` (1000ms) after the click. Strings (existing Object URLs) are not released
- Temporarily adds `<a href download>` to `document.body` and removes it after `click()`

#### `lib/cameraError.ts`

```ts
export function classifyCameraError(e: unknown): CameraErrorCode;
```

| Input | Return value |
| --- | --- |
| `navigator.mediaDevices?.getUserMedia` is undefined (non-secure context etc.). The caller checks this and uses the code directly | `CAMERA_UNSUPPORTED` |
| `DOMException.name` is `NotAllowedError` / `SecurityError` | `CAMERA_DENIED` |
| `NotFoundError` / `OverconstrainedError` | `CAMERA_NOT_FOUND` |
| `NotReadableError` / `AbortError` | `CAMERA_IN_USE` |
| Other | `CAMERA_UNKNOWN` |

#### `hooks/useDetectorWorker.ts`

```ts
export interface DetectorHandlers {
  onDetections?: (frameId: number | undefined, dets: Detection[]) => void;
  onDetectError?: (frameId: number | undefined, message: string) => void;
}
export interface DetectorOptions {
  model: ModelId;
  errorLimit?: number; // defaults to DETECT_ERROR_LIMIT
  onInferenceTime?: (ms: number) => void;
}
export function useDetectorWorker(options: DetectorOptions): {
  status: WorkerStatus;
  detect(req: DetectRequest): void; // sends with the buffer transferred
  handlersRef: React.MutableRefObject<DetectorHandlers>;
};
```

- Creates the Worker and sends `init` on mount. `terminate()` on unmount
- When `model` changes, the Worker is terminated and recreated. This frees the previous model's WASM memory and keeps responses still in progress from arriving
- The status is held together with the model it belongs to. It reads `loading` from the very first render after a switch, so `detect` is never sent to a Worker that is not ready
- The text shown on screen is derived from the status, so no error string is returned (details go to the logger)
- The hook counts consecutive detection failures (`error` phase=detect) and sets status=error at `errorLimit` (default `DETECT_ERROR_LIMIT`). Receiving `detections` resets the count to 0. ImageDetector uses no limit, so a failure on one image is not treated as a model failure
- Handlers are held in a ref so that changing them does not recreate the Worker (avoids the problem in the existing `ImageDetector`)

#### `hooks/useCameraStream.ts`

```ts
export function useCameraStream(videoRef: React.RefObject<HTMLVideoElement>, onStreamChanged: () => void): {
  facingMode: FacingMode;
  canSwitch: boolean;
  error: CameraErrorCode | null;
  videoSize: { width: number; height: number } | null; // videoWidth/Height after loadedmetadata
  switchCamera(): void;
};
```

- As in SEQ-04. A `generation` counter (ref) discards older requests
- `switchCamera` does nothing while starting (request pending)
- On unmount, `stop()`s all tracks and sets `video.srcObject = null`

#### `hooks/useFrameLoop.ts`

```ts
export function useFrameLoop(params: {
  videoRef: React.RefObject<HTMLVideoElement>;
  canvasRef: React.RefObject<HTMLCanvasElement>;
  worker: ReturnType<typeof useDetectorWorker>;
  captureBitmapRef: React.MutableRefObject<boolean>; // latest value of auto-crop ON
  onResult: (dets: Detection[], frame: PendingFrame) => void; // ownership of frame.bitmap moves to onResult
}): { fps: number };
```

- Starts the loop when `worker.status === 'ready'`. On unmount, calls `cancelAnimationFrame` and `inFlight.bitmap?.close()`
- `sendFrame` (async):
  1. If `video.readyState < HAVE_ENOUGH_DATA` or `videoWidth === 0`, retries with rAF
  2. `{width, height} = inferenceSize(video.videoWidth, video.videoHeight)`. Resizes the canvas if its size differs
  3. If `captureBitmapRef.current`: `bitmap = await createImageBitmap(video)`, `ctx.drawImage(bitmap, 0, 0, width, height)`. Otherwise `ctx.drawImage(video, …)`
  4. `getImageData` → `inFlight = { frameId, capturedAt, bitmap }` → `worker.detect({ frameId, … })`
  5. On an exception (`createImageBitmap` failing etc.), calls logger.warn, closes the bitmap and retries with rAF
- The frameId counter is held in a ref so that numbers never repeat across effect re-runs (including StrictMode)
- `onDetections`: if `frameId !== inFlight?.frameId`, the response is stale, so it warns and **does nothing** (neither `inFlight` nor the next frame request changes; requesting the next frame here would start a second loop). If it matches, sets `inFlight = null` and then calls `onResult(dets, frame)` (ownership of the bitmap moves to onResult; closed on an exception), then `sendFrame` through rAF
- `onDetectError`: runs SEQ-03 only if the frameId matches (mismatches are ignored in the same way)
- FPS: counts responses and updates every `FPS_WINDOW_MS` (1000ms) with `setFps(count * 1000 / elapsed ms)` (the state is updated once a second)

#### `hooks/useGallery.ts`

```ts
type GalleryAction =
  | { type: 'add'; item: GalleryItem }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

// the add action is { type: 'add'; item: GalleryItem; limit: number } (limit is required)
export function galleryReducer(state: readonly GalleryItem[], action: GalleryAction): GalleryItem[]; // pure function (tested)
export function useGallery(limit = GALLERY_LIMIT): {
  items: GalleryItem[];
  count(): number; // returns the count synchronously (including additions not rendered yet)
  add(item: GalleryItem): boolean; // at the limit or after unmount, releases objectUrl without adding and returns false
  remove(id: string): void;
  clear(): void;
};
```

- `add` inserts at the front (newest first). **Only the reducer checks the limit** (it returns the same state if `state.length >= limit`). `useGallery.add` learns of the rejection from the unchanged state and releases the Object URL
- The authoritative list is held in a ref, and the state is a copy of it (so that `handleResult` reads the correct count when an asynchronous crop finishes)
- Object URLs are released (a side effect) outside the reducer: in `add` / `remove` / `clear` and in the cleanup on unmount

#### `hooks/useBeforeUnload.ts`

```ts
export function useBeforeUnload(enabled: boolean): void;
```

#### `components/CameraMode.tsx` (specification of `handleResult`)

- State held: `detections`, `settings` (enabled / targetClasses / threshold), `limitNotice`, `cropError`
- refs: `tracker = useRef(new Tracker())`, `settingsRef` (latest settings), `pendingCropsRef` (number of crops in progress), `captureBitmapRef` (= settings.enabled)
- `handleResult(dets, frame)`: as in ACT-02
  - Remaining slots = `GALLERY_LIMIT − items.length − pendingCropsRef.current`. If 0 or less, nothing is cropped and the bitmap is closed
  - GalleryItem for each crop: `id = crypto.randomUUID()`, `fileName = buildFileName(label, new Date(frame.capturedAt), confidence)`, `objectUrl = URL.createObjectURL(blob)`
  - Environments without `crypto.randomUUID` (non-secure contexts) are not considered, because the camera does not work there anyway
- `canStart = worker.status === 'ready' && !camera.error && targetClasses.size > 0 && items.length < GALLERY_LIMIT`
- When `targetClasses` changes, calls `tracker.prune(targetClasses)`
- When `items.length` changes, calls `onGalleryCountChange(items.length)` and `useBeforeUnload(items.length > 0)`
- `isHighlighted(d) = settings.targetClasses.has(d.label) && d.confidence >= settings.threshold`
- The displayed status comes from `deriveAutoCropStatus({ workerStatus, cameraFailed, limitReached, enabled })`
- `tracker.update` registers every new appearance as a track. Those beyond the remaining slots and those whose crop failed are not captured again while they stay in view (allowed by requirement 4-3 (1))
- Avoiding re-renders: if detections were empty both last time and this time, `setDetections` returns the previous array so nothing re-renders. AutoCropPanel, ClassSelector, CropGallery and GalleryCard use `React.memo`, and the callbacks passed to them (onToggle / onSelectedChange / onThresholdChange) keep a stable reference with `useCallback`

### 2-5. Structure of the screen components

```
App
├─ header: title / privacy notice (MSG-I01) / mode switch
├─ [mode=camera] CameraMode
│   ├─ StatusBanner (model loading, camera error, limit, crop/ZIP error)
│   ├─ .camera-layout
│   │   ├─ .camera-wrapper (style: --ar = videoWidth/videoHeight)
│   │   │   ├─ CameraView (video: object-fit contain / canvas: display none)
│   │   │   └─ BoundingBoxOverlay (with highlighting)
│   │   └─ AutoCropPanel
│   │       ├─ status, FPS / start, stop / switch camera
│   │       ├─ threshold slider
│   │       └─ ClassSelector (collapsible with <details>; open by default on PC)
│   └─ CropGallery → GalleryCard × N
└─ [mode=image] ImageDetector + BoundingBoxOverlay + DetectionCrops (existing)
```

**Layout CSS (added to `App.css`)**

- `.camera-layout`: `display: grid; gap: 1rem;`. With `@media (min-width: 900px)`, `grid-template-columns: minmax(0, 640px) 320px;`
- `.camera-wrapper`: `aspect-ratio: var(--ar, 4/3); width: min(100%, 640px, calc(70vh * var(--ar, 1.3333)));`. `video` uses `object-fit: contain`
- Reuses `.crop-grid` (existing). Cards are 140px wide; thumbnails use `object-fit: contain; height: 120px`
- Boxes: normal `#00ff00`, highlighted `#ff9800` (3px thick)

### 2-6. Rust inference code (`rust/src/yolo/`)

| File | Responsibility |
| --- | --- |
| `mod.rs` | `Model` (`V8` / `V11`). `Model::load(model_type, weights)` and `detect` |
| `blocks.rs` | Shared blocks (ConvBlock, Bottleneck, C2f, SPPF, depthwise convolution) |
| `head.rs` | Detection head (DFL, anchors, conversion to boxes). Only the structure of the class branch differs between models |
| `image_ops.rs` | Letterboxing (long side 640, short side padded to a multiple of 32), threshold check, NMS, `COCO_CLASSES` |
| `v8.rs` / `v11.rs` | Layer definitions of each model |

- Batch normalization is folded into the convolutions at load time to reduce work during inference
- Depthwise convolution uses a custom implementation. Candle's CPU `conv2d` runs a separate convolution per group, which is slow when repeated for every channel
- The input is not made square; padding is kept to a multiple of the largest stride, 32. Padding also costs computation, so turning 16:9 video into 640×640 wastes about 40%
- SiLU uses a custom approximation. Candle's implementation calls `expf` for each element, which took about 20% of the inference time
- SPPF max pooling pads by repeating the edge values. Zero padding would exceed negative values and make the output differ from Ultralytics

---

## 3. Implementation policy

### 3-1. Project structure

```
web/
├── public/
│   ├── yolo11n.safetensors      # Git LFS (default model)
│   ├── yolov8n.safetensors      # Git LFS (existing)
│   └── serve.json               # New: production headers (FILE-04)
├── src/
│   ├── App.tsx / App.css / main.tsx
│   ├── constants.ts / messages.ts / types.ts
│   ├── worker.ts
│   ├── ImageDetector.tsx / DetectionCrops.tsx   # Existing (SCR-02)
│   ├── components/              # Display (state comes in as props; only CameraMode is a container)
│   ├── hooks/                   # Side effects (Worker, camera, loop, gallery, beforeunload)
│   └── lib/                     # Pure functions and thin browser API wrappers (no React dependency)
├── tests/
│   ├── unit/                    # vitest (lib/, reducers in hooks, components)
│   └── e2e/                     # Playwright (fake camera)
│       └── fixtures/            # y4m videos for the fake camera
├── vitest.config.ts
└── playwright.config.ts
```

**Layer policy**

- `lib/` does not import React. Only `crop` / `download` / `cameraError` use DOM APIs
- `components/` (except CameraMode) have no side effects and do not touch the Worker, camera or timers directly. As exceptions, they may hold **processing triggered by a user action** (ZIP creation and download in CropGallery, `window.confirm` for DLG-01, individual download in GalleryCard) and display state used only inside the component (`zipping` / `zipError`)
- `hooks/` always own the cleanup of their side effects (terminate / stop / close / revoke / removeEventListener)
- `Camera.tsx` is deleted. `BoundingBoxOverlay` in `App.tsx` moves to `components/`

**Added dependencies (`web/package.json`)**

| Category | Package | Use |
| --- | --- | --- |
| dependencies | `fflate@^0.8` | ZIP creation |
| devDependencies | `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event` | Unit and integration tests |
| devDependencies | `@playwright/test` | System tests |

**Added scripts**: `"test": "vitest run"`, `"test:e2e": "playwright test"`

### 3-2. Error handling policy

| Error | Where it occurs | How it is detected | Handling | Display |
| --- | --- | --- | --- | --- |
| Model fetch or load failure | worker `init` | `error` phase=init | status=error. Auto-crop cannot be started | MSG-E01 |
| Detection failure | worker `detect` | `error` phase=detect | Drops the frame and continues (SEQ-03). status=error after `DETECT_ERROR_LIMIT` (30) in a row | MSG-E01 after 30 in a row |
| Exception in the Worker itself | Worker | `worker.onerror` | status=error | MSG-E01 |
| Camera unsupported, denied, missing or in use | `getUserMedia` | Exception → `classifyCameraError` | Stops auto-crop. Shows a link to SCR-02 | MSG-E02 to E05 |
| Camera disconnected during playback | MediaStreamTrack | `track.onended` | Treated as `CAMERA_IN_USE` | MSG-E05 |
| `createImageBitmap` failure | useFrameLoop | Exception | Drops the frame and continues | None (warn log) |
| Crop or JPEG encoding failure | crop | Promise reject | Drops that one image (the object is already tracked, so there is no retry; allowed by requirement 4-3 (1)). Keeps running | MSG-W02 (disappears after 5 seconds) |
| Still-image detection failure / image cannot be opened | ImageDetector | `error` phase=detect, `image.onerror` | Clears the previous image and results as soon as a new file is selected. Clears busy. The message goes away on the next success or file selection | MSG-E07 |
| ZIP creation failure (out of memory etc.) | zip | Exception | The gallery is kept. Can be retried | MSG-E06 |
| frameId mismatch | useFrameLoop | Comparison | Close the bitmap and go on | None (warn log) |

- **Exceptions are never shown on screen as is**. The screen shows text from messages, and details go to the logger
- Asynchronous work (Promises) always uses `catch` or `allSettled`. No unhandled rejections
- Display priority (StatusBanner shows one): E01 > E02 to E05 > W01 > W02 > E06 (E06 is shown separately inside the gallery)

### 3-3. Logging policy

There are no server logs. Output goes only to the browser console (`lib/logger.ts`).

**Tracing**

- **frameId** is the tracing key instead of a server request. Logs about a frame always include `frameId`
- Format: `[yolo-app] 2026-12-04T15:30:12.123Z WARN frame=1532 crop failed: <message>`

**Log levels**

| Level | `console` | Output in production | When to use | Who does what |
| --- | --- | --- | --- | --- |
| DEBUG | `console.debug` | No (only when `import.meta.env.DEV`) | New appearances found by the tracker, details of camera switching | Developers use it for investigation |
| INFO | `console.info` | Yes | Model ready, camera started (facingMode, resolution), ZIP created (count, ms) | Nothing needed |
| WARN | `console.warn` | Yes | One failed detection frame, frameId mismatch, crop failure, `createImageBitmap` failure | Developers check if reports become frequent |
| ERROR | `console.error` | Yes | Model initialization failure, Worker exception, camera failure, ZIP failure | Also shown on screen to prompt the user. Developers try to reproduce it if a user reports it |

- There is no server monitoring or alerting (everything runs on the client)
- **Must never be logged**: image data, Blobs, Object URLs, lists of detection results
- Per-frame logs at INFO or above are forbidden (WARN is fine because it only occurs on errors)
- On errors, include `error.name`, `error.message` and, when available, `stack`

### 3-4. Prohibited

- Do not run inference on the main thread (always go through the Worker)
- Do not send the next frame before receiving `detections` / `error` (at most 1 frame in progress)
- Do not copy a frame's `ArrayBuffer` (pass it by transfer)
- **Do not crop from a different frame than the one used for inference** (while auto-crop is ON, always build the inference image from the bitmap)
- Do not drop an `ImageBitmap` / Object URL / MediaStream / Worker without releasing it
- Do not pass images or Blobs to `fetch` / `XMLHttpRequest` / `sendBeacon` / WebSocket. Do not write them to localStorage / sessionStorage / IndexedDB / cookies / Cache API
- Do not load scripts, styles or fonts from an external CDN
- Do not change the `Detection` type on only one side of Rust / TS. Do not give `COCO_CLASSES` a different order or spelling from `yolo/image_ops.rs`
- Inside the frame loop, the only React state updated on every frame is `detections` and the inference time (rounded to ms). FPS is updated once a second
- Do not use user input (search text etc.) in file names

---

## 4. Physical storage design

There is no persistent storage. This section defines the in-memory layout and the served files.

### 4-1. Served files

| File | Location | Approximate size | Cache |
| --- | --- | --- | --- |
| `yolo11n.safetensors` | `web/public/` → `/yolo11n.safetensors` | 5.3MB | Browser HTTP cache |
| `yolov8n.safetensors` | `web/public/` → `/yolov8n.safetensors` | 6.4MB | Browser HTTP cache |
| `yolo_wasm_bg.wasm` / JS | Vite bundle (hashed) | — | Long-term cache |
| `serve.json` | `web/public/` → `dist/serve.json` | Under 1KB | Read by `serve` (serving settings) |

**`web/public/serve.json`**

```json
{
  "headers": [
    {
      "source": "**/*",
      "headers": [
        { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" },
        { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "no-referrer" },
        { "key": "Permissions-Policy", "value": "camera=(self)" }
      ]
    }
  ]
}
```

> Note: HF Spaces show the app in an iframe inside the Space page. `camera=(self)` and COEP may stop the camera from working inside the iframe, so **check this on the HF Space** during implementation. If it does not work, remove `Permissions-Policy` (also consider pointing users to the direct URL `*.hf.space`).

### 4-2. In-memory state

| State | Held in | Physical form | Limit / constraint | Created | Discarded |
| --- | --- | --- | --- | --- | --- |
| Gallery | `useGallery` (useReducer) + ref | `GalleryItem[]` (newest first) | `GALLERY_LIMIT` = 200 items | When a crop finishes | Delete, delete all, unmount (`revokeObjectURL`) |
| Crop image | `GalleryItem.blob` | `Blob` (image/jpeg) | About 10 to 300KB each | `cropToJpeg` | When removed from the gallery (GC) |
| Frame in progress | `useFrameLoop` ref | `PendingFrame` | One at a time (+ bitmaps being cropped) | `sendFrame` | `close()` on the `onResult` side |
| Tracks | `Tracker` (ref) | `Track[]` | A few dozen in practice | `update` | Disappearance, `reset`, `prune` |
| Settings | `CameraMode` state + ref | `AutoCropSettings` | — | Initial values (5-1) | Unmount |
| Model | WASM `thread_local! MODEL` | — | — | `init` | Worker terminated |

**Search and indexes**: the gallery holds at most 200 items and only supports "add at the front", "delete by id" and "show all / ZIP all", so a linear array search (O(n)) is enough and no index such as a `Map` is kept. Tracker is linear as well.

**Constraints (invariants the implementation must keep)**

- `items.length ≤ GALLERY_LIMIT`
- `id` is unique within `items`. `objectUrl` is valid only while the entry is in items
- `threshold ∈ [THRESHOLD_MIN, THRESHOLD_MAX]`, in steps of `THRESHOLD_STEP`
- `targetClasses ⊆ COCO_CLASSES`
- At most one frame is processed at a time (nothing is sent while `inFlight` is not null)

---

## 5. Reference lists

### 5-1. Parameters (`web/src/constants.ts`)

These are build-time constants (no environment variables).

| Constant | Value | Description | Basis |
| --- | --- | --- | --- |
| `MODELS` | `v8n`: YOLOv8n, `/yolov8n.safetensors`<br/>`11n`: YOLO11n, `/yolo11n.safetensors` | Display name and weights path for each model | Requirement F-12 |
| `DEFAULT_MODEL` | `'11n'` | Default model | Faster and more accurate than v8n |
| `INFERENCE_LONG_SIDE` | `640` | Long side of the inference canvas (px) | Basic design 2-3 |
| `CAMERA_IDEAL_WIDTH` / `CAMERA_IDEAL_HEIGHT` | `1280` / `720` | Requested `getUserMedia` resolution (for full-resolution crops) | Requirement 4-3 (2) |
| `DEFAULT_FACING_MODE` | `'environment'` | Initial camera | Existing |
| `THRESHOLD_MIN` / `THRESHOLD_MAX` / `THRESHOLD_STEP` | `0.25` / `0.95` / `0.05` | Threshold range and step | F-04 |
| `THRESHOLD_DEFAULT` | `0.5` | Initial threshold | F-04 |
| `TRACK_IOU_THRESHOLD` | `0.3` | IoU at which objects count as the same | 4-3 (1) |
| `TRACK_MAX_MISSED` | `15` | Consecutive undetected frames before an object counts as gone | 4-3 (1) |
| `GALLERY_LIMIT` | `200` | Gallery limit | F-11 |
| `JPEG_QUALITY` | `0.92` | JPEG quality | 4-3 (2) |
| `FPS_WINDOW_MS` | `1000` | FPS measurement interval | O-06 |
| `DETECT_ERROR_LIMIT` | `30` | Consecutive detection failures before it is treated as an error | 3-2 |
| `DOWNLOAD_REVOKE_DELAY_MS` | `1000` | Time before a temporary Object URL is released | 2-4 |
| `TRANSIENT_MESSAGE_MS` | `5000` | Display time of the temporary message (W02) | 3-2 |
| `LAYOUT_BREAKPOINT_PX` | `900` | Width at which the layout switches between PC and phone (must match the CSS) | Basic design 2-3 |
| (Rust side, unchanged) conf / IoU | `0.25` / `0.45` | Detection and NMS thresholds inside the WASM | Existing |

### 5-2. Codes

#### Worker message types

| type | Direction | Description |
| --- | --- | --- |
| `init` | Main → Worker | Initialization request |
| `ready` | Worker → Main | Initialization finished |
| `detect` | Main → Worker | Detection request (frameId optional) |
| `detections` | Worker → Main | Detection results (returns the frameId) |
| `error` | Worker → Main | Failure report (phase: `init` / `detect`) |

#### WorkerStatus

| Value | Meaning |
| --- | --- |
| `loading` | Initializing |
| `ready` | Ready for inference |
| `error` | Initialization failed, or detection failed repeatedly |

#### AutoCropStatus (status display in AutoCropPanel)

| Value | Condition (evaluated from top to bottom) | Display |
| --- | --- | --- |
| `error` | WorkerStatus=error or a camera error | Error |
| `loading` | WorkerStatus=loading | Model loading |
| `limit` | `limitNotice` is true | Limit reached |
| `running` | `enabled` is true | ● Collecting |
| `stopped` | Otherwise | Stopped |

#### CameraErrorCode

| Value | Cause | Message |
| --- | --- | --- |
| `CAMERA_UNSUPPORTED` | `mediaDevices` is unavailable (not HTTPS, old browser) | MSG-E02 |
| `CAMERA_DENIED` | Permission denied | MSG-E03 |
| `CAMERA_NOT_FOUND` | No camera, or none that meets the conditions | MSG-E04 |
| `CAMERA_IN_USE` | In use by another app, or disconnected | MSG-E05 |
| `CAMERA_UNKNOWN` | Other | MSG-E05 |

#### FacingMode

| Value | Meaning |
| --- | --- |
| `environment` | Rear camera (initial value) |
| `user` | Front camera |

#### Detection labels

COCO-80 class names. The authoritative list is the label table in `rust/src/yolo/image_ops.rs`; `COCO_CLASSES` in `web/src/lib/cocoClasses.ts` is a copy of it (same order and spelling).

### 5-3. Messages (`web/src/messages.ts`)

The UI language is **English**, matching the existing screens (`Live Camera` / `Upload Image` / `Loading model…`) and the public release on the HF Space. A plain description is given for reference.

This list covers **messages with an ID** (status, warning, error, confirmation). Button labels (`Start auto-crop` etc.) and short text inside a component such as `Detecting…` may be written directly in the component.

| ID | Type | Displayed text | Description | When shown |
| --- | --- | --- | --- | --- |
| MSG-I01 | Information | 🔒 All images are processed on your device and never uploaded. | Images are processed on the device and never sent anywhere | Always shown in the header |
| MSG-I02 | Information | Loading model… | The model is being loaded | WorkerStatus=loading |
| MSG-I03 | Information | Select at least one class to start auto-crop. | At least one class must be selected to start auto-crop | When the start button is disabled because there are 0 targets |
| MSG-I04 | Information | Creating ZIP… | A ZIP is being created | During ZIP creation (inside the button) |
| MSG-I05 | Information | No crops yet. Start auto-crop and point the camera at a target. | There are no images yet; start auto-crop and point the camera at a target | Gallery has 0 items |
| MSG-W01 | Warning | Gallery limit (200) reached. Auto-crop stopped. Download or delete images to continue. | Auto-crop stopped at the limit (200 images); download or delete some | Limit reached |
| MSG-W02 | Warning | Failed to crop an image. Continuing. | Cropping an image failed; processing continues | Crop failure (5 seconds) |
| MSG-E01 | Error | Failed to load the model. Please reload the page. | The model could not be loaded; reload the page | WorkerStatus=error |
| MSG-E02 | Error | Camera is not supported in this browser. Try Upload Image instead. | This browser cannot use the camera; use image upload instead | CAMERA_UNSUPPORTED |
| MSG-E03 | Error | Camera access was denied. Allow camera access in your browser settings, or try Upload Image. | Camera use was denied; allow it in the browser settings or use image upload | CAMERA_DENIED |
| MSG-E04 | Error | No camera found. Try Upload Image instead. | No camera was found; use image upload instead | CAMERA_NOT_FOUND |
| MSG-E05 | Error | Could not start the camera. It may be in use by another app. | The camera could not be started; another app may be using it | CAMERA_IN_USE / CAMERA_UNKNOWN |
| MSG-E07 | Error | Detection failed for this image. Please try another image. | Detection failed for this image; try another one | Still-image detection failure (SCR-02) |
| MSG-E06 | Error | Failed to create the ZIP. Try deleting some images or downloading them individually. | The ZIP could not be created; reduce the number of images or download them one at a time | ZIP failure |
| MSG-C01 | Confirmation | Delete all {n} images? | Asks whether to delete all {n} images | Delete all (DLG-01) |
| MSG-C02 | Confirmation | Switching modes will discard {n} images in the gallery. Continue? | Warns that the {n} images in the gallery will be discarded and asks whether to switch | Mode switch (DLG-03) |

- The text of `beforeunload` (DLG-02) is fixed by the browser, so it is not defined here
- `{n}` in C01 / C02 is shown as `1 image` for 1 and `{n} images` otherwise
- E02 to E05 come with a "Use Upload Image" button (switches to SCR-02)

---

## 6. External interface design

There is no integration with external systems. This section defines the browser APIs used and the build-time download sources.

### 6-1. Camera (MediaDevices)

| Item | Description |
| --- | --- |
| Call | `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })` |
| Counting cameras | After a stream is obtained, counts `kind === 'videoinput'` with `enumerateDevices()` |
| Precondition | Secure context (HTTPS or localhost) |
| When it is called | Only when SCR-01 is shown or the camera is switched |

| Error | Handling |
| --- | --- |
| Exception | `classifyCameraError` → 3-2 / 5-2 |
| Resolution differs from ideal | No effect, because the inference size, crop coordinates and display ratio are always calculated from `videoWidth` / `videoHeight` |
| `facingMode` is not available (PCs etc.) | The default camera is used because it is an `ideal` constraint. With only one camera, the switch button is not shown |

### 6-2. Image processing (Canvas / ImageBitmap / OffscreenCanvas)

| API | Use | If unsupported |
| --- | --- | --- |
| `createImageBitmap(video)` | Keeping the full-resolution frame | Supported by the major browsers. If it fails, the frame is dropped |
| `OffscreenCanvas.convertToBlob` | JPEG encoding | Uses `HTMLCanvasElement.toBlob` |
| `URL.createObjectURL` / `revokeObjectURL` | Thumbnails and downloads | — |

### 6-3. Download

| Item | Description |
| --- | --- |
| Method | `click()` on `<a href={objectUrl} download={fileName}>` |
| Note | iOS Safari may open a preview in a new tab (accepted as browser behavior; checked in the system tests) |

### 6-4. Hugging Face Hub (source of the model weights)

| Item | Description |
| --- | --- |
| Endpoint | `https://huggingface.co/lmz/candle-yolo-v8/resolve/main/yolov8n.safetensors` |
| When used | Only when setting up a development environment (at runtime the app uses the files it serves itself) |
| Authentication | Nothing needed |
| On failure | Get them through Git LFS (`git lfs pull`) |
| YOLO11n | Converted from Ultralytics' `yolo11n.pt` with `scripts/convert_yolo11.py` (license: AGPL-3.0) |

---

## 7. Test policy overview

The test specifications are written later with the `unit-testing` / `integration-testing` / `system-testing` skills. Only the scope and tools are decided here.

| Level | Runner | Main targets | Principle |
| --- | --- | --- | --- |
| Unit | vitest | `lib/detection`, `lib/tracker`, `lib/fileName`, `lib/zip`, `lib/cameraError`, `galleryReducer` | Checks pure functions at boundary values (IoU exactly 0.3, missed=14/15, exactly at the threshold, limit 199/200, duplicate names, zero padding, labels with spaces). `zip` contents and file names are checked with fflate's `unzipSync` |
| Unit | cargo-test | Rust (SiLU, depthwise convolution, anchors, preprocessing, post-processing, inference of both models) | Compares the output of both models with Ultralytics reference values. Runs on the native target (`docs/tests/unit/yolo.md`) |
| Integration | vitest + React Testing Library (jsdom) | ClassSelector, AutoCropPanel, CropGallery, CameraMode + mocked Worker | The Worker, `getUserMedia`, `createImageBitmap` and `OffscreenCanvas` are mocked. Checks frameId matching, continuing after a detection error, stopping at the limit, confirmation dialogs and release of Object URLs |
| System | Playwright (Chromium) | The whole SCR-01 flow | Uses a fake camera with `--use-fake-ui-for-media-stream` `--use-fake-device-for-media-stream` `--use-file-for-fake-video-capture=tests/e2e/fixtures/*.y4m`. Select classes → start → added to the gallery → individual download / ZIP (`page.waitForEvent('download')`) → delete. Also checks the display when the camera is denied. Runs against the production build (`npm run preview`) |
| Manual | Real devices | Phones (iOS Safari / Android Chrome), behavior on the HF Space | Camera switching, portrait display, FPS targets, camera permission inside the iframe (note in 4-1), download behavior |

- jsdom's `Blob` has no `arrayBuffer()`, so the `zip` unit tests switch to the Node environment with `// @vitest-environment node` at the top of the file
- For Playwright, install the browser the first time with `npx playwright install chromium`
- `ImageBitmap` / `OffscreenCanvas` / real JPEG encoding do not work in jsdom, so pixel-level checks of `crop.ts` are done with Playwright (a real browser)
- Performance targets (requirement 5-2-2) are checked with the FPS display (O-06) and manual measurement

---

## 8. Mapping to the basic design

| Basic design | Detailed design |
| --- | --- |
| M-01 Target class selection | ClassSelector, `COCO_CLASSES`, `Tracker.prune` |
| M-02 Auto-crop control | SEQ-05, AutoCropPanel, `canStart`, AutoCropStatus |
| M-03 New-appearance check | ACT-01, `Tracker`, `filterTargets` |
| M-04 Cropping and JPEG encoding | SEQ-02, ACT-02, `cropToJpeg`, `toPixelRect` |
| M-05 Threshold setting | AutoCropPanel, `THRESHOLD_*` |
| M-06 Gallery | SEQ-06, `useGallery`, `galleryReducer`, CropGallery, GalleryCard |
| M-07 Download | SEQ-06, `buildZip`, `triggerDownload`, `fileName` |
| M-08 Camera switching | SEQ-04, `useCameraStream` |
| M-09 Leave warning | SEQ-07, `useBeforeUnload` |
| M-10 Privacy notice | App header, MSG-I01 |
| E-01 Model initialization (error display) | SEQ-01, `useDetectorWorker`, `error` in the worker |
| F-12 Model switching | SEQ-01, 2-6, ModelSelector, `useDetectorWorker`, `MODELS` |
| DLG-01 to 03 | SEQ-06 / SEQ-07, MSG-C01 / C02 |
| 3-1 Worker messages | 2-3 `WorkerRequest` / `WorkerResponse`, 5-2 |
| FILE-02 to 04 | 2-4 `fileName` / `zip`, 4-1 `serve.json` |
| 7-1 to 7-3 Non-functional design | 3-2 / 3-3 / 3-4, 4-2, SEQ-03 |
