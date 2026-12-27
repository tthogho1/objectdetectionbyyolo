# Task list: automatic cropping of objects detected by the camera

Created: 2026-12-05  
Status: Done

## Feature summary

In Live Camera mode, **each time an object newly appears** in one of the COCO classes the user selected (one or more), it is cropped automatically from the full-resolution frame and collected in a gallery. The gallery supports deletion, individual download and bulk ZIP download. This work also adds an adjustable confidence threshold, front/rear camera switching, a leave warning, a gallery limit, an FPS display, a privacy notice and security headers for production. Rust/WASM is not changed.

Scope: requirements F-01 to F-11 and O-06 (everything in the design)

## Acceptance criteria

- `npm run build` (tsc type check + vite build) passes
- The unit tests in `npm test` (vitest) pass
- Locally (`npm run dev`), the whole flow works: camera → select classes → start auto-crop → newly appeared objects are added to the gallery → individual download / ZIP download / delete
- The existing Upload Image mode works as before
- Checks on the HF Space and on real phones are a separate step

## Tasks

### Group 1: Foundation (can run in parallel)
- [x] T1: Add dependencies and scripts (`web/package.json`: fflate, vitest, jsdom, Testing Library, @playwright/test, and the `test` / `test:e2e` scripts) and create `vitest.config.ts`
- [x] T2: Add `web/public/serve.json` (headers from FILE-04)
- [x] T3: Extend `web/src/types.ts` (Bbox, WorkerRequest / WorkerResponse, GalleryItem, PendingFrame, status types)
- [x] T4: Create `web/src/constants.ts` (5-1) and `web/src/messages.ts` (5-3)
- [x] T5: Create `web/src/lib/cocoClasses.ts` (same order and spelling as `yolo.rs`) and `web/src/lib/logger.ts`

### Group 2: Worker (after T3)
- [x] T6: Change `web/src/worker.ts` (pass frameId through, `error` responses, response when not initialized)
- [x] T7: Minor changes to `web/src/ImageDetector.tsx` (on `error`, clear busy and show the error)

### Group 3: Pure functions (after T3 and T4; can run in parallel)
- [x] T8: `web/src/lib/detection.ts` (clampBbox / iou / filterTargets / toPixelRect / inferenceSize)
- [x] T9: `web/src/lib/tracker.ts` (Tracker: update / prune / reset) (after T8)
- [x] T10: `web/src/lib/fileName.ts` (formatTimestamp / buildFileName / buildZipName / dedupeFileNames)
- [x] T11: `web/src/lib/zip.ts` (buildZip) (after T10)
- [x] T12: `web/src/lib/crop.ts`, `web/src/lib/download.ts`, `web/src/lib/cameraError.ts`

### Group 4: Hooks (after T6 and T8)
- [x] T13: `web/src/hooks/useDetectorWorker.ts`
- [x] T14: `web/src/hooks/useCameraStream.ts`
- [x] T15: `web/src/hooks/useFrameLoop.ts` (after T13)
- [x] T16: `web/src/hooks/useGallery.ts` (including galleryReducer) and `web/src/hooks/useBeforeUnload.ts`

### Group 5: UI components (after T13 to T16)
- [x] T17: `components/BoundingBoxOverlay.tsx` (moved from App.tsx, with highlighting), `components/StatusBanner.tsx`, `components/CameraView.tsx`
- [x] T18: `components/ClassSelector.tsx`, `components/AutoCropPanel.tsx`
- [x] T19: `components/GalleryCard.tsx`, `components/CropGallery.tsx`
- [x] T20: `components/CameraMode.tsx` (combines the hooks; handleResult, canStart, limit handling)

### Group 6: Integration (after T20)
- [x] T21: Change `web/src/App.tsx` (switch to CameraMode, privacy notice, DLG-03) and delete `web/src/Camera.tsx`
- [x] T22: Add layout to `web/src/App.css` (camera-layout, aspect ratio, gallery, panel, banner)

### Group 7: Checks (after T21 and T22)
- [x] T23: Write and run minimal unit tests (vitest) for lib and galleryReducer (the formal test specifications are written in phase 6)
- [x] T24: Get `npm run build` and `npm test` passing and check the app locally (the user is asked to check with a real camera)

## Results

- `npm run build` succeeded; all 42 tests in `npm test` passed
- Checked with Chromium's fake camera: detection → full-resolution crop → gallery → individual download / ZIP download → delete → DLG-03
- Code review (4 viewpoints in parallel): approved in round 1 (0 critical or high). 6 of the minor medium and low findings were fixed
- Test specifications: 137 unit, 54 integration and 62 system cases (`docs/tests/`)
- vitest (unit cases + the integration cases that use vitest): all 282 tests passed (round 2). Round 1 found 3 implementation bugs (in `useCameraStream`: switching while a request is pending, logging when unsupported, and clearing srcObject on unmount), which were fixed to match the specification. For 9 ZIP tests with bad data, the sample values in the specification and the tests were corrected

## Remaining work

- [ ] Local check with a real camera and real objects (user)
- [ ] Check on the HF Space (camera permission inside the iframe, and the effect of `Permissions-Policy` / COEP; detailed design 4-1) and on real phones (iOS Safari / Android Chrome)
- [ ] Deal with the `npm audit` warnings (the existing vite, vite-plugin-top-level-await and development dependencies; before release)
- [ ] Add a CSP header (needs `'wasm-unsafe-eval'` and `blob:`; to be done while checking behavior on the HF Space)
- [ ] Split up `CameraMode.handleResult` (for example into `useAutoCrop`; the integration tests already exist)
- [ ] 59 playwright tests (9 integration, 50 system): run after preparing the fake camera videos (y4m) and running `npx playwright install chromium`
- [ ] 14 manual tests (real phones, iOS Safari, HF Space, performance measurements and so on)
- [ ] Move the Worker handling of still-image mode into the shared `useDetectorWorker`
- [ ] Make ZIP creation asynchronous (if measurements show that UI freezes are a problem)
- [ ] There is no favicon (the console shows a 404; existing issue)

## Reference documents
- Requirements: `docs/specs/requirements-definition.md`
- Basic design: `docs/specs/basic-design.md`
- Detailed design: `docs/specs/detailed-design.md`
