# Idea summary: automatic cropping of objects detected by the camera

Created: 2026-12-04
Target project: objectdetectionbyyolo (YOLOv8n × Rust/Candle → WASM × React)

---

## 1. Positioning

This is a **feature addition** to an existing app. It extends the current implementation rather than starting from scratch.

### Existing implementation (current state)

- YOLOv8n written in Rust (Candle) is compiled to WASM and runs inference in the browser in a Web Worker
- Detects objects in webcam video in real time and overlays bounding boxes (`Camera.tsx` / `App.tsx`)
- Still-image upload mode shows a crop for each detection (`ImageDetector.tsx` / `DetectionCrops.tsx`)
- Published on a Hugging Face Space (Docker SDK, port 7860)
- Detection thresholds are fixed on the Rust side (conf 0.25 / IoU 0.45)
- Detects the 80 COCO classes

## 2. Background and motivation

- The current crop display is **for still-image mode only**; crops cannot be taken from camera video
- The goal is a **tool that is useful in practice**, not just a demo

## 3. Purpose

When the camera detects an object the user specified, crop that part automatically and collect it in the browser. The collected images can be sorted and downloaded, so they are **usable as image assets or for data collection**.

## 4. Target users and use cases

- **Users**: published on the HF Space and used by the general public
- **Use case**: collecting crops of particular objects (for training data or image assets)
- **Devices**: both PCs (webcam) and smartphones (including the rear camera)

## 5. Main feature ideas

### Required (in scope this time)

| # | Feature | Description |
|---|------|------|
| F1 | Selecting target classes | A UI for selecting **one or more** of the 80 COCO classes |
| F2 | Auto-crop | During camera detection, crops automatically **each time an object of a selected class newly appears** |
| F3 | Confidence threshold setting | Crops only detections at or above this value (adjustable in the UI) |
| F4 | Gallery display | Lists the crops on screen (with class name, time and confidence) |
| F5 | Delete / sort out | Unwanted crops can be deleted from the gallery |
| F6 | Individual download | Each crop can be downloaded on its own |
| F7 | Bulk ZIP download | The whole gallery can be downloaded as a ZIP (file names include the class name and time) |
| F8 | Camera switching | Phones can switch between the front and rear cameras |

### Out of scope this time (future candidates)

- Persistent storage in the browser (IndexedDB etc.). For now, the gallery **is lost on reload**
- Copy to clipboard
- Minimum size filter and a configurable limit on saved images (an internal limit will be considered to protect memory)
- Other capture methods, such as fixed intervals or a manual shutter

## 6. Constraints and assumptions

- **Operation**: runs on the free CPU tier of HF Spaces. All inference happens in the browser; the server only serves static files
- **Privacy**: in the current design, camera images and crops are never sent to a server (everything stays in the browser). Because the app is public, this property must be kept
- **Deadline**: none
- **Tech stack**: React + TypeScript (Vite) / Rust (Candle) → WebAssembly / Web Worker
- Target classes are limited to the 80 COCO classes (the pretrained YOLOv8n model)

## 7. Points to settle in the requirements definition

- **How to decide that an object "newly appeared"**: track objects between frames (for example simple IoU-based tracking), or decide per class that it "disappeared and then reappeared"? How to handle several objects of the same class at once
- **Source image for crops**: cut from the 640×480 inference canvas or from the camera's full resolution (quality matters because the crops are used as assets)
- **Where to implement the confidence threshold**: turn the conf 0.25 fixed on the Rust side into a parameter, or filter on the JS side
- **Gallery memory limit**: crops keep piling up during long use, so decide on an internal limit and what to do with old ones
- **Image format**: PNG or JPEG, and whether to add a margin around crops
- **ZIP creation**: adopting a client-side library (for example JSZip / fflate)
- **Relationship to the existing still-image mode**: whether the same gallery and download features should also work there
