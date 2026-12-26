# 詳細設計書：カメラ検出オブジェクトの自動クロップ機能

- 作成日: 2026-12-04
- 対象: objectdetectionbyyolo（YOLOv8n / YOLO11n × Rust/Candle → WebAssembly × React）
- 入力資料: `docs/specs/requirements-definition.md`（承認済み）、`docs/specs/basic-design.md`（承認済み）
- ステータス: 承認済み（2026-12-05）
- 更新: 2026-12-05 実装結果を反映（`changes/20261205-auto-crop/`）
- 更新: 2026-12-26 YOLO11n の追加とモデル切り替えを反映（`changes/20261226-yolo11-model-switch/`）

> サーバー API・DB はないため、`docs/specs/api/openapi.yaml` は作らない。「API」はメインスレッドと Worker 間のメッセージと、TS モジュールの関数インターフェースを指す。
> Rust/WASM の推論部の構成は 2-6 を参照（モデル切り替えで追加）。

---

## 1. 処理シーケンス

### 1-1. シーケンス図

#### SEQ-01: モデル初期化（E-01）

```mermaid
sequenceDiagram
  participant CM as CameraMode
  participant HW as useDetectorWorker
  participant W as worker.ts
  participant Wasm as WASM(lib.rs)
  participant Host as 静的配信

  CM->>HW: マウント / model の変更（status = 'loading'）
  HW->>W: new Worker(worker.ts, {type: 'module'})
  HW->>W: postMessage({type: 'init', modelPath: MODELS[model].path, modelType: model})
  W->>Wasm: initWasm()
  W->>Wasm: init(modelPath, modelType)
  Wasm->>Host: fetch(modelPath)
  alt 成功
    Wasm-->>W: Ok
    W-->>HW: {type: 'ready'}
    HW->>CM: status = 'ready' → フレームループ開始（SEQ-02）
  else 取得・ロード失敗
    Wasm-->>W: Err(JsValue)
    W-->>HW: {type: 'error', phase: 'init', message}
    HW->>CM: status = 'error' → MSG-E01 を表示
  end
  Note over CM,HW: アンマウント時と model の変更時に worker.terminate()
```

#### SEQ-02: フレームループと自動クロップ（E-02 / M-03 / M-04 / M-06）

```mermaid
sequenceDiagram
  participant FL as useFrameLoop
  participant V as video
  participant W as worker.ts
  participant AC as handleResult（CameraMode）
  participant TR as Tracker
  participant CR as cropToJpeg
  participant G as useGallery

  FL->>FL: frameId = nextFrameId++、capturedAt = Date.now()
  alt 自動クロップ ON
    FL->>V: createImageBitmap(video)（元解像度）
    FL->>FL: 推論キャンバスに bitmap を縮小描画
  else OFF
    FL->>FL: 推論キャンバスに video を縮小描画（bitmap なし）
  end
  FL->>FL: getImageData → inFlight = {frameId, bitmap, capturedAt}
  FL->>W: {type: 'detect', frameId, imageData, width, height}（transfer）
  W-->>FL: {type: 'detections', frameId, detections}
  FL->>AC: onResult(detections, inFlight)
  AC->>AC: setDetections（ボックス表示更新）
  opt bitmap あり かつ 自動クロップ ON
    AC->>TR: update(filterTargets(detections, targets, threshold))
    TR-->>AC: newDetections
    AC->>AC: 残り枠 = GALLERY_LIMIT − 件数 − 処理中の件数 で切り詰め
    par 新規ごと（非同期・ループは待たない）
      AC->>CR: cropToJpeg(bitmap, bbox)
      CR-->>AC: {blob, width, height}
      AC->>G: add(GalleryItem)
    end
    AC->>AC: 全クロップ完了後に bitmap.close()
  end
  opt bitmap あり かつ クロップなし
    AC->>AC: bitmap.close()
  end
  FL->>FL: requestAnimationFrame(sendFrame)（次フレーム）
```

#### SEQ-03: 検出エラーからの継続

```mermaid
sequenceDiagram
  participant FL as useFrameLoop
  participant W as worker.ts
  FL->>W: {type: 'detect', frameId}
  W-->>FL: {type: 'error', phase: 'detect', frameId, message}
  FL->>FL: logger.warn、inFlight.bitmap?.close()、inFlight = null
  FL->>FL: requestAnimationFrame(sendFrame)（ループを止めない）
```

#### SEQ-04: カメラ起動・切り替え（M-08）

```mermaid
sequenceDiagram
  participant UI as AutoCropPanel
  participant CS as useCameraStream
  participant MD as navigator.mediaDevices
  participant V as video
  participant CM as CameraMode

  CS->>CS: generation++（古い要求を無効化）
  CS->>MD: getUserMedia({video: {facingMode: {ideal}, width: {ideal: 1280}, height: {ideal: 720}}, audio: false})
  alt 成功
    MD-->>CS: stream
    alt generation が古い
      CS->>CS: stream の全トラックを stop()（破棄）
    else 最新
      CS->>V: srcObject = stream
      CS->>MD: enumerateDevices()
      CS->>CS: canSwitch = videoinput 数 ≥ 2
    end
  else 失敗
    CS->>CS: error = classifyCameraError(e)
    CS->>CM: 自動クロップを停止、MSG-E02〜E05 を表示
  end
  UI->>CS: switchCamera()
  CS->>CS: 今の stream の全トラックを stop()
  CS->>CS: facingMode を反転 → 上記の起動処理
  CS->>CM: onStreamChanged() → tracker.reset()
```

#### SEQ-05: 自動クロップの開始/停止（M-02 / F-11）

```mermaid
sequenceDiagram
  participant UI as AutoCropPanel
  participant CM as CameraMode
  participant TR as Tracker
  UI->>CM: 開始ボタン
  CM->>CM: canStart を確認（ready、カメラ正常、対象 ≥ 1、件数 < 上限）
  CM->>TR: reset()
  CM->>CM: enabled = true、limitNotice = false
  UI->>CM: 停止ボタン
  CM->>CM: enabled = false（処理中のクロップは完了させ、ギャラリーに追加する）
  Note over CM: ギャラリー追加後に件数 ≥ GALLERY_LIMIT なら enabled = false、limitNotice = true（MSG-W01）
```

#### SEQ-06: ギャラリーの削除・ダウンロード（M-06 / M-07）

```mermaid
sequenceDiagram
  participant GC as CropGallery
  participant G as useGallery
  participant Z as buildZip
  participant D as triggerDownload

  GC->>G: remove(id)
  G->>G: URL.revokeObjectURL(item.objectUrl) → 一覧から外す
  GC->>GC: window.confirm(MSG-C01)
  alt OK
    GC->>G: clear() → 全 objectUrl を解放
  end
  GC->>D: triggerDownload(item.objectUrl, item.fileName)（個別）
  GC->>GC: zipping = true（ボタン無効、MSG-I04）
  GC->>Z: buildZip(items)
  alt 成功
    Z-->>GC: Blob(application/zip)
    GC->>D: triggerDownload(blob, buildZipName(new Date()))
  else 失敗
    GC->>GC: MSG-E06 を表示（ギャラリーは残す）
  end
  GC->>GC: zipping = false
```

#### SEQ-07: モード切り替えと離脱警告（DLG-02 / DLG-03）

```mermaid
sequenceDiagram
  participant App
  participant CM as CameraMode
  participant BU as useBeforeUnload
  CM->>App: onGalleryCountChange(items.length)
  CM->>BU: useBeforeUnload(items.length > 0)
  BU->>BU: true の間だけ window に beforeunload を登録（preventDefault と returnValue 設定）
  App->>App: Upload Image ボタン
  alt mode = camera かつ galleryCount > 0
    App->>App: window.confirm(MSG-C02)
    alt キャンセル
      App->>App: 何もしない
    end
  end
  App->>App: setMode('image') → CameraMode アンマウント（後片付け）
```

### 1-2. アクティビティ図

#### ACT-01: `Tracker.update`（新規出現の判定）

```mermaid
flowchart TD
  S(["update(dets)"]) --> P[候補ペアを作る:<br/>track × det で label が同じ かつ IoU ≥ TRACK_IOU_THRESHOLD]
  P --> Sort[IoU の降順に並べる]
  Sort --> Loop{未処理のペアあり?}
  Loop -->|あり| Used{track または det が<br/>割り当て済み?}
  Used -->|はい| Loop
  Used -->|いいえ| Assign[割り当てる:<br/>track.bbox = det.bbox、missedFrames = 0]
  Assign --> Loop
  Loop -->|なし| Miss[割り当てのない track:<br/>missedFrames++]
  Miss --> Del[missedFrames ≥ TRACK_MAX_MISSED の track を削除]
  Del --> New[割り当てのない det:<br/>新しい track を作る（missedFrames = 0）]
  New --> R([新しい track を作った det の配列を返す])
```

#### ACT-02: 検出結果の処理 `handleResult`

```mermaid
flowchart TD
  S([detections 受信]) --> M{frameId が inFlight と一致?}
  M -->|いいえ| Warn["logger.warn して無視する（inFlight も次フレーム要求もそのまま）"]
  M -->|はい| Ov[setDetections（ボックス表示）]
  Ov --> B{bitmap あり かつ enabled?}
  B -->|いいえ| C1[bitmap があれば close] --> Next
  B -->|はい| F[filterTargets]
  F --> T[tracker.update → newDets]
  T --> L[残り枠で newDets を切り詰める]
  L --> E{newDets が空?}
  E -->|はい| C1
  E -->|いいえ| Crop[各 det を cropToJpeg（非同期）<br/>pendingCrops += n]
  Crop --> Next([次フレームを要求])
  Crop -.->|Promise.allSettled 完了| Done["bitmap.close()、pendingCrops −= n<br/>成功分を gallery.add、失敗分は logger.warn"]
  Done -.-> Lim{件数 ≥ GALLERY_LIMIT?}
  Lim -.->|はい| Stop[enabled = false、limitNotice = true]
```

---

## 2. クラス設計

React の関数コンポーネント・カスタムフック・純粋関数モジュールで構成する。クラス（`class` 構文）は `Tracker` だけとする。

### 2-1. クラス図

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

### 2-2. クラス・モジュール一覧

| 名前 | 配置 | 責務 | 主な依存 | 新規/変更 |
| --- | --- | --- | --- | --- |
| App | `web/src/App.tsx` | モード切り替え、ヘッダー（プライバシー表示 M-10）、DLG-03（CameraMode から通知されたギャラリー件数で判定） | CameraMode, ImageDetector, ModelSelector, BoundingBoxOverlay, DetectionCrops | 変更 |
| ModelSelector | `web/src/components/ModelSelector.tsx` | モデルの選択と推論時間の表示（F-12）。選択中のモデルは App が持つ | constants | 新規 |
| CameraMode | `web/src/components/CameraMode.tsx` | SCR-01 のコンテナ。フック群を組み合わせ、自動クロップの設定・状態と `handleResult` を持つ | 下記フック、Tracker、crop、fileName | 新規（`Camera.tsx` を置き換え） |
| CameraView | `web/src/components/CameraView.tsx` | `<video>` と推論用 `<canvas>`（非表示）。映像の縦横比に合わせたコンテナ | — | 新規 |
| BoundingBoxOverlay | `web/src/components/BoundingBoxOverlay.tsx` | ボックス描画。`isHighlighted` が true のボックスを強調色にする | — | `App.tsx` から移動・変更 |
| AutoCropPanel | `web/src/components/AutoCropPanel.tsx` | 状態・FPS・開始/停止・カメラ切替・しきい値・ClassSelector | ClassSelector | 新規 |
| ClassSelector | `web/src/components/ClassSelector.tsx` | 検索・チェックリスト・全選択/全解除 | `COCO_CLASSES` | 新規 |
| CropGallery | `web/src/components/CropGallery.tsx` | 件数・ZIP・全削除（DLG-01）・カード一覧・ZIP エラー表示。`zipping` / `zipError` の UI 状態を持つ（3-1 の例外） | GalleryCard, zip, download | 新規 |
| GalleryCard | `web/src/components/GalleryCard.tsx` | サムネイル・ラベル・時刻・個別DL・削除 | download, time | 新規 |
| StatusBanner | `web/src/components/StatusBanner.tsx` | 情報・警告・エラーの帯表示（文言は messages から） | messages | 新規 |
| useDetectorWorker | `web/src/hooks/useDetectorWorker.ts` | Worker の生成・初期化・状態・メッセージ振り分け・終了 | worker.ts | 新規 |
| useCameraStream | `web/src/hooks/useCameraStream.ts` | ストリームの取得・切り替え・停止、エラー分類、カメラ台数 | cameraError | 新規 |
| useFrameLoop | `web/src/hooks/useFrameLoop.ts` | frameId 採番、bitmap の保持、推論用縮小、1枚ずつの送信、FPS 計測 | useDetectorWorker, detection | 新規 |
| useGallery | `web/src/hooks/useGallery.ts` | ギャラリーの reducer（add/remove/clear）、Object URL の解放 | — | 新規 |
| useBeforeUnload | `web/src/hooks/useBeforeUnload.ts` | 条件付きの `beforeunload` 登録 | — | 新規 |
| Tracker | `web/src/lib/tracker.ts` | IoU による簡易トラッキング（ACT-01） | detection | 新規 |
| detection | `web/src/lib/detection.ts` | IoU・クランプ・絞り込み・座標変換・推論サイズ計算 | — | 新規 |
| crop | `web/src/lib/crop.ts` | 切り抜きと JPEG 化 | detection | 新規 |
| fileName | `web/src/lib/fileName.ts` | ファイル名の生成と重複回避 | — | 新規 |
| zip | `web/src/lib/zip.ts` | fflate で ZIP（store）を作る | fflate, fileName | 新規 |
| download | `web/src/lib/download.ts` | `<a download>` によるダウンロード | — | 新規 |
| cameraError | `web/src/lib/cameraError.ts` | `getUserMedia` の例外をエラーコードに変換する | — | 新規 |
| logger | `web/src/lib/logger.ts` | レベル付きコンソール出力（3-3） | — | 新規 |
| time | `web/src/lib/time.ts` | `pad`（ゼロ埋め）と `formatClock`（HH:mm:ss）。fileName と GalleryCard が共有する | — | 新規（レビューで追加） |
| autoCropStatus | `web/src/lib/autoCropStatus.ts` | `deriveAutoCropStatus`（5-2 の優先順で AutoCropStatus を求める純粋関数） | — | 新規（レビューで追加） |
| cocoClasses | `web/src/lib/cocoClasses.ts` | `COCO_CLASSES`（Rust `yolo/image_ops.rs` と同じ順序・表記） | — | 新規 |
| constants | `web/src/constants.ts` | パラメータ（5-1） | — | 新規 |
| messages | `web/src/messages.ts` | 表示メッセージ（5-3） | — | 新規 |
| vite-env | `web/src/vite-env.d.ts` | `import.meta.env` の型（`vite/client`） | — | 新規 |
| types | `web/src/types.ts` | `Detection`、Worker メッセージ型、`GalleryItem` など | — | 変更 |
| worker | `web/src/worker.ts` | frameId の受け渡し、`error` 応答 | web/pkg/yolo_wasm | 変更 |
| ImageDetector | `web/src/ImageDetector.tsx` | 既存。`error` 受信で `busy` を解除し、phase=init なら MSG-E01、detect なら MSG-E07 を出す。検出成功時と新しいファイル選択時にエラー表示を消す。Worker 処理は `useDetectorWorker` を使う。モデル切り替え後、準備ができたら表示中の画像を検出し直す。要求ごとに frameId を付け、検出中に別の画像が選ばれたら前の画像の応答を無視する。`children`（BoundingBoxOverlay）は `.image-frame` の中で画像に重ねる | useDetectorWorker | 変更（軽微） |
| DetectionCrops | `web/src/DetectionCrops.tsx` | 既存のまま | — | なし |
| Camera | `web/src/Camera.tsx` | **削除**（CameraMode / CameraView / useFrameLoop に分ける） | — | 削除 |

### 2-3. 型定義（`web/src/types.ts`）

```ts
export type Bbox = [number, number, number, number]; // x1,y1,x2,y2（0-1 正規化）

export interface Detection {            // Rust lib.rs の Detection と一致させる（変更なし）
  bbox: Bbox;
  label: string;
  confidence: number;
}

// ---- Worker メッセージ ----
export type ModelId = 'v8n' | '11n'; // Rust の Model::load と一致させる

export type WorkerRequest =
  | { type: 'init'; modelPath: string; modelType: ModelId }
  | { type: 'detect'; frameId?: number; imageData: Uint8Array; width: number; height: number };

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'detections'; frameId?: number; detections: Detection[]; inferenceMs?: number }
  | { type: 'error'; phase: 'init' | 'detect'; message: string; frameId?: number };

// ---- 画面側 ----
export type FacingMode = 'environment' | 'user';
export type WorkerStatus = 'loading' | 'ready' | 'error';
export type AutoCropStatus = 'loading' | 'stopped' | 'running' | 'limit' | 'error';
export type CameraErrorCode =
  | 'CAMERA_UNSUPPORTED' | 'CAMERA_DENIED' | 'CAMERA_NOT_FOUND' | 'CAMERA_IN_USE' | 'CAMERA_UNKNOWN';

export interface PendingFrame {
  frameId: number;
  capturedAt: number;          // epoch ms
  bitmap: ImageBitmap | null;  // 自動クロップ ON のときだけ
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

### 2-4. 主要な関数・フックの仕様

#### `lib/detection.ts`

| 関数 | シグネチャ | 仕様 |
| --- | --- | --- |
| `clampBbox` | `(b: Bbox) => Bbox` | 各値を [0,1] に収める。x1>x2 / y1>y2 なら入れ替える |
| `iou` | `(a: Bbox, b: Bbox) => number` | 交差面積 / 和集合面積。和集合が 0 なら 0 |
| `filterTargets` | `(dets: Detection[], targets: ReadonlySet<string>, threshold: number) => Detection[]` | `targets.has(label) && confidence >= threshold` だけを残す。順序は保つ |
| `toPixelRect` | `(b: Bbox, w: number, h: number) => { sx: number; sy: number; sw: number; sh: number }` | `clampBbox` 後、`sx = floor(x1*w)`, `sy = floor(y1*h)`, `sw = max(1, ceil(x2*w) − sx)`, `sh = max(1, ceil(y2*h) − sy)`。`sx+sw ≤ w` に収める（はみ出す場合は sx を詰める） |
| `inferenceSize` | `(w: number, h: number) => { width: number; height: number }` | 長辺を `INFERENCE_LONG_SIDE`(640) にし、短辺を比率で四捨五入（最小 1）。w または h が 0 なら `{640, 480}` |

#### `lib/tracker.ts`

```ts
export class Tracker {
  constructor(opts?: { iouThreshold?: number; maxMissed?: number }); // 既定 TRACK_IOU_THRESHOLD / TRACK_MAX_MISSED
  update(dets: Detection[]): Detection[]; // ACT-01。新規出現の det を入力順で返す
  prune(labels: ReadonlySet<string>): void; // labels にないクラスの track を消す（対象クラス変更時）
  reset(): void;
  get size(): number;                      // テスト用
}
```

- 割り当ては貪欲法（IoU 降順）。1 track に 1 det まで
- `update([])` は全 track の `missedFrames` を増やすだけで、空配列を返す
- 計算量 O(T×D log(T×D))。T, D は数十以下を想定

#### `lib/crop.ts`

```ts
export interface CropResult { blob: Blob; width: number; height: number }
export async function cropToJpeg(src: ImageBitmap, bbox: Bbox): Promise<CropResult>;
```

- `toPixelRect(bbox, src.width, src.height)` で切り抜き範囲を決める
- `typeof OffscreenCanvas !== 'undefined'` なら `OffscreenCanvas(sw, sh)` → `drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh)` → `convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })`
- ない場合は `document.createElement('canvas')` → `toBlob(cb, 'image/jpeg', JPEG_QUALITY)` を Promise にする
- `getContext('2d')` が null、または Blob が null なら `CropError` を投げる

#### `lib/fileName.ts`

| 関数 | 仕様 | 例 |
| --- | --- | --- |
| `formatTimestamp(d: Date, withMs: boolean)` | ローカル時刻で `YYYYMMDD-HHmmss`（withMs なら `-SSS` を付ける）。各桁はゼロ埋め | `20261204-153012-123` |
| `buildFileName(label, d, confidence)` | `` `${label.trim().replace(/\s+/g, '-')}_${formatTimestamp(d, true)}_${Math.round(confidence*100)}.jpg` `` | `cell-phone_20261204-153012-123_87.jpg` |
| `buildZipName(d)` | `` `crops_${formatTimestamp(d, false)}.zip` `` | `crops_20261204-153012.zip` |
| `dedupeFileNames(names: string[])` | 2回目以降の同名に、拡張子の前で `_2`, `_3`… を付ける。付けた結果がさらに重なる場合も番号を進めて一意にする | `a.jpg, a.jpg` → `a.jpg, a_2.jpg` |

#### `lib/zip.ts`

```ts
export async function buildZip(items: readonly GalleryItem[]): Promise<Blob>;
```

- `names = dedupeFileNames(items.map(i => i.fileName))`
- `const bufs = await Promise.all(items.map(i => i.blob.arrayBuffer()))`
- `zipSync({ [names[k]]: [new Uint8Array(bufs[k]), { level: 0, mtime: new Date(items[k].capturedAt) }] … }, { level: 0 })`
- `new Blob([u8], { type: 'application/zip' })` を返す。`items` が空なら `Error` を投げる（UI 側で無効化済み）
- 並び順はギャラリーの表示順（新しい順）

#### `lib/download.ts`

```ts
export function triggerDownload(src: Blob | string, fileName: string): void;
```

- `src` が Blob なら `URL.createObjectURL` し、クリック後 `DOWNLOAD_REVOKE_DELAY_MS`（1000ms）で `revokeObjectURL` する。文字列（既存の Object URL）は解放しない
- `<a href download>` を `document.body` に一時的に追加し、`click()` 後に取り除く

#### `lib/cameraError.ts`

```ts
export function classifyCameraError(e: unknown): CameraErrorCode;
```

| 入力 | 戻り値 |
| --- | --- |
| `navigator.mediaDevices?.getUserMedia` が未定義（非セキュアコンテキストなど）。呼び出し側で判定して直接このコードにする | `CAMERA_UNSUPPORTED` |
| `DOMException.name` が `NotAllowedError` / `SecurityError` | `CAMERA_DENIED` |
| `NotFoundError` / `OverconstrainedError` | `CAMERA_NOT_FOUND` |
| `NotReadableError` / `AbortError` | `CAMERA_IN_USE` |
| その他 | `CAMERA_UNKNOWN` |

#### `hooks/useDetectorWorker.ts`

```ts
export interface DetectorHandlers {
  onDetections?: (frameId: number | undefined, dets: Detection[]) => void;
  onDetectError?: (frameId: number | undefined, message: string) => void;
}
export interface DetectorOptions {
  model: ModelId;
  errorLimit?: number; // 既定は DETECT_ERROR_LIMIT
  onInferenceTime?: (ms: number) => void;
}
export function useDetectorWorker(options: DetectorOptions): {
  status: WorkerStatus;
  detect(req: DetectRequest): void; // buffer を transfer して送る
  handlersRef: React.MutableRefObject<DetectorHandlers>;
};
```

- マウント時に Worker を作って `init` を送る。アンマウント時に `terminate()`
- `model` が変わったら Worker を終了して作り直す。前のモデルの WASM メモリを解放し、処理中だった応答も届かないようにするため
- status は対象の model と組で持つ。切り替え直後の描画から `loading` になり、準備前の Worker に `detect` を送らない
- 画面に出す文言は status から決めるため、エラー文字列は返さない（詳細は logger に出す）
- 検出失敗（`error` phase=detect）の連続回数をフック内で数え、`errorLimit`（既定 `DETECT_ERROR_LIMIT`）に達したら status=error にする。`detections` を受け取ったら 0 に戻す。ImageDetector は上限なしとし、画像ごとの失敗をモデルの失敗と扱わない
- ハンドラーは ref で持ち、Worker の作り直しを起こさない（既存 `ImageDetector` の問題を避ける）

#### `hooks/useCameraStream.ts`

```ts
export function useCameraStream(videoRef: React.RefObject<HTMLVideoElement>, onStreamChanged: () => void): {
  facingMode: FacingMode;
  canSwitch: boolean;
  error: CameraErrorCode | null;
  videoSize: { width: number; height: number } | null; // loadedmetadata 後の videoWidth/Height
  switchCamera(): void;
};
```

- SEQ-04 のとおり。`generation` カウンタ（ref）で古い要求を捨てる
- `switchCamera` は起動中（取得待ち）なら何もしない
- アンマウント時に全トラックを `stop()` し、`video.srcObject = null` にする

#### `hooks/useFrameLoop.ts`

```ts
export function useFrameLoop(params: {
  videoRef: React.RefObject<HTMLVideoElement>;
  canvasRef: React.RefObject<HTMLCanvasElement>;
  worker: ReturnType<typeof useDetectorWorker>;
  captureBitmapRef: React.MutableRefObject<boolean>; // 自動クロップ ON の最新値
  onResult: (dets: Detection[], frame: PendingFrame) => void; // frame.bitmap の所有権は onResult に移る
}): { fps: number };
```

- `worker.status === 'ready'` になったらループを始め、アンマウントで `cancelAnimationFrame` し、`inFlight.bitmap?.close()` する
- `sendFrame`（async）:
  1. `video.readyState < HAVE_ENOUGH_DATA` または `videoWidth === 0` なら rAF で再試行する
  2. `{width, height} = inferenceSize(video.videoWidth, video.videoHeight)`。canvas のサイズが違えば設定し直す
  3. `captureBitmapRef.current` なら `bitmap = await createImageBitmap(video)`、`ctx.drawImage(bitmap, 0, 0, width, height)`。そうでなければ `ctx.drawImage(video, …)`
  4. `getImageData` → `inFlight = { frameId, capturedAt, bitmap }` → `worker.detect({ frameId, … })`
  5. 例外（`createImageBitmap` 失敗など）なら logger.warn、bitmap を close して rAF で再試行する
- frameId の採番カウンタは ref に持ち、effect の再実行（StrictMode を含む）をまたいでも番号が重ならないようにする
- `onDetections`: `frameId !== inFlight?.frameId` なら古い応答なので warn して**何もしない**（`inFlight` も次フレームの要求も変えない。ここで次フレームを要求するとループが二重になるため）。一致すれば `inFlight = null` にしてから `onResult(dets, frame)` を呼び（bitmap の所有権は onResult へ。例外時は close）、rAF で `sendFrame`
- `onDetectError`: frameId が一致するときだけ SEQ-03 を行う（不一致は同様に無視）
- FPS: 応答数を数え、`FPS_WINDOW_MS`（1000ms）ごとに `setFps(count * 1000 / 経過ms)` で更新する（state の更新は1秒に1回）

#### `hooks/useGallery.ts`

```ts
type GalleryAction =
  | { type: 'add'; item: GalleryItem }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

// add アクションは { type: 'add'; item: GalleryItem; limit: number }（limit 必須）
export function galleryReducer(state: readonly GalleryItem[], action: GalleryAction): GalleryItem[]; // 純粋関数（テスト対象）
export function useGallery(limit = GALLERY_LIMIT): {
  items: GalleryItem[];
  count(): number; // 同期で件数を返す（まだ描画されていない追加も含む）
  add(item: GalleryItem): boolean; // 上限またはアンマウント後なら追加せず objectUrl を解放して false
  remove(id: string): void;
  clear(): void;
};
```

- `add` は先頭に追加する（新しい順）。**上限の判定は reducer だけで行う**（`state.length >= limit` なら同じ state を返す）。`useGallery.add` は reducer が state を変えなかったことで拒否を知り、Object URL を解放する
- 一覧の正本は ref に持ち、state はその写しとする（`handleResult` が非同期のクロップ完了時に正しい件数を読むため）
- Object URL の解放（副作用）は reducer の外、`add` / `remove` / `clear` の中と、アンマウント時の後片付けで行う

#### `hooks/useBeforeUnload.ts`

```ts
export function useBeforeUnload(enabled: boolean): void;
```

#### `components/CameraMode.tsx`（`handleResult` の仕様）

- 持つ状態: `detections`、`settings`（enabled / targetClasses / threshold）、`limitNotice`、`cropError`
- ref: `tracker = useRef(new Tracker())`、`settingsRef`（最新設定）、`pendingCropsRef`（処理中のクロップ数）、`captureBitmapRef`（= settings.enabled）
- `handleResult(dets, frame)`: ACT-02 のとおり
  - 残り枠 = `GALLERY_LIMIT − items.length − pendingCropsRef.current`。0 以下なら切り抜かず、bitmap を close する
  - 各クロップの GalleryItem: `id = crypto.randomUUID()`、`fileName = buildFileName(label, new Date(frame.capturedAt), confidence)`、`objectUrl = URL.createObjectURL(blob)`
  - `crypto.randomUUID` がない環境（非セキュアコンテキスト）は、そもそもカメラが使えないので考えない
- `canStart = worker.status === 'ready' && !camera.error && targetClasses.size > 0 && items.length < GALLERY_LIMIT`
- `targetClasses` が変わったら `tracker.prune(targetClasses)` を呼ぶ
- `items.length` が変わったら `onGalleryCountChange(items.length)`、`useBeforeUnload(items.length > 0)`
- `isHighlighted(d) = settings.targetClasses.has(d.label) && d.confidence >= settings.threshold`
- 状態表示は `deriveAutoCropStatus({ workerStatus, cameraFailed, limitReached, enabled })` で求める
- `tracker.update` は新規出現をすべて追跡に登録する。そのうち残り枠を超えた分と切り抜きに失敗した分は、映り続けている間は再取得しない（要件 4-3 (1) で許容）
- 再描画の抑制: 前回も今回も検出が空なら `setDetections` で前の配列を返して再描画しない。AutoCropPanel・ClassSelector・CropGallery・GalleryCard は `React.memo` にし、渡すコールバック（onToggle / onSelectedChange / onThresholdChange）は `useCallback` で参照を固定する

### 2-5. 画面コンポーネントの構成

```
App
├─ header: タイトル / プライバシー表示（MSG-I01）/ モード切替
├─ [mode=camera] CameraMode
│   ├─ StatusBanner（モデル読み込み・カメラエラー・上限・クロップ/ZIP エラー）
│   ├─ .camera-layout
│   │   ├─ .camera-wrapper（style: --ar = videoWidth/videoHeight）
│   │   │   ├─ CameraView（video: object-fit contain / canvas: display none）
│   │   │   └─ BoundingBoxOverlay（強調あり）
│   │   └─ AutoCropPanel
│   │       ├─ 状態・FPS / 開始・停止 / カメラ切替
│   │       ├─ しきい値スライダー
│   │       └─ ClassSelector（<details> で折りたたみ。PC では初期で開く）
│   └─ CropGallery → GalleryCard × N
└─ [mode=image] ImageDetector + BoundingBoxOverlay + DetectionCrops（既存）
```

**レイアウト CSS（`App.css` に追加）**

- `.camera-layout`: `display: grid; gap: 1rem;`。`@media (min-width: 900px)` で `grid-template-columns: minmax(0, 640px) 320px;`
- `.camera-wrapper`: `aspect-ratio: var(--ar, 4/3); width: min(100%, 640px, calc(70vh * var(--ar, 1.3333)));`。`video` は `object-fit: contain`
- `.crop-grid`（既存）を流用。カード幅は 140px、サムネイルは `object-fit: contain; height: 120px`
- 強調ボックス: 通常 `#00ff00`、強調 `#ff9800`（太さ 3px）

### 2-6. Rust 推論部（`rust/src/yolo/`）

| ファイル | 責務 |
| --- | --- |
| `mod.rs` | `Model`（`V8` / `V11`）。`Model::load(model_type, weights)` と `detect` |
| `blocks.rs` | 共通部品（ConvBlock、Bottleneck、C2f、SPPF、深さ方向畳み込み） |
| `head.rs` | 検出ヘッド（DFL、アンカー、ボックスへの変換）。クラス分岐の構成だけがモデルで違う |
| `image_ops.rs` | レターボックス（長辺 640、短辺は 32 の倍数まで余白を足す）、しきい値判定、NMS、`COCO_CLASSES` |
| `v8.rs` / `v11.rs` | 各モデルの層の定義 |

- バッチ正規化はロード時に畳み込みへ統合し、推論時の計算を減らす
- 深さ方向畳み込みは専用の実装を使う。Candle の CPU 版 `conv2d` はグループごとに別々の畳み込みを行うため、チャンネル数だけ繰り返すと遅い
- 入力は正方形にせず、余白を最大ストライド 32 の倍数までに抑える。余白も計算量に含まれるため、16:9 の映像を 640×640 にすると約 4 割が無駄になる
- SiLU は専用の近似計算を使う。Candle の実装は 1 要素ずつ `expf` を呼ぶため、推論時間の約 2 割を占めていた
- SPPF の最大値プーリングは端の値を繰り返して余白を埋める。ゼロで埋めると負の値より大きくなり、Ultralytics の出力とずれる

---

## 3. 実装方針

### 3-1. プロジェクト構成

```
web/
├── public/
│   ├── yolo11n.safetensors      # Git LFS（初期モデル）
│   ├── yolov8n.safetensors      # Git LFS（既存）
│   └── serve.json               # 新規: 本番ヘッダー（FILE-04）
├── src/
│   ├── App.tsx / App.css / main.tsx
│   ├── constants.ts / messages.ts / types.ts
│   ├── worker.ts
│   ├── ImageDetector.tsx / DetectionCrops.tsx   # 既存（SCR-02）
│   ├── components/              # 表示（状態は props で受け取る。CameraMode だけがコンテナ）
│   ├── hooks/                   # 副作用（Worker・カメラ・ループ・ギャラリー・beforeunload）
│   └── lib/                     # 純粋関数・ブラウザ API の薄いラッパー（React に依存しない）
├── tests/
│   ├── unit/                    # vitest（lib/・hooks の reducer・components）
│   └── e2e/                     # Playwright（偽カメラ）
│       └── fixtures/            # 偽カメラ用の y4m 動画
├── vitest.config.ts
└── playwright.config.ts
```

**レイヤーの方針**

- `lib/` は React を import しない。DOM API を使うのは `crop` / `download` / `cameraError` だけ
- `components/`（CameraMode 以外）は副作用を持たない。Worker・カメラ・タイマーを直接触らない。例外として、**利用者の操作をきっかけにした処理**（CropGallery の ZIP 作成とダウンロード、DLG-01 の `window.confirm`、GalleryCard の個別ダウンロード）と、その部品の中だけで使う表示状態（`zipping` / `zipError`）は持ってよい
- `hooks/` が副作用の後片付け（terminate / stop / close / revoke / removeEventListener）を必ず持つ
- `Camera.tsx` は削除する。`App.tsx` の `BoundingBoxOverlay` は `components/` に移す

**依存の追加（`web/package.json`）**

| 区分 | パッケージ | 用途 |
| --- | --- | --- |
| dependencies | `fflate@^0.8` | ZIP 作成 |
| devDependencies | `vitest`、`jsdom`、`@testing-library/react`、`@testing-library/jest-dom`、`@testing-library/user-event` | 単体・結合テスト |
| devDependencies | `@playwright/test` | 総合テスト |

**scripts の追加**: `"test": "vitest run"`、`"test:e2e": "playwright test"`

### 3-2. エラー処理方針

| エラー | 発生箇所 | 検知方法 | 対応 | 表示 |
| --- | --- | --- | --- | --- |
| モデル取得・ロード失敗 | worker `init` | `error` phase=init | status=error。自動クロップは開始できない | MSG-E01 |
| 検出失敗 | worker `detect` | `error` phase=detect | そのフレームを捨てて続ける（SEQ-03）。連続 `DETECT_ERROR_LIMIT`（30）回なら status=error | 30回連続で MSG-E01 |
| Worker 自体の例外 | Worker | `worker.onerror` | status=error | MSG-E01 |
| カメラ非対応・拒否・なし・使用中 | `getUserMedia` | 例外 → `classifyCameraError` | 自動クロップ停止。SCR-02 へのリンクを出す | MSG-E02〜E05 |
| 再生中にカメラが切れた | MediaStreamTrack | `track.onended` | `CAMERA_IN_USE` として扱う | MSG-E05 |
| `createImageBitmap` 失敗 | useFrameLoop | 例外 | そのフレームを捨てて続ける | なし（warn ログ） |
| 切り抜き・JPEG 化失敗 | crop | Promise reject | その1枚を捨てる（その物体は追跡中のため再試行しない。要件 4-3 (1) で許容）。続けて動く | MSG-W02（5秒で消える） |
| 静止画の検出失敗・画像を開けない | ImageDetector | `error` phase=detect、`image.onerror` | 新しいファイルを選んだ時点で前の画像と結果を消す。busy を解除する。次の成功・新しいファイル選択で表示を消す | MSG-E07 |
| ZIP 作成失敗（メモリ不足など） | zip | 例外 | ギャラリーは残す。再実行できる | MSG-E06 |
| frameId の不一致 | useFrameLoop | 比較 | bitmap を close して次へ | なし（warn ログ） |

- **例外をそのまま画面に出さない**。画面には messages の文言を出し、詳細は logger に出す
- 非同期処理（Promise）は必ず `catch` するか `allSettled` を使う。未処理の reject を残さない
- 表示状態の優先度（StatusBanner に1つ出す）: E01 > E02〜E05 > W01 > W02 > E06（E06 はギャラリー内に別表示）

### 3-3. ログ設計方針

サーバーログはない。ブラウザのコンソールにだけ出す（`lib/logger.ts`）。

**トレーシング**

- サーバーリクエストの代わりに **frameId** を追跡キーにする。フレームに関わるログには必ず `frameId` を付ける
- 形式: `[yolo-app] 2026-12-04T15:30:12.123Z WARN frame=1532 crop failed: <message>`

**ログレベル**

| レベル | `console` | 本番での出力 | 使う場面 | 誰が何をするか |
| --- | --- | --- | --- | --- |
| DEBUG | `console.debug` | 出さない（`import.meta.env.DEV` のときだけ） | トラッカーの新規判定、カメラ切替の詳細 | 開発者が調査に使う |
| INFO | `console.info` | 出す | モデル準備完了、カメラ開始（facingMode・解像度）、ZIP 作成（件数・ms） | 不要 |
| WARN | `console.warn` | 出す | 1フレームの検出失敗、frameId 不一致、クロップ失敗、`createImageBitmap` 失敗 | 頻発する報告があれば開発者が確認する |
| ERROR | `console.error` | 出す | モデル初期化失敗、Worker 例外、カメラ取得失敗、ZIP 失敗 | 画面にも表示し、利用者に操作を促す。利用者から報告があれば開発者が再現を試みる |

- サーバー監視・アラートはない（クライアント完結のため）
- **出してはいけないもの**: 画像データ、Blob、Object URL、検出結果の一覧
- 1フレームごとの INFO 以上のログは禁止（WARN は異常時だけなので可）
- エラー時は `error.name`・`error.message`、取れる場合は `stack` を付ける

### 3-4. 禁止事項

- メインスレッドで推論しない（必ず Worker 経由）
- `detections` / `error` を受け取る前に次のフレームを送らない（同時処理は最大1フレーム）
- フレームの `ArrayBuffer` をコピーしない（transfer で渡す）
- **推論に使ったものと別のフレームから切り抜かない**（自動クロップ ON のときは必ず bitmap から推論用の画像を作る）
- `ImageBitmap` / Object URL / MediaStream / Worker を解放しないまま捨てない
- 画像・Blob を `fetch` / `XMLHttpRequest` / `sendBeacon` / WebSocket で扱わない。localStorage / sessionStorage / IndexedDB / Cookie / Cache API に書かない
- 外部 CDN からスクリプト・スタイル・フォントを読み込まない
- `Detection` 型を Rust / TS の片側だけ変更しない。`COCO_CLASSES` を `yolo/image_ops.rs` と違う順序・表記にしない
- フレームループの中で毎フレーム React state を更新するのは `detections` と推論時間（ms に丸めた値）だけにする（FPS は1秒ごと）
- 利用者の入力（検索文字列など）をファイル名に使わない

---

## 4. ストレージ物理設計

永続ストレージはない。メモリ上の配置と配信ファイルを定める。

### 4-1. 配信ファイル

| ファイル | 配置 | サイズ目安 | キャッシュ |
| --- | --- | --- | --- |
| `yolo11n.safetensors` | `web/public/` → `/yolo11n.safetensors` | 5.3MB | ブラウザの HTTP キャッシュ |
| `yolov8n.safetensors` | `web/public/` → `/yolov8n.safetensors` | 6.4MB | ブラウザの HTTP キャッシュ |
| `yolo_wasm_bg.wasm` / JS | Vite バンドル（ハッシュ付き） | — | 長期キャッシュ |
| `serve.json` | `web/public/` → `dist/serve.json` | 1KB 未満 | `serve` が読む（配信設定） |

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

> 注意: HF Space は Space ページ内の iframe でアプリを表示する。`camera=(self)` と COEP によって iframe 内でカメラが使えなくなる可能性があるため、実装時に **HF Space 上で確認する**。使えない場合は `Permissions-Policy` を外す（直接 URL `*.hf.space` で開く案内も検討する）。

### 4-2. メモリ上の状態

| 状態 | 保持場所 | 物理形式 | 上限・制約 | 生成 | 破棄 |
| --- | --- | --- | --- | --- | --- |
| ギャラリー | `useGallery`（useReducer）+ ref | `GalleryItem[]`（新しい順） | `GALLERY_LIMIT` = 200 件 | クロップ完了時 | 削除・全削除・アンマウント（`revokeObjectURL`） |
| クロップ画像 | `GalleryItem.blob` | `Blob`（image/jpeg） | 1件 ≈ 10〜300KB | `cropToJpeg` | ギャラリーから外れたとき（GC） |
| 処理中フレーム | `useFrameLoop` ref | `PendingFrame` | 同時に1つ（＋クロップ中の bitmap） | `sendFrame` | `onResult` 側で `close()` |
| 追跡 | `Tracker`（ref） | `Track[]` | 実質数十件 | `update` | 消失・`reset`・`prune` |
| 設定 | `CameraMode` state + ref | `AutoCropSettings` | — | 初期値（5-1） | アンマウント |
| モデル | WASM `thread_local! MODEL` | — | — | `init` | Worker の終了 |

**検索・索引（インデックス）**: ギャラリーは最大 200 件で、操作は「先頭に追加」「id で削除」「全件の表示・ZIP」だけなので、配列の線形探索（O(n)）で十分とし、`Map` などの索引は持たない。Tracker も同様に線形とする。

**制約（実装で守る不変条件）**

- `items.length ≤ GALLERY_LIMIT`
- `items` 内の `id` は一意。`objectUrl` は items にある間だけ有効
- `threshold ∈ [THRESHOLD_MIN, THRESHOLD_MAX]`、`THRESHOLD_STEP` 刻み
- `targetClasses ⊆ COCO_CLASSES`
- 同時に処理するフレームは最大1つ（`inFlight` が null でないときは送らない）

---

## 5. 各種一覧

### 5-1. パラメータ一覧（`web/src/constants.ts`）

ビルド時の定数とする（環境変数は使わない）。

| 定数名 | 値 | 説明 | 根拠 |
| --- | --- | --- | --- |
| `MODELS` | `v8n`: YOLOv8n、`/yolov8n.safetensors`<br/>`11n`: YOLO11n、`/yolo11n.safetensors` | モデルごとの表示名と重みのパス | 要件 F-12 |
| `DEFAULT_MODEL` | `'11n'` | 初期のモデル | v8n より速く、精度も高いため |
| `INFERENCE_LONG_SIDE` | `640` | 推論用キャンバスの長辺（px） | 基本設計 2-3 |
| `CAMERA_IDEAL_WIDTH` / `CAMERA_IDEAL_HEIGHT` | `1280` / `720` | `getUserMedia` の希望解像度（元解像度の切り抜き用） | 要件 4-3 (2) |
| `DEFAULT_FACING_MODE` | `'environment'` | 初期のカメラ | 既存 |
| `THRESHOLD_MIN` / `THRESHOLD_MAX` / `THRESHOLD_STEP` | `0.25` / `0.95` / `0.05` | しきい値の範囲と刻み | F-04 |
| `THRESHOLD_DEFAULT` | `0.5` | しきい値の初期値 | F-04 |
| `TRACK_IOU_THRESHOLD` | `0.3` | 同一物体とみなす IoU | 4-3 (1) |
| `TRACK_MAX_MISSED` | `15` | 消失とみなす連続未検出フレーム数 | 4-3 (1) |
| `GALLERY_LIMIT` | `200` | ギャラリーの上限 | F-11 |
| `JPEG_QUALITY` | `0.92` | JPEG 品質 | 4-3 (2) |
| `FPS_WINDOW_MS` | `1000` | FPS の計測間隔 | O-06 |
| `DETECT_ERROR_LIMIT` | `30` | 連続検出失敗でエラー扱いにする回数 | 3-2 |
| `DOWNLOAD_REVOKE_DELAY_MS` | `1000` | 一時 Object URL を解放するまでの時間 | 2-4 |
| `TRANSIENT_MESSAGE_MS` | `5000` | 一時メッセージ（W02）の表示時間 | 3-2 |
| `LAYOUT_BREAKPOINT_PX` | `900` | PC/スマホのレイアウト切り替え幅（CSS と一致させる） | 基本設計 2-3 |
| （Rust 側・変更なし）conf / IoU | `0.25` / `0.45` | WASM 内の検出・NMS しきい値 | 既存 |

### 5-2. コード一覧

#### Worker メッセージ種別

| type | 方向 | 説明 |
| --- | --- | --- |
| `init` | Main → Worker | 初期化要求 |
| `ready` | Worker → Main | 初期化完了 |
| `detect` | Main → Worker | 検出要求（frameId 任意） |
| `detections` | Worker → Main | 検出結果（frameId を返す） |
| `error` | Worker → Main | 失敗通知（phase: `init` / `detect`） |

#### WorkerStatus

| 値 | 意味 |
| --- | --- |
| `loading` | 初期化中 |
| `ready` | 推論できる |
| `error` | 初期化失敗、または検出が連続で失敗 |

#### AutoCropStatus（AutoCropPanel の状態表示）

| 値 | 条件（上から順に評価） | 表示 |
| --- | --- | --- |
| `error` | WorkerStatus=error または カメラエラー | エラー |
| `loading` | WorkerStatus=loading | モデル読み込み中 |
| `limit` | `limitNotice` が true | 上限 |
| `running` | `enabled` が true | ● 収集中 |
| `stopped` | それ以外 | 停止中 |

#### CameraErrorCode

| 値 | 原因 | メッセージ |
| --- | --- | --- |
| `CAMERA_UNSUPPORTED` | `mediaDevices` が使えない（非 HTTPS・古いブラウザ） | MSG-E02 |
| `CAMERA_DENIED` | 権限拒否 | MSG-E03 |
| `CAMERA_NOT_FOUND` | カメラなし・条件に合うカメラなし | MSG-E04 |
| `CAMERA_IN_USE` | 他アプリが使用中・切断 | MSG-E05 |
| `CAMERA_UNKNOWN` | その他 | MSG-E05 |

#### FacingMode

| 値 | 意味 |
| --- | --- |
| `environment` | 背面カメラ（初期値） |
| `user` | 前面カメラ |

#### 検出ラベル

COCO-80 クラス名。正本は `rust/src/yolo/image_ops.rs` のラベル表で、`web/src/lib/cocoClasses.ts` の `COCO_CLASSES` はその写しとする（同じ順序・表記）。

### 5-3. メッセージ一覧（`web/src/messages.ts`）

UI の言語は、既存画面（`Live Camera` / `Upload Image` / `Loading model…`）と HF Space の一般公開に合わせて**英語**とする。参考に日本語訳を付ける。

本一覧の対象は **ID 付きのメッセージ**（状態・警告・エラー・確認）とする。ボタンのラベル（`Start auto-crop` など）や `Detecting…` のような部品内の短い表示は、各コンポーネントに直接書いてよい。

| ID | 種別 | 表示内容（英語） | 日本語訳 | 表示タイミング |
| --- | --- | --- | --- | --- |
| MSG-I01 | 情報 | 🔒 All images are processed on your device and never uploaded. | 画像はすべて端末内で処理され、送信されません | ヘッダーに常に表示 |
| MSG-I02 | 情報 | Loading model… | モデル読み込み中… | WorkerStatus=loading |
| MSG-I03 | 情報 | Select at least one class to start auto-crop. | 自動クロップを始めるにはクラスを1つ以上選んでください | 対象0件で開始ボタンが無効なとき |
| MSG-I04 | 情報 | Creating ZIP… | ZIP を作成中… | ZIP 作成中（ボタン内） |
| MSG-I05 | 情報 | No crops yet. Start auto-crop and point the camera at a target. | まだ画像はありません。自動クロップを開始し、対象にカメラを向けてください | ギャラリー0件 |
| MSG-W01 | 警告 | Gallery limit (200) reached. Auto-crop stopped. Download or delete images to continue. | 上限（200枚）に達したため自動クロップを停止しました。ダウンロードまたは削除してください | 上限到達 |
| MSG-W02 | 警告 | Failed to crop an image. Continuing. | 画像の切り抜きに失敗しました。処理は続けます | クロップ失敗（5秒） |
| MSG-E01 | エラー | Failed to load the model. Please reload the page. | モデルの読み込みに失敗しました。ページを再読み込みしてください | WorkerStatus=error |
| MSG-E02 | エラー | Camera is not supported in this browser. Try Upload Image instead. | このブラウザではカメラを使えません。画像アップロードをお使いください | CAMERA_UNSUPPORTED |
| MSG-E03 | エラー | Camera access was denied. Allow camera access in your browser settings, or try Upload Image. | カメラの使用が拒否されました。ブラウザの設定で許可するか、画像アップロードをお使いください | CAMERA_DENIED |
| MSG-E04 | エラー | No camera found. Try Upload Image instead. | カメラが見つかりません。画像アップロードをお使いください | CAMERA_NOT_FOUND |
| MSG-E05 | エラー | Could not start the camera. It may be in use by another app. | カメラを起動できません。他のアプリが使用中の可能性があります | CAMERA_IN_USE / CAMERA_UNKNOWN |
| MSG-E07 | エラー | Detection failed for this image. Please try another image. | この画像の検出に失敗しました。別の画像をお試しください | 静止画の検出失敗（SCR-02） |
| MSG-E06 | エラー | Failed to create the ZIP. Try deleting some images or downloading them individually. | ZIP を作成できませんでした。画像を減らすか、1枚ずつダウンロードしてください | ZIP 失敗 |
| MSG-C01 | 確認 | Delete all {n} images? | {n} 枚をすべて削除しますか？ | 全削除（DLG-01） |
| MSG-C02 | 確認 | Switching modes will discard {n} images in the gallery. Continue? | ギャラリーの {n} 枚は削除されます。切り替えますか？ | モード切替（DLG-03） |

- `beforeunload`（DLG-02）の文言はブラウザ固定のため定義しない
- C01 / C02 の `{n}` は、1 のとき `1 image`、それ以外は `{n} images` と表示する
- E02〜E05 には「Use Upload Image」ボタン（SCR-02 へ切り替え）を付ける

---

## 6. 外部インターフェース設計

外部システムとの連携はない。利用するブラウザ API と、ビルド時の取得元を定める。

### 6-1. カメラ（MediaDevices）

| 項目 | 内容 |
| --- | --- |
| 呼び出し | `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })` |
| 台数確認 | 取得成功後に `enumerateDevices()` で `kind === 'videoinput'` を数える |
| 前提 | セキュアコンテキスト（HTTPS または localhost） |
| 呼び出しのタイミング | SCR-01 を表示したとき、カメラ切替のときだけ |

| エラー | 対応 |
| --- | --- |
| 例外 | `classifyCameraError` → 3-2 / 5-2 |
| 解像度が ideal と違う | `videoWidth` / `videoHeight` から推論サイズ・切り抜き座標・表示比率を毎回計算するので影響しない |
| `facingMode` が使えない（PC など） | `ideal` 指定なので既定のカメラになる。台数が1なら切替ボタンを出さない |

### 6-2. 画像処理（Canvas / ImageBitmap / OffscreenCanvas）

| API | 用途 | 非対応時 |
| --- | --- | --- |
| `createImageBitmap(video)` | 元解像度フレームの保持 | 主要ブラウザは対応済み。失敗したらフレームを捨てる |
| `OffscreenCanvas.convertToBlob` | JPEG 化 | `HTMLCanvasElement.toBlob` を使う |
| `URL.createObjectURL` / `revokeObjectURL` | サムネイル・ダウンロード | — |

### 6-3. ダウンロード

| 項目 | 内容 |
| --- | --- |
| 方法 | `<a href={objectUrl} download={fileName}>` の `click()` |
| 注意 | iOS Safari では新しいタブでプレビューが開く場合がある（ブラウザの仕様として許容し、総合テストで動作を確認する） |

### 6-4. Hugging Face Hub（モデル重みの取得元）

| 項目 | 内容 |
| --- | --- |
| 接続先 | `https://huggingface.co/lmz/candle-yolo-v8/resolve/main/yolov8n.safetensors` |
| 利用タイミング | 開発環境の準備時だけ（実行時はアプリ自身が配信するファイルを使う） |
| 認証 | 不要 |
| 障害時 | Git LFS（`git lfs pull`）で取得する |
| YOLO11n | Ultralytics の `yolo11n.pt` を `scripts/convert_yolo11.py` で変換する（ライセンス: AGPL-3.0） |

---

## 7. テスト方針の概要

テストの仕様書は、後続の `unit-testing` / `integration-testing` / `system-testing` スキルで作る。ここでは範囲と道具だけを決める。

| レベル | 実行手段 | 主な対象 | 方針 |
| --- | --- | --- | --- |
| 単体 | vitest | `lib/detection`、`lib/tracker`、`lib/fileName`、`lib/zip`、`lib/cameraError`、`galleryReducer` | 純粋関数を境界値で確認する（IoU=0.3 ちょうど、missed=14/15、しきい値ちょうど、上限 199/200、名前の重複、ゼロ埋め、空白入りラベル）。`zip` は fflate の `unzipSync` で中身とファイル名を確認する |
| 単体 | cargo-test | Rust（SiLU・深さ方向畳み込み・アンカー・前処理・後処理・両モデルの推論） | 両モデルの出力を Ultralytics の基準値と比べる。ネイティブターゲットで実行する（`docs/tests/unit/yolo.md`） |
| 結合 | vitest + React Testing Library（jsdom） | ClassSelector、AutoCropPanel、CropGallery、CameraMode + Worker モック | Worker・`getUserMedia`・`createImageBitmap`・`OffscreenCanvas` はモックにする。frameId の対応付け、検出エラー後の継続、上限到達での停止、確認ダイアログ、Object URL の解放を確認する |
| 総合 | Playwright（Chromium） | SCR-01 の一連の流れ | `--use-fake-ui-for-media-stream` `--use-fake-device-for-media-stream` `--use-file-for-fake-video-capture=tests/e2e/fixtures/*.y4m` で偽カメラを使う。クラス選択 → 開始 → ギャラリーに追加 → 個別DL / ZIP（`page.waitForEvent('download')`）→ 削除。カメラ拒否時の表示も確認する。本番ビルド（`npm run preview`）に対して実行する |
| 手動 | 実機 | スマホ（iOS Safari / Android Chrome）、HF Space 上の動作 | カメラ切替、縦画面の表示、FPS 目標、iframe 内のカメラ権限（4-1 の注意）、ダウンロード動作 |

- jsdom の `Blob` は `arrayBuffer()` を持たないため、`zip` の単体テストはファイル先頭の `// @vitest-environment node` で Node 環境に切り替えて実行する
- Playwright は初回に `npx playwright install chromium` でブラウザを入れる
- jsdom では `ImageBitmap` / `OffscreenCanvas` / 実際の JPEG 化が動かないので、`crop.ts` の画素レベルの確認は Playwright（実ブラウザ）で行う
- 性能目標（要件 5-2-2）は、FPS 表示（O-06）と手動計測で確認する

---

## 8. 基本設計との対応

| 基本設計 | 詳細設計 |
| --- | --- |
| M-01 対象クラス選択 | ClassSelector、`COCO_CLASSES`、`Tracker.prune` |
| M-02 自動クロップ制御 | SEQ-05、AutoCropPanel、`canStart`、AutoCropStatus |
| M-03 新規出現判定 | ACT-01、`Tracker`、`filterTargets` |
| M-04 切り抜き・JPEG 化 | SEQ-02、ACT-02、`cropToJpeg`、`toPixelRect` |
| M-05 しきい値設定 | AutoCropPanel、`THRESHOLD_*` |
| M-06 ギャラリー | SEQ-06、`useGallery`、`galleryReducer`、CropGallery、GalleryCard |
| M-07 ダウンロード | SEQ-06、`buildZip`、`triggerDownload`、`fileName` |
| M-08 カメラ切り替え | SEQ-04、`useCameraStream` |
| M-09 離脱警告 | SEQ-07、`useBeforeUnload` |
| M-10 プライバシー表示 | App ヘッダー、MSG-I01 |
| E-01 モデル初期化（エラー表示） | SEQ-01、`useDetectorWorker`、worker の `error` |
| F-12 モデル切り替え | SEQ-01、2-6、ModelSelector、`useDetectorWorker`、`MODELS` |
| DLG-01〜03 | SEQ-06 / SEQ-07、MSG-C01 / C02 |
| 3-1 Worker メッセージ | 2-3 `WorkerRequest` / `WorkerResponse`、5-2 |
| FILE-02〜04 | 2-4 `fileName` / `zip`、4-1 `serve.json` |
| 7-1〜7-3 非機能設計 | 3-2 / 3-3 / 3-4、4-2、SEQ-03 |
