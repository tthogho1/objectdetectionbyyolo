# Task list: add YOLO11n and model switching

Created: 2026-12-26  
Status: Done

## Feature summary

Implement YOLO11n in Rust/WASM alongside YOLOv8n and let the user switch between them with a dropdown. Also show the inference time so users can compare both models on their own device. Before that, tidy up the code both models share.

## Acceptance criteria

- YOLOv8n detection results are unchanged (exception: a bug at the SPPF pooling border was fixed so the output matches Ultralytics)
- YOLO11n output matches Ultralytics output (within tolerance)
- The model can be switched in both Live Camera and Upload Image. The default is YOLO11n
- After switching, no boxes or tracks from the previous model remain
- `cargo test`, `npm run build` and `npm test` pass

## Tasks

### Group 1: Tidy up the Rust code
- [x] T1: Split `yolo.rs` into `yolo/` (blocks / head / image_ops / v8), fold BN into the convolutions and make post-processing more efficient

### Group 2: YOLO11n (after T1)
- [x] T2: `scripts/convert_yolo11.py` and `web/public/yolo11n.safetensors`
- [x] T3: `yolo/v11.rs`, depthwise convolution, switching through `Model`, `init(modelPath, modelType)`

### Group 3: Web (after T3)
- [x] T4: Support in `MODELS` / `ModelId`, the Worker and `useDetectorWorker`
- [x] T5: `ModelSelector`, inference time display, shared Worker handling for `ImageDetector`

### Group 4: Checks
- [x] T6: Add and run automated tests
- [x] T7: Check behavior and compare speed in a real browser
- [x] T8: Update README and CLAUDE.md
- [x] T9: Update the design documents (`docs/specs/`) and test specifications (`docs/tests/`)
- [x] T10: Make YOLO11n the default model
- [x] T11: Fix misplaced detection boxes in Upload Image
- [x] T12: Code review from 4 viewpoints (critical, high, medium and low findings addressed)
