# Requirements definition: automatic cropping of objects detected by the camera

- Created: 2026-12-04
- Target: objectdetectionbyyolo (YOLOv8n / YOLO11n × Rust/Candle → WebAssembly × React)
- Type: feature addition to an existing app
- Input: `docs/ideas/idea-summary.md`
- Status: Approved (2026-12-04; items marked [To confirm] were settled with the proposed values)
- Updated: 2026-12-05, reflects the implementation (`changes/20261205-auto-crop/`)
- Updated: 2026-12-26, reflects the addition of YOLO11n and model switching (`changes/20261226-yolo11-model-switch/`)

> In this document, items marked "[To confirm]" are open points for which a proposed value is given. They are settled or corrected at approval.

---

## 1. Product overview

### 1-1. Background

This app implements YOLO (YOLO11n / YOLOv8n) in Rust (Candle), compiles it to WebAssembly and detects objects entirely in the browser. It is public on a Hugging Face Space and currently has two modes.

- **Live Camera**: detects objects in webcam video in real time and overlays bounding boxes
- **Upload Image**: detects objects in a still image and shows a crop for each detection

Everything from detection to cropping happens in the browser, and images are never sent to a server. The aim is to build on this and develop the demo into a **practical tool**.

### 1-2. Current problems

- Crops are shown only in Upload Image mode; they cannot be obtained from camera video
- There is no way to save or download crops (they are only displayed)
- Detection cannot be narrowed to certain classes; all 80 COCO classes are shown
- The confidence threshold is fixed at 0.25, so users cannot adjust quality
- The camera is fixed to the rear one (`facingMode: 'environment'`) and cannot be switched

### 1-3. What we want to achieve

When the camera detects an object of a class the user selected on screen, that part is **cropped automatically each time an object newly appears** and collected in a gallery. Users can sort the images by deleting unwanted ones, and download them one at a time or together as a ZIP. The aim is to make it easy to collect crops of particular objects (training data or image assets) with nothing but a browser.

## 2. Product concept

### 2-1. Value provided

A browser-only image collection tool: "just point the camera, and crops of the objects you want pile up".

### 2-2. Differences from existing methods and competitors

- **Compared with doing it by hand**: no need to take photos and crop them one at a time in an image editor. Detection and cropping are automatic
- **Compared with cloud object detection APIs**: images are not sent to an external server. No installation, no account, free to use
- **Compared with annotation tools**: focused on **collecting** crops of individual objects, not on labeling

### 2-3. Target user experience

- Open the URL, select target classes, point the camera, and images accumulate
- The gallery does not fill up with duplicates of the same object; only "newly seen things" are added
- Collected images can be sorted on the spot and taken away together with one click
- The screen makes it clear that images are not sent anywhere, so users can feel safe

## 3. Target users

### 3-1. Expected users

- **Data collectors**: developers, students and researchers who want object images of particular classes for machine learning training or evaluation
- **Asset collectors**: general users who want to make object crops quickly for documents, online shops or blogs
- Members of the public visiting the HF Space (no login, on PC or smartphone)

### 3-2. User problems and goals

- Problem: making a crop per object means repeating shooting, importing, cropping and saving by hand
- Problem: reluctance to upload images to an external service
- Goal: save crops of selected classes locally in bulk with few operations

### 3-3. Usage scenes

- **PC + webcam**: swap cups, bottles and so on in front of the camera at a desk and collect crops
- **Smartphone (rear camera)**: walk around outdoors or indoors and collect crops of people, cars, dogs and so on
- **Basic flow**:
  1. Open the HF Space URL and select Live Camera mode
  2. Allow camera use (on a phone, choose front or rear)
  3. Set the target classes (for example `cup`, `bottle`) and the confidence threshold
  4. Start auto-crop and point the camera at objects
  5. Check the images in the gallery and delete unwanted ones
  6. Download them together as a ZIP, or one at a time

## 4. Functional requirements

All users are "general users (not logged in)". The app stores no data on a server, so "stored data" means data **in browser memory** (lost when the tab is closed or reloaded).

### 4-1. Required functions

| ID | Function | Summary | User | Input | Output | Stored data |
| --- | --- | --- | --- | --- | --- | --- |
| F-01 | Target class selection | Select **one or more** of the 80 COCO classes as auto-crop targets. Supports select all and clear | General user | Class name selection (check / search) | Display of the selected classes | List of selected classes (memory) |
| F-02 | Start/stop auto-crop | Turn auto-crop ON/OFF. Detection and box display continue even when it is OFF | General user | Start/stop button | Status display (collecting / stopped) | Auto-crop state (memory) |
| F-03 | New-appearance check and crop | While auto-crop is ON, crops the area of an object of a target class once, at the moment it **newly appears**. The same object is not cropped again while it stays in view (rules in 4-3) | System (automatic) | Camera frames, detection results | Crop image | Crops and metadata (memory) |
| F-04 | Confidence threshold setting | Crops only detections at or above this value. Changed with a slider and applied immediately | General user | Threshold (0.25 to 0.95 in steps of 0.05, initial value 0.50) [To confirm] | Display of the current value | Threshold (memory) |
| F-05 | Gallery display | Lists crops as thumbnails, newest first. Each image has its class name, confidence and capture time. The total count is also shown | General user | — | Thumbnail list, count | — |
| F-06 | Delete / sort out | Gallery images can be deleted one at a time or all at once (with a confirmation dialog) | General user | Delete button | Updated gallery | Deletion of crops (memory) |
| F-07 | Individual download | Downloads one gallery image as a file | General user | Download button | Image file (naming rule in 4-3) | — |
| F-08 | Bulk ZIP download | Packs all gallery images into one ZIP and downloads it. The ZIP is created in the browser | General user | Bulk download button | ZIP file (example: `crops_20261204-153012.zip`) | — |
| F-09 | Camera switching | Switches between the front and rear cameras. On devices without several cameras, the button is hidden or disabled | General user | Switch button | Video after switching | Selected camera (memory) |
| F-10 | Leave warning for unsaved data | Shows the browser's standard confirmation dialog when the user tries to reload or close the tab while the gallery has images | System (automatic) | Attempt to leave the page | Confirmation dialog | — |
| F-11 | Gallery limit | When the gallery reaches the limit (200 images [To confirm]), stops auto-crop and notifies the user: "Limit reached. Download or delete images." | System (automatic) | Gallery count | Notice, auto-crop stopped | — |

| F-12 | Switching the detection model | Choose YOLO11n (default) or YOLOv8n as the detection model. Available in both modes; the latest inference time (ms) is also shown (rules in 4-3 (5)) | General user | Model selection | Selected model, inference time | Selected model (memory) |

### 4-2. Desirable functions

| ID | Function | Summary | User | Input | Output | Stored data |
| --- | --- | --- | --- | --- | --- | --- |
| O-01 | Count per class | Shows the number of gallery images per class | General user | — | Count per class | — |
| O-02 | Filter by class | Shows only a particular class in the gallery | General user | Class selection | Filtered list | — |
| O-03 | Crop margin | Crops with a margin around the box (for example 0 to 20%) | General user | Margin ratio | Crop with margin | Setting (memory) |
| O-04 | Extension to still-image mode | Adds crops from Upload Image mode to the same gallery so they can be downloaded | General user | Still image | Crop image | Crops (memory) |
| O-05 | Feedback on capture | Gives a light on-screen signal at the moment of a crop (a flashing frame etc.) | System (automatic) | Crop taken | Visual feedback | — |
| O-06 | Inference speed display | Shows the current FPS (inferences per second) | General user | — | FPS display | — |

### 4-3. Detailed rules

**(1) New-appearance check (F-03)** [To confirm]

Decided with simple tracking that matches detections between frames.

- Scope: detections in a selected class with confidence at or above the threshold
- Matching: if an object already being tracked has the **same class** and an IoU of 0.3 or more, the detection is treated as "the same object" and tracking continues
- New appearance: a detection with no matching tracked object is treated as a "newly appeared object" and cropped once
- Disappearance: a tracked object that is not detected for **15 consecutive frames** counts as gone and tracking stops. If it later appears again in the same place, it counts as a new appearance
- If several objects of the same class are in view at once, each is tracked as a separate object and cropped once
- Turning auto-crop OFF→ON resets tracking, and every target object in view counts as a new appearance
- Objects not cropped because they exceeded the remaining gallery slots, and objects whose crop (JPEG encoding) failed, are also "being tracked". They are not captured again while they stay in view (accepted behavior; to capture them again, stop and start auto-crop to reset tracking) (added during implementation: 2026-12-05)

**(2) Crop quality**

- Crops are taken from **the same frame used for detection** (so that box and image positions do not drift apart)
- The source image for crops is a frame at the **camera's full resolution**, not the 640×480 frame scaled down for inference [To confirm]
- The image format is **JPEG (quality 0.92)** [To confirm] (to keep memory use and ZIP size below those of PNG)

**(3) File naming rule (F-07 / F-08)**

- Format: `{class name}_{YYYYMMDD-HHmmss-SSS}_{confidence %}.jpg`
- Example: `cup_20261204-153012-123_87.jpg`
- Spaces in class names are replaced with `-` (example: `cell-phone`)
- Times are in the local time of the user's device

**(4) Relationship to existing features**

- This feature is added to Live Camera mode. The existing box display still shows all classes regardless of the selected target classes [To confirm]
- Upload Image mode does not change this time (gallery integration is O-04)

**(5) Switching the detection model (F-12)** (added: 2026-12-26)

- Switching reloads the model. Detection stops until it is ready, and "Loading model…" is shown
- Switching resets the detection boxes and tracking. The gallery, target classes, threshold and auto-crop ON/OFF are kept. If auto-crop is ON, target objects in view count as new appearances
- In Upload Image mode, the displayed image is automatically detected again with the new model
- If a model fails to load, selecting another model recovers
- The selection is not saved (reloading returns to the default)

### 4-4. Out of scope

- Persistent storage in the browser (IndexedDB etc.). The gallery is lost on reload
- Copy to clipboard
- Other capture methods, such as fixed intervals or a manual shutter
- Minimum box size filter
- Detecting anything other than the 80 COCO classes (custom models, additional training), and model sizes other than n (s / m / l / x)
- Video file input
- User registration and login, storing or sharing images on a server

## 5. Non-functional requirements

### 5-1. Availability

#### 5-1-1. Hours of use and allowed downtime

- Hours of use: 24 hours a day, 365 days a year. However, this depends on the free HF Space tier, and **uptime is not guaranteed (best effort)**
- Allowed downtime: any time. Restarts on deployment and the Space going to sleep after inactivity are acceptable

#### 5-1-2. Continuity during failures

- Acceptable outage: the app may be unavailable while the Space is stopped or asleep. Waiting for it to wake up is also acceptable
- Work that must continue during a failure: none. However, **a page that has loaded must work without the server** (inference, cropping and ZIP creation all happen in the browser). If the Space stops during use, the displayed gallery and downloads still work
- Failures on the browser side:
  - If the camera cannot be used (permission denied, no device), show the reason on screen and guide the user to Upload Image mode
  - If the model fails to load, show an error and ask the user to reload

#### 5-1-3. Backup, recovery and redundancy

- Backup: not needed because user data is not stored on a server. Keeping the gallery is up to the user through downloads (the F-10 leave warning helps prevent loss)
- Recovery: the app is recovered by rebuilding and redeploying from the repository and Dockerfile. Model weights are available from Git LFS and the HF Hub (`lmz/candle-yolo-v8`)
- Redundancy: not needed (runs on a single Space on the free tier)

### 5-2. Performance

#### 5-2-1. Expected users and traffic

- Expected users: a few to a few dozen at the same time (the scale of a public demo)
- Expected traffic: the server only serves static files (WASM, a model of about 6MB and JS on the first load). Inference runs on each user's device, so more users do not slow it down

#### 5-2-2. Response time targets

The app has no search or registration operations, so equivalent operations are defined instead. All are **target values**, to be measured and reviewed from the basic design onward [To confirm].

- First view (from page display to model ready): within 10 seconds on a typical PC connection. Progress or "Loading model…" is shown while preparing
- Detection rate: at least 5 FPS on a PC (a laptop from the last few years) and at least 2 FPS on a smartphone (a mid-range model from the last few years)
- Crop (from the new-appearance check to display in the gallery): within 0.5 seconds
- Drop in detection FPS caused by auto-crop: at most 20%
- Bulk ZIP download (200 images): within 10 seconds from start to the save dialog. Show "Creating ZIP…" while working and prevent a second run

#### 5-2-3. Performance conditions and constraints

- Conditions for avoiding slowdowns:
  - Run inference in a Web Worker so the UI thread is never blocked (keep the existing approach)
  - Process at most one frame at a time (keep the existing approach)
  - Hold crops as Blobs (JPEG) and use Object URLs for thumbnails. Release the Object URL on deletion to prevent memory leaks
  - Prevent excessive memory use with the gallery limit (F-11)
- Performance constraints:
  - Inference speed depends on the user's device (CPU inference; no GPU)
  - No inference on the free HF Space CPU (no server-side inference)

### 5-3. Security

#### 5-3-1. Authentication, authorization and permissions

- Authentication: none (anyone can use the app without logging in)
- Authorization: not needed because there is no per-user data on the server
- Permissions: only the browser's camera permission is used. It is requested only when the user selects Live Camera mode. If denied, the guidance in 5-1-2 is shown

#### 5-3-2. Protection of traffic and stored data

- Traffic: served over HTTPS provided by the HF Space (`getUserMedia` requires a secure context)
- Stored data:
  - **Camera video, crops and ZIPs are never sent outside the browser (to our own server or a third party)**. This is also stated on screen (for example "All images are processed on your device and never uploaded.")
  - The gallery is held in memory only and never written to storage (localStorage / IndexedDB / cookies)
  - No external CDN, analytics or advertising scripts are loaded (all libraries are bundled and served from the same origin)

#### 5-3-3. Logs, audits and vulnerability management

- Logs: image data and detection results are never logged. Only errors and initialization status go to the browser console. On the server, nothing beyond the standard HF Space access log is recorded
- Audits: none (no user data is handled)
- Vulnerability management:
  - New libraries (for ZIP creation etc.) must be maintained and have few dependencies
  - Run `npm audit` and `cargo audit` before release and leave no vulnerability rated High or above
  - Download file names are generated by the app (4-3) and never use user input
  - The existing COOP/COEP header settings are kept in production (Docker)

---

## 6. Review results

### 6-1. Decisions

- Add auto-crop for selected classes, a gallery and downloads to the existing Live Camera mode
- Several target classes can be selected. Crops are taken "each time an object newly appears"
- Users can change the confidence threshold in the UI
- The gallery is held in memory only and lost on reload (persistent storage is out of scope)
- Support individual download, bulk ZIP download and deletion
- Support both PCs and phones, with front/rear camera switching
- Run on the free HF Space tier, with all processing in the browser (images are never sent outside)

### 6-2. Open items ([To confirm]) and who confirms them

All are confirmed by the product owner (the user).

| # | Item | Proposed value | Where |
| --- | --- | --- | --- |
| 1 | Rule for new appearances | IoU ≥ 0.3 within the same class counts as the same object / gone after 15 undetected frames | 4-3 (1) |
| 2 | Range and initial value of the confidence threshold | 0.25 to 0.95, initial value 0.50 | F-04 |
| 3 | Gallery limit and behavior at the limit | 200 images; stops automatically and notifies at the limit | F-11 |
| 4 | Source resolution of crops | The camera's full resolution | 4-3 (2) |
| 5 | Image format | JPEG (quality 0.92) | 4-3 (2) |
| 6 | Box display for non-target classes | Show all classes as before | 4-3 (4) |
| 7 | Performance targets | The values in 5-2-2 | 5-2-2 |

### 6-3. Points to focus on in the next design phase

- **Cropping from the same frame**: the inference canvas's `ImageData` is currently **transferred** to the Worker, so the original frame is no longer available after inference. Design how to keep the full-resolution frame (`ImageBitmap` / a separate canvas) and how memory is held during inference
- **Where to implement tracking**: in TypeScript (UI side) or in the Worker? For the confidence threshold, keep the fixed 0.25 on the Rust side or make it a parameter?
- **Choosing a ZIP library**: pick from fflate / JSZip and others by size and speed
- **Cleanup when switching cameras**: the steps for stopping and requesting streams, and resetting tracking at that point
- **Screen layout**: how to arrange the camera video, class selection and gallery on a phone in portrait
- **Aspect ratio**: inference uses 640×480, but phone cameras may be portrait or 16:9. How to handle coordinates when converting the normalized bbox to full resolution
