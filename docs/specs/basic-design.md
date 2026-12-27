# Basic design: automatic cropping of objects detected by the camera

- Created: 2026-12-04
- Target: objectdetectionbyyolo (YOLOv8n / YOLO11n × Rust/Candle → WebAssembly × React)
- Input: `docs/specs/requirements-definition.md` (approved)
- Status: Approved (2026-12-04)
- Updated: 2026-12-05, reflects the implementation (`changes/20261205-auto-crop/`)
- Updated: 2026-12-26, reflects the addition of YOLO11n and model switching (`changes/20261226-yolo11-model-switch/`)

---

## 0. System overview

Adds **auto-crop for selected classes, a gallery and downloads** to the Live Camera mode of the existing in-browser real-time object detection app.

- Inference still runs in Rust/WASM (YOLO11n / YOLOv8n) in a Web Worker. Adding auto-crop did not change the Rust/WASM inference code. Model switching (F-12) split up the inference code and added YOLO11n
- All added processing (filtering by target class, threshold check, new-appearance check, cropping, JPEG encoding, ZIP creation, download) is implemented in **TypeScript on the main thread**
- The server only serves static files. Images are never sent to it

### 0-1. Design principles

| Principle | Description | Basis (requirement) |
| --- | --- | --- |
| Auto-crop does not change the Rust/WASM inference code | Threshold filtering is done on the TS side. The conf 0.25 on the Rust side stays as the "lower bound" (the UI threshold also starts at 0.25) | F-04, keeping the change small |
| Decision logic is written as pure functions | Tracking, file name generation and coordinate conversion are functions that do not depend on React, so they can be unit tested with vitest | Test policy (1-5) |
| Crop from the same frame | When a frame is sent for inference, the full-resolution `ImageBitmap` is kept as well and matched to the detection result by `frameId` | 4-3 (2) |
| Keep images in memory only | Crops are held as `Blob` (JPEG) and never written to storage | 4-4, 5-3-2 |
| Serve libraries from the same origin | fflate is bundled from npm. No CDN is used | 5-3-2 |

---

## 1. Architecture design

### 1-1. System configuration

```mermaid
graph TB
  subgraph Host[HF Space / Docker :7860 - static files only]
    Static[React build output<br/>index.html / JS with fflate bundled / CSS]
    Wasm[WASM module<br/>yolo_wasm_bg.wasm]
    Model[Model weights<br/>yolo11n.safetensors about 5.3MB, default<br/>yolov8n.safetensors about 6.4MB]
  end

  subgraph Browser[User's browser]
    subgraph MainThread[Main thread - React]
      CamCtl[Camera control<br/>getUserMedia / front-rear switching]
      Loop[Frame loop<br/>downscale for inference + keep full-resolution ImageBitmap]
      AutoCrop[Auto-crop<br/>class and threshold filter → tracker → crop]
      Gallery[Gallery<br/>Blob + Object URL]
      Zip[ZIP creation with fflate / download]
    end
    Worker[Web Worker<br/>Rust/WASM inference]
    Cam[Camera device]
  end

  Browser -->|HTTPS GET, first load only| Host
  Cam --> CamCtl --> Loop
  Loop -->|detect: RGBA transfer, frameId| Worker
  Worker -->|detections: frameId| Loop
  Loop --> AutoCrop --> Gallery --> Zip
```

### 1-2. Software configuration

| Component | Product / technology | Version | Role | Change |
| --- | --- | --- | --- | --- |
| Front end | React | 18.x | UI, camera control, auto-crop, gallery | Change |
| Build tool | Vite (vite-plugin-wasm / vite-plugin-top-level-await) | 5.x | Bundling and development server | None |
| ZIP creation | fflate | 0.8.x | Packs the gallery into a ZIP (uncompressed, store) | **Added** |
| Inference engine | Rust + Candle | Rust stable | Preprocessing, inference and NMS for YOLO11n / YOLOv8n | Changed (YOLO11n added) |
| WASM bridge | wasm-bindgen / wasm-pack / serde-wasm-bindgen | — | Exposes the Rust functions | None |
| Parallel execution | Web Worker (module worker) | — | Separates inference from the UI | Changed (error notification and frameId added) |
| Serving | Docker + `serve` (HF Space, Docker SDK) | — | Serves static files (7860) | Changed (security headers added through `serve.json`) |

### 1-3. Network configuration

```mermaid
graph LR
  User[User's browser] -->|HTTPS 443<br/>only the first download of HTML/JS/WASM/model| HF[Hugging Face Space<br/>reverse proxy]
  HF -->|HTTP 7860| Container[Docker container<br/>serve - static files]
  User -.->|camera video, crops and ZIPs are never sent| X[Outside / servers]
```

- Network traffic happens only on the first load. Once the page has loaded, detection, cropping and downloads keep working even if the server stops (requirement 5-1-2)
- COOP / COEP headers are also set in production (requirement 5-3-3). `serve` does not add them by default, so `headers` are defined in `web/public/serve.json` (copied to `dist/` by the build)

### 1-4. Application functions

Lists the existing functions (E-xx) and the functions added or changed this time.

| ID | Function | Summary | Implementation | Requirement |
| --- | --- | --- | --- | --- |
| E-01 | Model initialization | Loads the WASM and the model. Shows an error on screen if that fails (**changed**) | Worker + WASM | 5-1-2 |
| E-02 | Real-time camera detection | Detects on every frame and overlays the boxes | UI + Worker | — |
| E-03 | Still-image detection and crop display | Unchanged | UI + Worker | 4-3 (4) |
| M-01 | Target class selection | Selects one or more of the 80 COCO classes from a searchable checklist. Select all / clear | UI | F-01 |
| M-02 | Auto-crop control | Start/stop toggle and status display | UI | F-02 |
| M-03 | New-appearance check | Runs detections filtered by class and threshold through an IoU tracker to find new objects | TS (pure functions) | F-03, F-04 |
| M-04 | Cropping and JPEG encoding | Cuts the bbox out of the full-resolution frame and makes a JPEG Blob | TS (Canvas API) | F-03, 4-3 (2) |
| M-05 | Threshold setting | Changed with a slider (0.25 to 0.95), applied immediately | UI | F-04 |
| M-06 | Gallery | List, count, individual deletion, delete all, limit management | UI + state management | F-05, F-06, F-11 |
| M-07 | Download | Individual download, bulk ZIP download | TS (fflate) | F-07, F-08 |
| M-08 | Camera switching | Switches between front and rear. Hidden when there is only one camera | UI + getUserMedia | F-09 |
| M-09 | Leave warning | Warns through `beforeunload` while the gallery is not empty | Browser API | F-10 |
| M-10 | Privacy notice | Always shows that images are processed on the device and never uploaded | UI | 5-3-2 |

### 1-5. Tech stack

This is the authoritative list of project-specific tools (it is not repeated in CLAUDE.md).

| Category | Technology | Notes |
| --- | --- | --- |
| Language | TypeScript 5 / Rust stable | |
| Front end | React 18 + Vite 5 | State management uses standard React (`useReducer` / `useState` / custom hooks). No additional state management library |
| Inference | Candle (Rust) → WebAssembly (wasm-pack `--target web`) | Output goes to `web/pkg` |
| ZIP creation | fflate 0.8.x | `zipSync` + `level: 0` (store, because JPEG is already compressed) |
| Data store | None (memory only) | localStorage / IndexedDB / cookies are not used |
| Unit tests (inference side) | cargo-test | Existing Rust preprocessing, NMS and decoding (regression check only this time) |
| Unit and integration tests (UI side) | vitest 2 + React Testing Library 16 + jsdom 25 | Tracker, file names, coordinate conversion, gallery reducer, components. jsdom's Blob has no `arrayBuffer`, so the ZIP tests run in the Node environment |
| System tests | Playwright (`@playwright/test` 1.x) | The first time, install the browser with `npx playwright install chromium`. Uses Chromium's fake camera (`--use-fake-device-for-media-stream` / `--use-file-for-fake-video-capture`) to check the detect → crop → download flow |
| Type check / lint / formatter | tsc (`npm run build`) / rustfmt / `cargo check --target wasm32-unknown-unknown` | |
| Vulnerability scan | `npm audit` / `cargo audit` | Run manually before release. Nothing rated High or above may remain |
| CI / deployment | No CI. Deployed by the HF Space Docker build | Tests are run locally |

---

## 2. Screen design

### 2-1. Screen list

There is one page, and switching modes changes what it shows (existing approach). This work extends SCR-01.

| ID | Screen | Summary | From | To |
| --- | --- | --- | --- | --- |
| SCR-01 | Camera detection and auto-crop screen | Adds the auto-crop control panel and the gallery to the camera detection view | SCR-02 | SCR-02 |
| SCR-02 | Image detection screen (initial view) | Unchanged | — | SCR-01 |
| DLG-01 | Confirm delete all | `window.confirm` "Delete all N images?" | SCR-01 | SCR-01 |
| DLG-02 | Confirm leaving | The browser's standard `beforeunload` dialog | SCR-01 (reload / close tab) | — |
| DLG-03 | Confirm mode switch | When the user tries to switch to Upload Image while the gallery is not empty: `window.confirm` "Switching modes will discard N images in the gallery. Continue?" | SCR-01 | SCR-02 |

> The initial view is still SCR-02. Camera permission is requested only when the user first selects Live Camera (requirement 5-3-1).
> DLG-03 was added in review. Switching modes unmounts SCR-01 and loses the gallery, so a confirmation is shown for the same reason as F-10.

### 2-2. Screen transitions

```mermaid
flowchart LR
  SCR02[SCR-02 Image detection screen<br/>initial view] -->|Live Camera button| SCR01[SCR-01 Camera detection and auto-crop screen]
  SCR01 -->|Upload Image button<br/>gallery empty| SCR02
  SCR01 -->|Upload Image button<br/>gallery not empty| DLG03{DLG-03 Confirm switch}
  DLG03 -->|OK: discard gallery| SCR02
  DLG03 -->|Cancel| SCR01
  SCR01 -->|Delete all button| DLG01{DLG-01 Confirm delete all}
  DLG01 -->|OK / Cancel| SCR01
  SCR01 -.->|reload / close tab<br/>gallery not empty| DLG02{DLG-02 Confirm leaving}
  SCR01 -->|link shown on camera error| SCR02
```

### 2-3. Screen specifications

#### SCR-01: Camera detection and auto-crop screen

**Layout**

- PC (900px or wider): camera video on the left, control panel on the right. The gallery spans the full width below them
- Phone (narrower than 900px): stacked in the order camera video → control panel → gallery. Class selection is collapsible

```
┌───────────────────────────────────────────────────────────────┐
│ YOLO WASM Object Detection   🔒 Processed on device, not sent │
│ [Live Camera] [Upload Image]                                  │
│ Model [YOLO11n ▼]  Inference: 332 ms                          │
├──────────────────────────────┬────────────────────────────────┤
│                              │ ● Collecting  12.0 FPS         │
│      Camera video            │ [■ Stop auto-crop]  [⟲ Switch] │
│      + detection boxes       │ Threshold 0.50 ──●──────       │
│                              │ Target classes (2) [All][Clear]│
│                              │ 🔍[Search…]                    │
│                              │ ☑ cup ☑ bottle ☐ person …      │
├──────────────────────────────┴────────────────────────────────┤
│ Gallery 37 / 200          [Download all (ZIP)] [Delete all]   │
│ ┌────┐┌────┐┌────┐┌────┐                                      │
│ │img ││img ││img ││img │  cup 87% 15:30:12  [⬇][✕]            │
│ └────┘└────┘└────┘└────┘                                      │
└───────────────────────────────────────────────────────────────┘
```

**Displayed items**

| Item | Type | Description | Input checks / constraints |
| --- | --- | --- | --- |
| Privacy notice | Text | "All images are processed on your device and never uploaded." Shown in the header in every mode | — |
| Model selection | select | YOLO11n (default) / YOLOv8n. Shown in the header in every mode (F-12) | Listed options only |
| Inference time | Text | Time taken by the latest inference (ms). "–" right after switching the model or mode | — |
| Camera video | video | Video from the selected camera. Shown with `object-fit: contain`, and the container's aspect ratio follows the video (so the boxes do not drift) | — |
| Detection boxes | Overlay | Shows boxes for all classes (requirement 4-3 (4)). Boxes of target classes at or above the threshold are **highlighted in a different color** | — |
| Status display | Text | `Loading model…` / `Stopped` / `● Collecting` / `Limit reached` / error text | — |
| FPS display | Text | Number of inferences in the last second (O-06) | — |
| Auto-crop button | Toggle button | Start/stop. **Cannot be started** before the model is ready, with 0 target classes, or at the limit (shown disabled with the reason) | Target classes ≥ 1, count < 200 |
| Switch camera button | Button | Switches between front and rear. Not shown when there are fewer than 2 `videoinput` devices | — |
| Threshold slider | range | 0.25 to 0.95 in steps of 0.05, initial value 0.50. The value is shown beside it | Out-of-range values are impossible (guaranteed by the range input) |
| Target class list | Checkbox group | 80 COCO classes. The search box filters by partial match. The title shows the number selected | — |
| Select all / Clear | Button | While a search is active, applies only to the visible classes | — |
| Gallery count | Text | `Gallery N / 200` | — |
| Bulk ZIP download | Button | Disabled at 0 items and during creation. Shows "Creating ZIP…" while working | Count ≥ 1 |
| Delete all | Button | Shows DLG-01 and then deletes everything. Disabled at 0 items | Count ≥ 1 |
| Gallery card | img + text + buttons | Thumbnail (Object URL), class name, confidence %, capture time (HH:mm:ss), [Download] [Delete]. Newest first | — |
| Limit notice | Banner | "Gallery limit (200) reached. Auto-crop stopped. Download or delete images to continue." | — |
| Camera error | Banner | The reason (permission denied, no camera, in use and so on) and a "Use Upload Image" link (to SCR-02) | — |

**Processing**

| Action | Trigger | Processing |
| --- | --- | --- |
| Initialization | Screen shown | Creates the Worker and sends `init`. Shows "Loading model…" until `ready`; on `error` (phase=init), asks the user to reload |
| Camera start | Screen shown / camera switched | `getUserMedia({ video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } })`. The initial `facingMode` is `environment`. After starting, counts devices with `enumerateDevices` to decide whether to show the switch button |
| Send frame | After `ready` / after the previous frame's `detections` | ① Assign a frameId ② If auto-crop is ON, keep the full-resolution frame with `createImageBitmap(video)` ③ Draw the video onto the inference canvas (long side 640px, same aspect ratio as the video) and transfer the RGBA to the Worker. At most one frame is in progress at a time |
| Handle detection results | `detections` received | Updates the boxes. If auto-crop is ON, finds new appearances with M-03 and crops them with M-04 from the kept frame with the same frameId. The next frame is sent without waiting for the (asynchronous) crops. `ImageBitmap` objects are `close()`d when no longer needed |
| Start auto-crop | Start button | Resets the tracker and sets the status to "● Collecting" (requirement 4-3 (1): objects already in view count as new) |
| Stop auto-crop | Stop button / limit reached / camera error | Sets the status to "Stopped" and releases the kept frame |
| Change target classes / threshold | Checkbox / slider | Applied immediately. The tracker is not reset (but tracks of deselected classes disappear on the next frame) |
| Switch model | Model selection | Terminates and recreates the Worker, then sends `init` for the selected model. Resets the boxes and tracks. The gallery, settings and auto-crop ON/OFF are kept |
| Switch camera | Switch button | `stop()`s all tracks of the current stream → flips `facingMode` and requests a new stream → resets the tracker. Auto-crop ON/OFF is kept |
| Add to gallery | Crop finished | Added at the front, newest first. If the count reaches 200 after adding, stops auto-crop and shows the limit notice |
| Delete one | ✕ button | Calls `revokeObjectURL` on the Object URL and removes the item from the list. If the limit notice is showing and the count drops below 200, the notice is cleared (the user restarts with the start button) |
| Delete all | Button → DLG-01 | Releases all Object URLs and empties the list |
| Individual download | ⬇ button | Clicks an `<a download="{file name}">` pointing at the Object URL |
| Bulk ZIP download | Button | Turns all Blobs into `ArrayBuffer`s, builds a ZIP with fflate `zipSync(level 0)` and downloads it as `crops_{YYYYMMDD-HHmmss}.zip`. The gallery is kept after the download |
| Leave warning | While the gallery count ≥ 1 | Registers a `beforeunload` listener. Removed when the count returns to 0 |
| Cleanup | Screen unmounted | Terminates the Worker, stops the camera tracks, `close()`s the kept frame and releases all Object URLs |

#### SCR-02: Image detection screen

Shares the privacy notice (M-10) and model selection (F-12) in the header. Switching the model re-detects the displayed image automatically. Detection boxes are drawn inside an element the same size as the image, so they line up at any image width.

---

## 3. API design (WASM / Worker interface)

There is no server API, so `docs/specs/api/openapi.yaml` is not created. The messages between the main thread and the Worker and the exported WASM functions are defined as the interface.

### 3-1. Worker messages

| Direction | type | Payload | Summary | Change |
| --- | --- | --- | --- | --- |
| Main → Worker | `init` | `{ modelPath: string, modelType: ModelId }` | Initialize the WASM and load the model | **modelType added** (F-12) |
| Worker → Main | `ready` | — | Ready for inference | None |
| Main → Worker | `detect` | `{ frameId: number, imageData: Uint8Array, width: number, height: number }` (the buffer is transferred) | Request detection for one frame | **frameId added** (optional) |
| Worker → Main | `detections` | `{ frameId?: number, detections: Detection[], inferenceMs?: number }` | Detection results. Returns the received frameId as is | **frameId and inferenceMs (inference time) added** |
| Worker → Main | `error` | `{ phase: 'init' \| 'detect', message: string, frameId?: number }` | Reports an initialization or detection failure (previously only logged to the console; now it can be shown on screen) | **Added** |

- `error` is also returned when `detect` fails. The main thread then sends the next frame (previously a failure stopped the loop; this fixes that)

### 3-2. Exported WASM functions

| Function | Signature | Summary |
| --- | --- | --- |
| `init` | `init(modelPath: string, modelType: string): Promise<void>` | Fetches the weights with `fetch` and builds the model. `modelType` is `'v8n'` / `'11n'`. HTTP errors and unknown types are failures |
| `detect` | `detect(imageData: Uint8Array, width: number, height: number): Detection[]` | Runs inference on RGBA data (fixed conf 0.25 / IoU 0.45) |

**Detection type** (Rust `lib.rs` and `web/src/types.ts` must always match; unchanged)

| Field | Type | Description |
| --- | --- | --- |
| bbox | `[number, number, number, number]` | `[x1, y1, x2, y2]`. 0 to 1, normalized by the input image size. Multiply by the full resolution to get coordinates, whatever the aspect ratio |
| label | string | COCO-80 class name |
| confidence | number | 0.0 to 1.0 |

### 3-3. Main interfaces of the UI modules (TS)

Finalized in the detailed design. The basic design only defines responsibilities and inputs/outputs.

| Module | Input | Output | Responsibility |
| --- | --- | --- | --- |
| `filterTargets` | `Detection[]`, set of target classes, threshold | `Detection[]` | Keeps only detections of target classes with confidence ≥ threshold |
| `Tracker.update` | Filtered `Detection[]` | `Detection[]` of new appearances | Matches within the same class at IoU ≥ 0.3 and drops tracks not detected for 15 frames. Returns unmatched detections as new |
| `Tracker.reset` | — | — | Clears all tracks |
| `cropToJpeg` | `ImageBitmap`, bbox | `Promise<Blob>` | Clamps the bbox to 0 to 1, converts it to full-resolution coordinates, crops, and encodes as JPEG (0.92) |
| `buildFileName` | label, capture time, confidence | string | Naming rule `{label}_{YYYYMMDD-HHmmss-SSS}_{conf%}.jpg` |
| `buildZip` | `GalleryItem[]` | `Promise<Blob>` | Packs all images into a ZIP (store). Adds `_2`, `_3` when file names collide |

---

## 4. Batch processing design

### 4-1. Batch processes

Not applicable (there is no scheduled or asynchronous processing on the server).

---

## 5. Report and file design

### 5-1. Reports and files

| ID | Name | Output trigger | Format | Summary |
| --- | --- | --- | --- | --- |
| FILE-01 | Model weights (input) | Loaded at initialization | safetensors | `web/public/yolo11n.safetensors`, `web/public/yolov8n.safetensors` (Git LFS) |
| FILE-02 | Crop image | Individual download (F-07) | JPEG (quality 0.92) | Crop of one object |
| FILE-03 | Crop ZIP | Bulk ZIP download (F-08) | ZIP (uncompressed, store) | All images in the gallery |
| FILE-04 | Response header settings (internal) | On deployment | JSON (`serve.json`) | COOP/COEP and other headers for production |

### 5-2. Report and file specifications

#### FILE-01: Model weights

Unchanged (`net` / `fpn` / `head` prefixes, fixed to `Multiples::n()`).

#### FILE-02: Crop image

- File name: `{label}_{YYYYMMDD-HHmmss-SSS}_{conf%}.jpg` (example: `cell-phone_20261204-153012-123_87.jpg`)
  - Spaces in `label` become `-`. `conf%` is the confidence × 100, rounded to an integer
  - The time is **when the cropped frame was captured** (local time of the device)
- Pixels: the bbox area cut from the camera's full-resolution frame (no margin; O-03 is out of scope this time)
- Size: at least 1px in both width and height. Parts of the bbox outside the frame are cut off at the edge

#### FILE-03: Crop ZIP

- File name: `crops_{YYYYMMDD-HHmmss}.zip` (creation time)
- Structure: FILE-02 images directly at the root (no folders). Duplicate names get `_2`, `_3`… before the extension
- Compression: none (store). JPEG is already compressed, so speed comes first

#### FILE-04: Response header settings

`web/public/serve.json` defines the following (`serve` reads `dist/serve.json`).

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(self)`

---

## 6. Storage design

### 6-1. Storage used

| Storage type | Product / technology | Use | Reason |
| --- | --- | --- | --- |
| Static files | Files in the container / browser HTTP cache | HTML, JS, WASM, model weights | Unchanged |
| JS heap (memory) | `Blob` / Object URL / React state | Gallery, settings, tracking state | The requirements allow losing them on reload (4-4) and require that nothing is written to storage (5-3-2) |
| WASM linear memory | Rust | Model and tensors during inference | Unchanged |

- **Not used**: localStorage, sessionStorage, IndexedDB, cookies, Cache API
- **Memory estimate**: one crop is about 10 to 300KB as JPEG (the largest being an object that nearly fills the frame at 1280×720). The limit of 200 images should give at most about 60MB. Creating a ZIP temporarily uses about twice that

### 6-2. Data model

There is no persistent data. The main in-memory data structures are shown.

```mermaid
erDiagram
  AUTO_CROP_SETTINGS ||--o{ GALLERY_ITEM : "adds objects that match"
  TRACKER ||--o{ TRACK : "objects being tracked"
  FRAME ||--o{ DETECTION : "result of detect()"
  DETECTION ||--o| GALLERY_ITEM : "cropped if newly appeared"

  AUTO_CROP_SETTINGS {
    boolean enabled "auto-crop ON/OFF"
    stringSet targetClasses "target class names (subset of COCO-80)"
    number threshold "0.25-0.95, initial 0.50"
    string facingMode "environment / user"
  }
  FRAME {
    number frameId PK "sequence number"
    ImageBitmap bitmap "full resolution (only while auto-crop is ON)"
    number capturedAt "capture time, epoch ms"
  }
  DETECTION {
    numberArray bbox "x1,y1,x2,y2 normalized 0-1"
    string label "COCO-80 class name"
    number confidence "0.0-1.0"
  }
  TRACKER {
    number nextTrackId "next track ID"
  }
  TRACK {
    number trackId PK "sequence number"
    string label "class name"
    numberArray bbox "last matched bbox"
    number missedFrames "consecutive undetected frames (removed at 15)"
  }
  GALLERY_ITEM {
    string id PK "crypto.randomUUID()"
    Blob blob "JPEG"
    string objectUrl "for the thumbnail and individual download"
    string label "class name"
    number confidence "0.0-1.0"
    number capturedAt "capture time, epoch ms"
    string fileName "FILE-02 naming rule"
    number width "px"
    number height "px"
  }
```

### 6-3. Definitions of the main data structures

**GalleryItem** (one gallery entry)

| Item | Type | Constraint | Description |
| --- | --- | --- | --- |
| id | string | Required, unique | `crypto.randomUUID()` |
| blob | Blob | Required, `image/jpeg` | Crop image |
| objectUrl | string | Required | `URL.createObjectURL(blob)`. Released on deletion |
| label | string | Required, COCO-80 | Class name |
| confidence | number | 0.25 to 1.0 | Confidence at the time of the crop |
| capturedAt | number | Required | Capture time of the frame (epoch ms) |
| fileName | string | Required | FILE-02 naming rule |
| width / height | number | ≥ 1 | Size of the crop in px |

**Whole gallery**: `GalleryItem[]` (newest first), limited to 200 items (constant `GALLERY_LIMIT`)

**Track** (an object being tracked)

| Item | Type | Constraint | Description |
| --- | --- | --- | --- |
| trackId | number | Unique | Sequence number |
| label | string | COCO-80 | Matched only within the same class |
| bbox | [number, number, number, number] | 0 to 1 | bbox of the last matched detection |
| missedFrames | number | 0 to 15 | Removed on reaching 15 (constant `TRACK_MAX_MISSED`) |

**AutoCropSettings**

| Item | Type | Initial value | Description |
| --- | --- | --- | --- |
| enabled | boolean | false | Auto-crop ON/OFF |
| targetClasses | Set\<string\> | Empty | Target classes |
| threshold | number | 0.50 | 0.25 to 0.95 in steps of 0.05 |
| facingMode | 'environment' \| 'user' | 'environment' | Camera in use |

- The list of COCO-80 class names is held on the TS side as the constant `COCO_CLASSES` (for the class selection UI). **It must have the same order and spelling as the label table in Rust `yolo/image_ops.rs`** (for example `cell phone`, `hair drier`)

---

## 7. Non-functional design

### 7-1. Performance

| Requirement (5-2-2) | Design measure |
| --- | --- |
| At least 5 FPS on PC / 2 FPS on phones | Inference still runs in the Worker, one frame at a time. The frame is scaled down to a long side of 640px on the inference canvas before sending (full resolution is never sent) |
| Auto-crop lowers FPS by at most 20% | No `ImageBitmap` is created while auto-crop is OFF. Cropping and JPEG encoding (`canvas.toBlob`) are asynchronous and do not delay the next frame. The tracker is light enough at O(detections × tracks) |
| At most 0.5 seconds from the check to the gallery | Crops only on frames with new appearances. JPEG encoding uses the browser's native encoder |
| ZIP of 200 images within 10 seconds | Created uncompressed (store). The button is disabled during creation to prevent a second run |
| First view within 10 seconds | The default model is about 5.3MB (YOLO11n). Only the selected model is fetched. "Loading model…" is shown while preparing |
| Memory | The gallery is limited to 200 items. Object URLs are released on deletion and unmount. `ImageBitmap` objects are `close()`d as soon as they are no longer needed. Frames with an old frameId are discarded |

### 7-2. Availability

| Requirement (5-1) | Design measure |
| --- | --- |
| Best-effort operation | Stays on the free HF Space tier. No redundancy |
| No server needed after loading | Inference, cropping, ZIP creation and downloads all happen in the browser. There is no network traffic after loading |
| When the camera cannot be used | Shows a message matching the `getUserMedia` exception name (`NotAllowedError` / `NotFoundError` / `NotReadableError` / other) and points to Upload Image. Auto-crop stops |
| Model fails to load | On `error` (phase=init) from the Worker, shows the error and asks the user to reload |
| Detection fails | On `error` (phase=detect), drops that frame and continues with the next one (the loop does not stop) |
| Preventing data loss | `beforeunload` (DLG-02) and the mode switch confirmation (DLG-03) |
| Recovery | Rebuild from the repository and Dockerfile (unchanged) |

### 7-3. Security

| Requirement (5-3) | Design measure |
| --- | --- |
| No authentication; camera permission only | `getUserMedia` is called only when Live Camera is selected. `Permissions-Policy: camera=(self)` restricts use from embedding pages |
| Transport security | HTTPS provided by the HF Space. The app makes no external requests (fflate is part of the bundle) |
| Images are not sent or stored | Images are held only in memory as Blob / ImageBitmap. No code passes images to `fetch` / `XMLHttpRequest` / `sendBeacon`. Storage APIs are not used |
| Logs | Only errors and initialization status go to `console`. Images and detection results are never logged |
| Vulnerability management | The only added dependency is fflate (which has no dependencies). `npm audit` / `cargo audit` before release. Download file names are built by the app (class names come from the fixed COCO list) and never contain user input |
| Headers | COOP/COEP, nosniff, Referrer-Policy and Permissions-Policy are set through `serve.json` in FILE-04 |

---

## 8. Requirements traceability

| Requirement | Where it is covered in the design |
| --- | --- |
| F-01 Target class selection | M-01, SCR-01 "Target class list", 6-3 `COCO_CLASSES` |
| F-02 Start/stop auto-crop | M-02, SCR-01 "Auto-crop button" |
| F-03 New-appearance check and crop | M-03 / M-04, 3-3 `Tracker` / `cropToJpeg`, 3-1 frameId |
| F-04 Confidence threshold setting | M-05, 3-3 `filterTargets` |
| F-05 Gallery display | M-06, SCR-01 "Gallery card" |
| F-06 Delete / sort out | M-06, DLG-01 |
| F-07 Individual download | M-07, FILE-02 |
| F-08 Bulk ZIP download | M-07, FILE-03, 3-3 `buildZip` |
| F-09 Camera switching | M-08, SCR-01 "Switch camera" |
| F-10 Leave warning | M-09, DLG-02 (+ DLG-03) |
| F-11 Gallery limit | M-06, SCR-01 "Limit notice" |
| O-05 Feedback on capture | Out of scope this time (to be considered in the detailed design if there is room) |
| O-06 Inference speed display | SCR-01 "FPS display" (included this time) |
| O-01 to O-04 | Out of scope this time |
| 5-1 Availability | 7-2 |
| 5-2 Performance | 7-1 |
| 5-3 Security | 7-3, FILE-04 |

---

## 9. Notes for the detailed design

- Split up `Camera.tsx` (camera control hook / frame loop / display). Make the box display in `App.tsx` a separate component that supports highlighting
- Matching the inference canvas size to the video's aspect ratio also changes the shape of the model input on the Rust side (long side 640, short side a multiple of 32). Check the effect on detection accuracy on a real device (phone in portrait)
- Whether to mirror the front camera preview (**not mirrored** this time, because mirroring makes it harder to relate boxes to crops)
- Prepare video material showing the target classes for Playwright's fake camera (y4m/mjpeg)
- The existing `ImageDetector.tsx` depended on `onDetections`, so the Worker was sometimes recreated. Resolved by moving it to the shared `useDetectorWorker` (2026-12-26)
