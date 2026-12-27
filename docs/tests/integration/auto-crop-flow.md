# Integration test specification: automatic cropping of objects detected by the camera

- Created: 2026-12-05
- Target: objectdetectionbyyolo (the React front end under `web/`; Rust/WASM is out of scope because it does not change)
- Input: `docs/specs/basic-design.md` (chapter 2 SCR-01 / DLG-01 to 03, chapter 3 Worker messages, chapter 5 files, chapter 7 non-functional), `docs/specs/detailed-design.md` (SEQ-01 to 07, ACT-02, 3-2 error handling, 5-3 messages)
- Implementation: `web/src/components/*.tsx`, `web/src/hooks/*.ts`, `web/src/worker.ts`, `web/src/App.tsx`

---

## 1. Test policy

- Pure functions already covered by unit tests (`iou` / `filterTargets` / `toPixelRect` / boundary values of `Tracker` / `buildFileName` / `dedupeFileNames` / `classifyCameraError` / `galleryReducer`) are not verified again. This specification verifies **the points where components, hooks, Worker messages and browser APIs connect**.
- The specification is divided into three flows.
  1. Frame loop and auto-crop (`useFrameLoop` × `useDetectorWorker` × `CameraMode.handleResult` × `Tracker` × `cropToJpeg` × `useGallery`)
  2. UI operations and gallery (`AutoCropPanel` / `ClassSelector` / `CropGallery` / `GalleryCard` × `CameraMode`)
  3. Camera and mode switching (`useCameraStream` × `CameraMode` × `App`)
- The runner is fixed for each case.
  - `vitest`: mocks the Worker, `getUserMedia`, `createImageBitmap`, `cropToJpeg` (or `OffscreenCanvas`), `requestAnimationFrame`, `window.confirm` and `URL.createObjectURL` / `revokeObjectURL`, and verifies in code how the components work together (React Testing Library + jsdom).
  - `playwright`: anything that needs a real browser, such as real JPEG encoding, the fake camera, real downloads and real ZIPs. Runs in Chromium against the production build (`npm run preview`).
  - `manual`: anything that cannot be automated (with the reason stated).
- Integration tests give failure behavior (detection errors, crop failures, ZIP failures, camera problems) the same weight as normal behavior.
- Observation points are the screen (text, whether buttons are enabled), the recorded `postMessage` calls to the Worker mock, calls to mock functions (`close` / `revokeObjectURL` / `stop`), and `console` output (logger).

## 2. Scope

| Category | Description |
| --- | --- |
| Real (vitest) | CameraMode, useFrameLoop, useDetectorWorker, useCameraStream, useGallery, useBeforeUnload, Tracker, filterTargets, each display component, App, fileName, zip (checks of ZIP contents, which need the Node environment, are covered by Playwright instead) |
| Mocked (vitest) | `Worker` (a fake that records `postMessage` and can return any response), `navigator.mediaDevices.getUserMedia` / `enumerateDevices`, `createImageBitmap`, `cropToJpeg` (controls success, failure and delay), canvas `getContext` / `getImageData`, `requestAnimationFrame`, `window.confirm`, `URL.createObjectURL` / `revokeObjectURL`, `crypto.randomUUID` |
| Real (playwright) | Real Worker + real WASM + real model, fake camera, real `cropToJpeg`, real downloads, real `serve.json` headers (preview server) |
| Out of scope (covered by unit tests) | Boundary values of pure functions, the limit check in `galleryReducer`, exception name mapping in `classifyCameraError`, preprocessing and NMS on the Rust side (cargo-test) |
| Carried over | Real phones (iOS Safari / Android Chrome), camera permission inside the HF Space iframe, FPS targets, real front/rear camera switching → system tests / manual |

## 3. Test environment policy

- vitest: `web/vitest.config.ts` (jsdom). Test code is under `web/tests/`. Tests that need `Blob.arrayBuffer`, such as checking ZIP contents, use the Node environment (`// @vitest-environment node`).
- When the Worker fake receives `detect`, the test can return `respond({type:'detections', frameId, detections})` / `respond({type:'error', phase:'detect', frameId, message})` at any time.
- `requestAnimationFrame` is replaced with a fake that can be advanced by hand one frame at a time. Asynchronous completion is awaited through Promise resolution with `await` (`act` + `findBy*` / `waitFor`); fixed sleeps are not used.
- playwright: Chromium + `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=tests/e2e/fixtures/<video>.y4m`. Beforehand, `wasm-pack build` must have been run, and `web/public/yolo11n.safetensors` (default model) and `web/public/yolov8n.safetensors` must be real files (not LFS pointers).
- Each test can run independently. No cleanup is needed because storage (localStorage etc.) is not used. Mocks are restored in `afterEach`.

## 4. Test data policy

- Personal information and production data are not used.
- Detection results (`Detection`) are generated in the tests. Reference data: `cup` conf 0.90 bbox `[0.10,0.10,0.40,0.50]`, `bottle` conf 0.80 bbox `[0.60,0.20,0.80,0.70]`, `person` conf 0.70 bbox `[0.30,0.10,0.90,0.95]`, `cup` (below the threshold) conf 0.30.
- Fake camera video (playwright): a y4m file that steadily shows a target class (for example `cup` or `person`). Prepared as noted in the detailed design.
- Gallery `GalleryItem`s are generated by a factory in the tests (`blob: new Blob(['x'], {type:'image/jpeg'})`, `objectUrl: 'blob:test-N'`).

## 5. Test aspects (used in this specification)

UI-API interaction (UI ⇔ Worker), data format consistency, state transition, feature interaction, idempotency, asynchronous races (equivalent to exclusive control), resource release (cleanup equivalent to commit/rollback), partial failure, external service failure (Worker, camera), validation error propagation, logging and auditing, security headers, signs of performance degradation.

---

## 6. Test case list

| ID | Flow | Aspect | Runner | Summary |
| --- | --- | --- | --- | --- |
| IT-LOOP-001 | Loop | UI-API interaction | vitest | With auto-crop ON, sends detect with a frameId and crops from the bitmap of the same frame |
| IT-LOOP-002 | Loop | Asynchronous race | vitest | Does not send the next detect before a response (one frame in progress) |
| IT-LOOP-003 | Loop | Feature interaction | vitest | When OFF, createImageBitmap is not called and no bitmap is created |
| IT-LOOP-004 | Loop | Asynchronous race | vitest | detections with an old frameId are ignored and the loop does not double |
| IT-LOOP-005 | Loop | External service failure | vitest | After a detect error, closes the bitmap and continues with the next frame |
| IT-LOOP-006 | Loop | External service failure | vitest | 30 consecutive detection failures give status=error (MSG-E01); 29 continue |
| IT-LOOP-007 | Loop | State transition | vitest | Receiving detections resets the failure counter to 0 |
| IT-LOOP-008 | Loop | Resource release | vitest | The bitmap is closed after all crops finish (success, failure, no crop and OFF paths) |
| IT-LOOP-009 | Loop | State transition | vitest | Stops automatically at the limit and shows MSG-W01 |
| IT-LOOP-010 | Loop | Exclusive control | vitest | The remaining-slot calculation (count + in progress) never exceeds the limit during parallel crops |
| IT-LOOP-011 | Loop | Partial failure | vitest | When some crops fail, shows MSG-W02, adds the successful ones and continues |
| IT-LOOP-012 | Loop | Feature interaction | vitest | Only new appearances are cropped; objects that stay in view are not captured again |
| IT-LOOP-013 | Loop | Feature interaction | vitest | The class and threshold filter agrees between crop targets and highlighted boxes |
| IT-LOOP-014 | Loop | State transition | vitest | Crops in progress when stopped still finish and are added to the gallery |
| IT-LOOP-015 | Loop | Resource release | vitest | Unmounting terminates the Worker, cancels rAF and closes the in-flight bitmap |
| IT-LOOP-016 | Loop | External service failure | vitest | When createImageBitmap fails, drops the frame and continues |
| IT-LOOP-017 | Loop | External service failure | vitest | When the Worker fails to init, shows MSG-E01 and auto-crop cannot start |
| IT-LOOP-018 | Loop | Data format consistency | vitest | Format of the detect message (frameId / width / height / buffer transfer / aspect ratio) |
| IT-LOOP-019 | Loop | Logging and auditing | vitest | WARN logs on errors include the frameId, and images and detection results are never logged |
| IT-LOOP-020 | Loop | Normal scenario | playwright | Detection → real JPEG crop → added to the gallery with the real Worker, WASM and fake camera |
| IT-LOOP-021 | Loop | Data format consistency | playwright | Dimensions and format of the real JPEG, and the file naming rule |
| IT-LOOP-022 | Loop | Signs of performance degradation | playwright | FPS is shown and does not drop drastically with auto-crop ON |
| IT-GAL-001 | UI operations | State transition | vitest | Whether auto-crop can start (model not ready, 0 targets, limit, camera error) and the reason shown |
| IT-GAL-002 | UI operations | State transition | vitest | Starting resets the tracker, and objects in view count as new |
| IT-GAL-003 | UI operations | Feature interaction | vitest | Threshold changes are applied immediately to highlighting and crop decisions |
| IT-GAL-004 | UI operations | Feature interaction | vitest | Changing the class selection removes tracks of deselected classes; reselecting counts as new |
| IT-GAL-005 | UI operations | Feature interaction | vitest | During a search, select all / clear applies only to visible classes |
| IT-GAL-006 | UI operations | Feature interaction | vitest | Deleting one item releases the Object URL, updates the count and removes the leave warning |
| IT-GAL-007 | UI operations | State transition | vitest | Deleting below 200 while the limit notice is showing clears the notice; restarting is manual |
| IT-GAL-008 | UI operations | Feature interaction | vitest | Delete all (DLG-01): OK releases all Object URLs, Cancel changes nothing |
| IT-GAL-009 | UI operations | Data format consistency | vitest | Individual download passes the correct href and download name |
| IT-GAL-010 | UI operations | Idempotency | vitest | During ZIP creation the button is disabled and cannot run twice (MSG-I04) |
| IT-GAL-011 | UI operations | Partial failure | vitest | On ZIP failure, shows MSG-E06, keeps the gallery and allows a retry |
| IT-GAL-012 | UI operations | State transition | vitest | Display with 0 gallery items (MSG-I05) and disabled buttons |
| IT-GAL-013 | UI operations | Feature interaction | vitest | Newest-first order, and display of time, label and confidence |
| IT-GAL-014 | UI operations | Resource release | vitest | Unmounting releases all Object URLs |
| IT-GAL-015 | UI operations | Normal scenario | playwright | Downloads a real ZIP with correct contents and file names |
| IT-GAL-016 | UI operations | Normal scenario | playwright | File name and contents (JPEG) of an individual download |
| IT-GAL-017 | UI operations | Idempotency | vitest | The `_2` suffix for duplicate file names in the ZIP is reflected in the downloaded names |
| IT-CAM-001 | Camera | UI-API interaction | vitest | getUserMedia arguments on camera start and the initial facingMode |
| IT-CAM-002 | Camera | State transition | vitest | Switching cameras stops all tracks → flips facingMode → tracker.reset; ON/OFF is kept |
| IT-CAM-003 | Camera | Asynchronous race | vitest | Switching while a request is pending is ignored, and streams from old requests are discarded |
| IT-CAM-004 | Camera | State transition | vitest | The switch button appears only with 2 or more videoinput devices |
| IT-CAM-005 | Camera | Validation error propagation | vitest | Display for each exception type (MSG-E02 to E05) and guidance to Upload Image |
| IT-CAM-006 | Camera | State transition | vitest | A camera error stops auto-crop and prevents starting it |
| IT-CAM-007 | Camera | External service failure | vitest | If the track ends during playback (onended), it is treated as MSG-E04 |
| IT-CAM-008 | Camera | State transition | vitest | Display priority (E01 > camera error > W01 > W02) |
| IT-CAM-009 | Camera | Feature interaction | vitest | DLG-03: confirmation when switching to Upload Image with a non-empty gallery (OK / Cancel) |
| IT-CAM-010 | Camera | Feature interaction | vitest | With an empty gallery, switches without confirmation |
| IT-CAM-011 | Camera | State transition | vitest | beforeunload is registered only while the gallery has ≥1 item (DLG-02) |
| IT-CAM-012 | Camera | Resource release | vitest | Unmounting stops the camera, clears srcObject, terminates the Worker and releases URLs |
| IT-CAM-013 | Camera | UI-API interaction | vitest | The initial view is SCR-02, and getUserMedia is called only when Live Camera is selected |
| IT-CAM-014 | Camera | External service failure | playwright | Display when the camera is denied and guidance to Upload Image (real browser) |
| IT-CAM-015 | Camera | Security headers / CORS | playwright | Preview server headers, and no requests to external sites |
| IT-CAM-016 | Camera | State transition | manual | Front/rear camera switching on a real device |
| IT-CAM-017 | Camera | Configuration differences | manual | Camera permission inside the HF Space iframe |

---

## 6-1. Flow 1: Frame loop and auto-crop

## IT-LOOP-001 With auto-crop ON, detections are cropped from the bitmap of the same frame

- **ID**: IT-LOOP-001
- **Aspect**: UI-API interaction
- **Runner**: vitest
- **Reason**: -

### Summary

With auto-crop ON, checks that each frame gets a frameId and is sent as detect, that the bitmap of the kept frame matching the frameId of `detections` is passed to `cropToJpeg`, and that the result is added to the gallery (SEQ-02).

### Preconditions

- CameraMode is rendered and the Worker fake has returned `ready`
- `getUserMedia` returns a dummy stream, and the video's `videoWidth/Height` and `readyState` are set
- `createImageBitmap` returns an identifiable fake bitmap (with a spy on `close`)
- `cropToJpeg` is a spy that records its arguments and returns a JPEG Blob
- Target class `cup` is selected and auto-crop has been started

### Input

- The Worker fake returns `detections` with `cup` conf 0.90 bbox `[0.10,0.10,0.40,0.50]` for the frameId of the latest detect

### Steps

1. Advance rAF by one frame and get the detect recorded by the Worker fake
2. Return `detections` with that frameId
3. Wait for the crop to finish

### Expected results

- The detect `frameId` is a number and corresponds to the call that created the fake bitmap
- `cropToJpeg` is called exactly once, with the bitmap from the frame with that frameId and bbox `[0.10,0.10,0.40,0.50]`
- One item is added to the gallery and the count shows 1
- The GalleryItem's `fileName` has the form `cup_<capture time>_90.jpg` and `capturedAt` is the frame's capture time
- The bitmap's `close` is called once

### Notes

Also checks that the inference canvas is drawn from the same bitmap (the `drawImage` argument is the bitmap) (detailed design 3-4, "Do not crop from a different frame").

## IT-LOOP-002 Does not send the next detect before a response

- **ID**: IT-LOOP-002
- **Aspect**: Asynchronous race
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the next `detect` is not sent until `detections` / `error` arrives from the Worker, so at most one frame is in progress.

### Preconditions

- IT-LOOP-001 mock setup is reused
- Auto-crop may be OFF or ON (run both)

### Input

- `ready` only. The first detect gets no response

### Steps

1. Return `ready` from the Worker fake
2. Advance rAF several frames without returning a response
3. Return `detections`
4. Advance rAF

### Expected results

- During step 2, `detect` has been sent only once
- After step 3, a second `detect` is sent with a larger frameId than before
- The `detect` buffer is in the transfer list

### Notes

-

## IT-LOOP-003 No bitmap is created while auto-crop is OFF

- **ID**: IT-LOOP-003
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that while OFF, `createImageBitmap` is not called and the video is drawn directly onto the inference canvas (performance design 7-1). Also checks that ON/OFF changes take effect from the next frame.

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop has not been started (OFF)

### Input

- Target class selected. `detections` with `cup` conf 0.90

### Steps

1. Run several frames (send detect → `detections` response)
2. Press the start button
3. Run several more frames
4. Press the stop button and run one more frame

### Expected results

- During step 1, `createImageBitmap` is called 0 times
- During step 1, `cropToJpeg` is called 0 times and the gallery does not grow (the boxes are updated)
- In step 3, `createImageBitmap` is called for every frame
- In frames after step 4, it is not called again

### Notes

-

## IT-LOOP-004 Responses with an old frameId are ignored

- **ID**: IT-LOOP-004
- **Aspect**: Asynchronous race
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that `detections` whose frameId does not match the in-flight frame cause no box update, crop or next-frame request, and that the loop does not double (ACT-02).

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON, `cup` selected
- The first detect (frameId = N) has been sent and is waiting for a response

### Input

- `detections` (`cup` conf 0.90) with frameId = N-1 (does not exist) and without a frameId
- Then the correct response with frameId = N

### Steps

1. Return `detections` with the old frameId and advance rAF
2. Return `detections` without a frameId and advance rAF
3. Return `detections` with frameId = N and advance rAF

### Expected results

- During steps 1 and 2, the gallery does not grow, `cropToJpeg` is not called and no new `detect` is sent
- During steps 1 and 2, the in-flight bitmap is not closed (kept until the correct response)
- In step 3, one crop is made as usual and the next `detect` is sent exactly once
- A WARN log is written for the old responses

### Notes

Verifies the requirement "discard frames with an old frameId" from the viewpoint of preventing a double loop.

## IT-LOOP-005 Continues after a detection error

- **ID**: IT-LOOP-005
- **Aspect**: External service failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when the Worker returns `error` (phase=detect), the frame is dropped, the bitmap is closed and processing continues with the next frame (SEQ-03).

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON

### Input

- `error` for the 1st detect (phase=detect, matching frameId, message=`boom`)
- `detections` with `cup` conf 0.90 for the 2nd detect

### Steps

1. Return `error` for the 1st detect
2. Advance rAF
3. Return `detections` for the 2nd detect

### Expected results

- `close` on the 1st bitmap is called once
- The next `detect` is sent in step 2 (the loop does not stop)
- The 2nd one is cropped and one item is added to the gallery
- No error text is shown on screen
- A WARN log is written

### Notes

Also checks that an `error` with a mismatched frameId is ignored (in-flight kept, no next-frame request).

## IT-LOOP-006 30 consecutive detection failures lead to the error state

- **ID**: IT-LOOP-006
- **Aspect**: External service failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when `error` (phase=detect) occurs `DETECT_ERROR_LIMIT` (30) times in a row, status=error, MSG-E01 is shown and auto-crop stops. It continues at 29.

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON

### Input

- Consecutive `error` (phase=detect)

### Steps

1. Return `error` for detect 29 times in a row (advancing rAF each time)
2. Check the state
3. Return the 30th `error`
4. Check the state

### Expected results

- Step 2: MSG-E01 is not shown, and the next `detect` is sent even after the 29th
- Step 4: MSG-E01 "Failed to load the model. Please reload the page." is shown and the status display shows an error
- Step 4: auto-crop is stopped (the start button is disabled)
- Step 4: no `detect` is sent for later frames (the loop ends)

### Notes

-

## IT-LOOP-007 Receiving detections resets the failure counter

- **ID**: IT-LOOP-007
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that if a success comes between errors, the error state is not reached even when the total exceeds 30.

### Preconditions

- IT-LOOP-001 mock setup is reused

### Input

- `error` 29 times → `detections` once → `error` 29 times

### Steps

1. Return the responses in that order (advancing rAF each time)

### Expected results

- MSG-E01 is never shown throughout
- The next `detect` is sent even after the last response

### Notes

-

## IT-LOOP-008 The bitmap is always closed on every path

- **ID**: IT-LOOP-008
- **Aspect**: Resource release
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that after ownership of the bitmap moves to `onResult`, `close()` is called exactly once on each path (ACT-02).

### Preconditions

- IT-LOOP-001 mock setup is reused. The test can control when `cropToJpeg` finishes

### Input

Run each of the following five paths.

- (a) Nothing new (no target class)
- (b) New objects (2 crops held until they finish asynchronously)
- (c) Crop failure (reject)
- (d) Auto-crop is OFF by the time of the response
- (e) 0 remaining slots

### Steps

1. Run one frame of detect → `detections` on each path
2. For (b), check the number of `close` calls before and after the crops finish

### Expected results

- (a)(c)(d)(e): `close` is called once per frame
- (b): `close` is not called until both crops finish, then exactly once (never closed during cropping)
- The bitmap is never closed twice on any path

### Notes

-

## IT-LOOP-009 Stops automatically at the limit and shows a notice

- **ID**: IT-LOOP-009
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when the gallery reaches 200 items, auto-crop stops and MSG-W01 is shown (F-11 / SEQ-05).

### Preconditions

- 199 items are already in the gallery (by repeating a successful `cropToJpeg` 199 times or using a setup helper)
- Auto-crop ON, `cup` selected

### Input

- `detections` with 1 new `cup`

### Steps

1. Return `detections` containing 1 new object
2. Wait for the crop to finish
3. Check the status display and the start button
4. Return further `detections` (a different new object)

### Expected results

- The count shows `200 / 200`
- The status shows "Limit reached" and MSG-W01 is displayed
- Auto-crop is OFF and the start button is disabled
- In step 4 nothing is cropped and the count stays at 200
- `createImageBitmap` is not called for later frames

### Notes

-

## IT-LOOP-010 Never exceeds the limit even during parallel crops

- **ID**: IT-LOOP-010
- **Aspect**: Exclusive control
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when the next response arrives before asynchronous crops finish, new objects are truncated to the remaining slots, `GALLERY_LIMIT − count − in progress`, and the total never exceeds 200.

### Preconditions

- 198 items in the gallery. Auto-crop ON
- Completion of `cropToJpeg` can be controlled by hand (held)

### Input

- Frame A: 2 new `cup` (crops held)
- Frame B: 2 new `bottle` (received while frame A's crops are held)

### Steps

1. Return `detections` for frame A (crops held)
2. Check that the next detect is sent, then return `detections` for frame B
3. Let all held crops finish

### Expected results

- In step 2, `cropToJpeg` is not called again (0 remaining slots). Frame B's bitmap is closed
- After step 3, the count stops at exactly 200 and MSG-W01 is shown
- The next frame's `detect` is sent even while crops are in progress (it does not wait for them)

### Notes

Verifies the behavior allowed by requirement 4-3 (1): "objects beyond the remaining slots are not captured again while they stay in view".

## IT-LOOP-011 Continues when some crops fail

- **ID**: IT-LOOP-011
- **Aspect**: Partial failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when some of several crops from one frame fail, the successful ones are added to the gallery, MSG-W02 is shown and processing continues.

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON, `cup` / `bottle` selected
- `cropToJpeg` succeeds for the 1st and rejects for the 2nd

### Input

- `detections` with a new `cup` and a new `bottle`

### Steps

1. Return `detections` and wait for the crops to finish
2. Check that MSG-W02 is shown
3. Advance the timer by `TRANSIENT_MESSAGE_MS` (5 seconds)
4. Process the next frame

### Expected results

- Only the 1 successful item is added to the gallery
- MSG-W02 "Failed to crop an image. Continuing." is shown and disappears after 5 seconds
- The bitmap is closed
- The next `detect` has been sent
- The failed object is not cropped again while it stays in view
- The WARN log includes the frameId

### Notes

-

## IT-LOOP-012 Only new appearances are cropped (with the tracker)

- **ID**: IT-LOOP-012
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks through `CameraMode` and `Tracker` that an object is not cropped again while it stays in view and is cropped as new only when it reappears after disappearing (the Tracker's boundary values are covered by unit tests).

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON, `cup` selected

### Input

- `cup` in the same place for 3 consecutive frames
- Then 15 frames without `cup`
- `cup` in the same place again

### Steps

1. Return the same `cup` for 3 consecutive frames
2. Return empty `detections` for 15 frames
3. Return `cup` again

### Expected results

- After step 1, the gallery has 1 item
- After step 3, the gallery has 2 items (`cropToJpeg` is called twice in total)
- The gallery is newest first, with the 2nd crop at the front

### Notes

The same setup with different parameters may also be used to check that an object undetected for 14 frames is not captured again (it is gone at 15).

## IT-LOOP-013 The class and threshold filter agrees with box highlighting

- **ID**: IT-LOOP-013
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that only detections of target classes at or above the threshold are cropped, and that boxes are highlighted under the same conditions. Boxes of all classes are shown.

### Preconditions

- IT-LOOP-001 mock setup is reused. Only `cup` selected, threshold 0.50, auto-crop ON

### Input

- `detections`: `cup` 0.90, `cup` 0.30 (different place), `person` 0.70

### Steps

1. Return `detections` and wait for the crops to finish
2. Check the displayed boxes
3. Change the threshold to 0.95 and return `cup` 0.90 (different place) in a new frame

### Expected results

- Step 1: only the one `cup` 0.90 is cropped
- Step 2: all three boxes are shown and only `cup` 0.90 is highlighted (highlight color)
- Step 3: it is below the threshold, so it is neither cropped nor highlighted
- A `cup` exactly at the threshold (0.50) is a target

### Notes

-

## IT-LOOP-014 Crops in progress finish even after stopping

- **ID**: IT-LOOP-014
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that pressing the stop button during a crop lets it finish and be added to the gallery, and that no new crops follow (SEQ-05).

### Preconditions

- IT-LOOP-001 mock setup is reused. Completion of `cropToJpeg` can be controlled. Auto-crop ON

### Input

- `detections` with 1 new `cup` (crop held)

### Steps

1. Return `detections` (crop held)
2. Press the stop button
3. Let the crop finish
4. Return a different new `cup` in the next frame

### Expected results

- After step 3, one item is added to the gallery and the bitmap is closed
- The status shows "Stopped"
- In step 4 nothing is cropped and `createImageBitmap` is not called

### Notes

-

## IT-LOOP-015 Unmounting cleans up

- **ID**: IT-LOOP-015
- **Aspect**: Resource release
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that unmounting CameraMode calls the Worker's `terminate` and `cancelAnimationFrame`, closes the in-flight bitmap and removes the Worker handlers (SEQ-01 / SEQ-02).

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON with a detect sent (waiting for a response)

### Input

- None

### Steps

1. Unmount
2. Then return `detections` from the Worker fake

### Expected results

- `Worker.terminate` is called once
- The pending rAF is canceled and no further `detect` is sent
- `close` is called on the in-flight bitmap
- Step 2 causes no gallery or state update (no React warning)

### Notes

Also checks that frameIds do not repeat under React StrictMode (effects run twice).

## IT-LOOP-016 When createImageBitmap fails, drops the frame and continues

- **ID**: IT-LOOP-016
- **Aspect**: External service failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when `createImageBitmap` rejects, the frame is dropped, the next one is tried and the loop does not stop (3-2).

### Preconditions

- IT-LOOP-001 mock setup is reused. Auto-crop ON

### Input

- `createImageBitmap` rejects the 1st time and succeeds from the 2nd time on

### Steps

1. Advance rAF (1st failure)
2. Advance rAF
3. Return `detections` for the detect that was sent

### Expected results

- No `detect` is sent the 1st time
- `detect` is sent the 2nd time with a unique frameId (not reused)
- No error is shown on screen, and a WARN log (equivalent to Frame capture failed) is written
- There are no unhandled Promise rejections

### Notes

-

## IT-LOOP-017 Cannot start when model initialization fails

- **ID**: IT-LOOP-017
- **Aspect**: External service failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when the Worker returns `error` (phase=init), MSG-E01 is shown, auto-crop cannot be started and no `detect` is sent (SEQ-01). Also checks that MSG-I02 is shown before `ready`.

### Preconditions

- The Worker fake receives `init`

### Input

- `error` for `init` (phase=init, message=`fetch failed`)

### Steps

1. Render CameraMode
2. Check the screen before `ready` is returned
3. Return `error` (phase=init)
4. Select a target class and check the start button

### Expected results

- Step 2: "Loading model…" (MSG-I02) is shown and the start button is disabled
- Step 3: MSG-E01 is shown and the status display shows an error
- Step 4: the start button stays disabled and `detect` is never sent
- The `init` message contains the `modelPath` and `modelType` of the default model
- An ERROR log is written

### Notes

The same setup is used to check that an exception in the Worker itself (`onerror`) also gives status=error.

## IT-LOOP-018 Format consistency of the detect message

- **ID**: IT-LOOP-018
- **Aspect**: Data format consistency
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the payloads of `detect`, sent from the main thread to the Worker, and `detections`, returned by the Worker, match the formats in basic design 3-1. Includes the inference size for the frame's aspect ratio.

### Preconditions

- Video size set in two ways: 1280×720 and 720×1280 (portrait)
- The canvas `getImageData` is a mock that returns an RGBA buffer of the requested size

### Input

- Video sizes 1280×720 and 720×1280

### Steps

1. Have a detect sent at each size
2. Check the arguments of the recorded `postMessage` and the transfer list

### Expected results

- It contains `type: 'detect'`, `frameId` (number), `imageData` (`Uint8Array`), `width` and `height`
- `width=640, height=360` for 1280×720 and `width=360, height=640` for 720×1280
- `imageData.length === width × height × 4`
- The buffer is in the transfer list (not copied)

### Notes

-

## IT-LOOP-019 Checking log output

- **ID**: IT-LOOP-019
- **Aspect**: Logging and auditing
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that logs on errors include the frameId, that there are no logs at INFO or above for each normal frame, and that images, Blobs, Object URLs and lists of detection results never appear in logs (3-3).

### Preconditions

- Spy on `console.info` / `warn` / `error` / `debug`
- IT-LOOP-001 mock setup is reused

### Input

- 10 normal frames, 1 detection error, 1 crop failure, 1 old frameId

### Steps

1. Trigger the above in order
2. Check the spy calls

### Expected results

- `info` / `warn` / `error` are not called for normal frames
- `warn` is called once each for the detection error, the crop failure and the old frameId, and the output includes the frameId
- No log argument contains a Blob, an Object URL (`blob:`) or an array of detection results
- The output format follows `[yolo-app] <ISO time> WARN ...`

### Notes

-

## IT-LOOP-020 Runs from detection to auto-crop in a real browser

- **ID**: IT-LOOP-020
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -

### Summary

Checks that detection → new-appearance check → real JPEG crop → added to the gallery works from start to finish with the real Worker, WASM, model and fake camera.

### Preconditions

- The production build is running through `npm run build` and `npm run preview`
- The y4m video for the fake camera shows a target class (for example `person`)
- Camera permission is granted automatically by the fake UI flag

### Input

- Target class: one shown in the video (for example `person`), threshold 0.50

### Steps

1. Open the app and select Live Camera
2. Wait until "Loading model…" disappears
3. Select the target class and start auto-crop
4. Wait until at least one item is added to the gallery

### Expected results

- The status shows "● Collecting" and the FPS is displayed
- The gallery card shows a thumbnail, class name, confidence % and time
- The gallery does not keep growing for the same object that stays in view (the count is stable after a while)
- No error banner is shown on the page

### Notes

The exact reappearance rules are checked with vitest (IT-LOOP-012). Only the complete run is checked here.

## IT-LOOP-021 Format and file name of the real JPEG

- **ID**: IT-LOOP-021
- **Aspect**: Data format consistency
- **Runner**: playwright
- **Reason**: -

### Summary

Checks that the Blob created in a real browser is a JPEG, that its dimensions correspond to the bbox in the full-resolution frame, and that the file name follows the naming rule.

### Preconditions

- IT-LOOP-020 environment is reused. The gallery has at least 1 item

### Input

- Individual download of the first card in the gallery

### Steps

1. Download the first card and wait for the download event
2. Read the downloaded file

### Expected results

- The file name matches `<label>_<YYYYMMDD-HHmmss-SSS>_<conf%>.jpg` (spaces in label become `-`)
- The first bytes are the JPEG signature (FF D8)
- The image is at least 1px wide and high and has the same aspect ratio as the card's thumbnail

### Notes

-

## IT-LOOP-022 Signs of FPS drop with auto-crop ON/OFF

- **ID**: IT-LOOP-022
- **Aspect**: Signs of performance degradation
- **Runner**: playwright
- **Reason**: -

### Summary

Compares the FPS display with auto-crop OFF and ON using the fake camera and checks that there is no drastic drop (timeout or stall). The strict target (within 20%) is measured manually.

### Preconditions

- IT-LOOP-020 environment is reused

### Input

- Observe for 10 seconds each with OFF and ON

### Steps

1. With auto-crop OFF, wait until the FPS display exceeds 0 and record the value
2. Start auto-crop and record in the same way

### Expected results

- The FPS display exceeds 0 in both cases
- FPS when ON is at least half of FPS when OFF (a rough check that there is no drastic degradation)

### Notes

The threshold is loose because results depend heavily on the environment. The required 20% is checked manually on a real device.

---

## 6-2. Flow 2: UI operations and gallery

## IT-GAL-001 Whether auto-crop can start, and the reason shown

- **ID**: IT-GAL-001
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the start button is disabled and the reason is shown in each case: model not ready, 0 target classes, camera error, limit reached.

### Preconditions

- IT-LOOP-001 mock setup is reused (Worker and camera can be controlled)

### Input

- Change the conditions in order

### Steps

1. Check the start button before `ready`
2. Check the state after `ready` with 0 target classes
3. Select one class
4. Check the state after a camera failure (NotAllowedError)
5. Check the state with a working camera and 200 gallery items

### Expected results

- Step 1: disabled, and "Loading model…" is shown
- Step 2: disabled, and MSG-I03 "Select at least one class to start auto-crop." is shown
- Step 3: enabled
- Step 4: disabled, and MSG-E03 is shown
- Step 5: disabled (the limit notice is shown)

### Notes

-

## IT-GAL-002 The tracker is reset on start

- **ID**: IT-GAL-002
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that after stopping and restarting, objects in view count as new and are cropped again (requirement 4-3 (1)).

### Preconditions

- IT-LOOP-001 mock setup is reused. `cup` selected, auto-crop ON, 1 crop already made of a `cup` in the same place

### Input

- Keep sending `cup` in the same place

### Steps

1. Press the stop button
2. Press the start button
3. Return `detections` with `cup` in the same place

### Expected results

- In step 3, one more crop is made and the gallery has 2 items
- The status shows "● Collecting"

### Notes

-

## IT-GAL-003 Threshold changes take effect immediately

- **ID**: IT-GAL-003
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that moving the slider is reflected immediately in rendering (box highlighting) and in the crop decision for the next frame, and that the tracker is not reset.

### Preconditions

- IT-LOOP-001 mock setup is reused. `cup` selected, auto-crop ON

### Input

- Move the slider 0.50 → 0.90 → 0.25
- Keep sending `cup` conf 0.70

### Steps

1. Return `cup` 0.70 at 0.50 (it is cropped)
2. Move the slider to 0.90 and return `cup` 0.70 in the same place
3. Move the slider to 0.25 and return `cup` 0.70 in the same place

### Expected results

- Step 1: 1 crop is made and the box is highlighted
- Step 2: neither highlighted nor cropped. The displayed threshold is 0.90
- Step 3: highlighted, but not cropped again because the tracker is not reset (the gallery stays at 1 item)
- The slider range is 0.25 to 0.95 in steps of 0.05

### Notes

-

## IT-GAL-004 Consistency between class selection and tracking

- **ID**: IT-GAL-004
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the track of a deselected class disappears and that reselecting it counts as new and is cropped (`Tracker.prune`). Also checks that the number selected is reflected in the title.

### Preconditions

- IT-LOOP-001 mock setup is reused. `cup` and `bottle` selected, auto-crop ON, both already cropped

### Input

- Deselect `cup`, then select it again

### Steps

1. Uncheck `cup` and return `detections` showing `cup` and `bottle`
2. Select `cup` again and return the same `detections`

### Expected results

- Step 1: no additional crops (`bottle` is still tracked and is not captured again). The number selected shows 1
- Step 2: only `cup` counts as new and 1 item is added. The number selected shows 2

### Notes

-

## IT-GAL-005 Select all / clear during a search

- **ID**: IT-GAL-005
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that "Select all" and "Clear" during a search affect only the visible classes and that hidden classes keep their selection.

### Preconditions

- Render `CameraMode` (or `AutoCropPanel` + parent state). `person` already selected

### Input

- Search text `cup`

### Steps

1. Type `cup` in the search box (the list is filtered)
2. Press "Select all"
3. Press "Clear"
4. Empty the search box

### Expected results

- Step 1: only classes containing `cup` are shown (partial match)
- Step 2: the visible classes are selected and `person` stays selected
- Step 3: only the visible classes are cleared and `person` stays selected
- Step 4: all 80 classes are shown again and the number selected shows 1 (`person`)

### Notes

-

## IT-GAL-006 Delete one

- **ID**: IT-GAL-006
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the ✕ button releases the Object URL, removes the item from the list and count, and removes the leave warning when the count reaches 0.

### Preconditions

- 2 items in the gallery (`objectUrl` is `blob:test-1`, `blob:test-2`). Spy on `URL.revokeObjectURL`
- Observe registration of `beforeunload` through `window.addEventListener` / `removeEventListener`

### Input

- Delete the 1st item, then the 2nd

### Steps

1. Press ✕ on the first card
2. Press ✕ on the other card

### Expected results

- Step 1: `revokeObjectURL` is called once for that `objectUrl`, the count becomes `1 / 200`, and `beforeunload` stays registered
- Step 2: the count is `0 / 200`, MSG-I05 is shown, and the `beforeunload` listener is removed
- The gallery count reported to the parent (App) changes 2 → 1 → 0

### Notes

-

## IT-GAL-007 Deleting while the limit notice is showing

- **ID**: IT-GAL-007
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when auto-crop has stopped at the limit and the notice is showing, deleting one item to go below 200 clears the notice, auto-crop does not restart by itself, and it can be restarted with the start button.

### Preconditions

- IT-LOOP-009 steps have already brought the count to 200 (MSG-W01 is showing)

### Input

- Delete 1 item, then press the start button

### Steps

1. Delete 1 item
2. Check the status display and the start button
3. Press the start button

### Expected results

- Step 1: the count is `199 / 200` and MSG-W01 disappears
- Step 2: the status shows "Stopped" and the start button is enabled
- Step 3: the status shows "● Collecting", and it stops at the limit again once one new object is added

### Notes

-

## IT-GAL-008 Delete all (DLG-01)

- **ID**: IT-GAL-008
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that "Delete all" shows a confirmation dialog, that OK releases all Object URLs and empties the list, and that Cancel changes nothing.

### Preconditions

- 3 items in the gallery. Spy on `window.confirm` and `URL.revokeObjectURL`

### Input

- confirm returns false (Cancel) → true (OK)

### Steps

1. Set confirm to false and press "Delete all"
2. Set confirm to true and press "Delete all"

### Expected results

- Step 1: the confirm message is MSG-C01 "Delete all 3 images?". The count stays at 3 and `revokeObjectURL` is called 0 times
- Step 2: `revokeObjectURL` is called for all 3 `objectUrl`s, MSG-I05 is shown and the count is `0 / 200`
- With 1 item, `Delete all 1 image?` is shown
- With 0 items, the "Delete all" and "ZIP" buttons are disabled

### Notes

-

## IT-GAL-009 Individual download

- **ID**: IT-GAL-009
- **Aspect**: Data format consistency
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the ⬇ button clicks an `<a download>` with the card's `objectUrl` and file name and does not release the Object URL.

### Preconditions

- 2 items in the gallery. Spy on `HTMLAnchorElement.prototype.click` and record `href` / `download`

### Input

- ⬇ on the 2nd card

### Steps

1. Press ⬇ on the 2nd card
2. Advance the timer by `DOWNLOAD_REVOKE_DELAY_MS`

### Expected results

- `click` is called once, the recorded `href` is the 2nd item's `objectUrl`, and `download` is the 2nd item's `fileName`
- The `<a>` has been removed from the DOM
- `revokeObjectURL` is not called and the gallery count does not change (items remain after a download)

### Notes

-

## IT-GAL-010 ZIP creation cannot run twice

- **ID**: IT-GAL-010
- **Aspect**: Idempotency
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that during ZIP creation "Creating ZIP…" (MSG-I04) is shown and the button is disabled, and that exactly one download happens after it finishes.

### Preconditions

- 2 items in the gallery. `buildZip` is a spy whose completion can be controlled by hand (can be held)
- Spy on the `click` equivalent to `triggerDownload`

### Input

- Repeated clicks on the ZIP button

### Steps

1. Press the ZIP button (`buildZip` is held)
2. Press the ZIP button again
3. Let `buildZip` finish

### Expected results

- After step 1: the button is disabled and shows "Creating ZIP…"
- Step 2: `buildZip` has still been called only once
- Step 3: exactly one download happens, the file name is `crops_<YYYYMMDD-HHmmss>.zip`, the button is enabled again and the gallery count does not change
- The temporary Object URL is released about 1 second after completion

### Notes

-

## IT-GAL-011 Continuing after a ZIP failure

- **ID**: IT-GAL-011
- **Aspect**: Partial failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when `buildZip` fails, MSG-E06 is shown, the gallery is kept and the operation can be retried.

### Preconditions

- 2 items in the gallery. `buildZip` rejects the 1st time and succeeds the 2nd time

### Input

- Press the ZIP button twice

### Steps

1. Press the ZIP button and wait for the failure
2. Press the ZIP button again

### Expected results

- Step 1: MSG-E06 is shown, no download happens, the count stays at 2 and the button is enabled again. An ERROR log is written
- Step 2: a download happens and MSG-E06 disappears
- There are no unhandled Promise rejections

### Notes

-

## IT-GAL-012 Display with 0 gallery items

- **ID**: IT-GAL-012
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that with 0 gallery items MSG-I05 is shown, ZIP and Delete all are disabled, and `beforeunload` is not registered.

### Preconditions

- Render CameraMode (initial state)

### Input

- None

### Steps

1. Check the initial display

### Expected results

- The count `0 / 200` and the text of MSG-I05 are shown
- "Download all (ZIP)" and "Delete all" are disabled
- The `beforeunload` listener is not registered

### Notes

-

## IT-GAL-013 Newest-first display and card items

- **ID**: IT-GAL-013
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that items are added in the order crops finish, with the newest shown first, and that each card shows the class name, confidence % and capture time (HH:mm:ss).

### Preconditions

- IT-LOOP-001 mock setup is reused. `cup` / `bottle` selected, with fixed frame `capturedAt` (for example 15:30:12 / 15:30:15)

### Input

- Frame 1: `cup` 0.87, frame 2: `bottle` 0.91 (different place)

### Steps

1. Process both frames in order
2. Check the order and contents of the cards

### Expected results

- First `bottle` 91% 15:30:15, then `cup` 87% 15:30:12
- The `src` of each thumbnail `img` is its `objectUrl`
- The time is when the frame was captured (not when the crop finished)

### Notes

Times are shown in the device's local time zone (the test fixes the time zone).

## IT-GAL-014 Releasing Object URLs on unmount

- **ID**: IT-GAL-014
- **Aspect**: Resource release
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that unmounting CameraMode releases all Object URLs in the gallery, and that additions from held crops that finish afterward are rejected and their URLs released.

### Preconditions

- 3 items in the gallery, plus 1 crop held
- Spy on `revokeObjectURL`

### Input

- Let the held crop finish after unmounting

### Steps

1. Unmount
2. Let the held crop finish

### Expected results

- Step 1: the 3 `objectUrl`s are released
- Step 2: nothing is added to the gallery and the created Object URL is released (no leak). No React warning appears

### Notes

-

## IT-GAL-015 Bulk download of a real ZIP

- **ID**: IT-GAL-015
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -

### Summary

Runs the bulk ZIP download in a real browser and checks the file name, the number of images inside, that it is uncompressed (store) and that the images are JPEG. The gallery remains after the download.

### Preconditions

- IT-LOOP-020 environment is reused. At least 2 gallery items

### Input

- "Download all (ZIP)" button

### Steps

1. Wait until the gallery has at least 2 items, then stop auto-crop
2. Press the ZIP button and wait for the download event
3. Unpack the downloaded ZIP (read by the test with fflate or similar)

### Expected results

- The file name is `crops_<YYYYMMDD-HHmmss>.zip`
- The number of entries in the ZIP matches the gallery count, and they are `.jpg` files directly at the root (no folders)
- Each entry starts with the JPEG signature and uses the store method
- The gallery count does not change after the download

### Notes

-

## IT-GAL-016 Individual download in a real browser

- **ID**: IT-GAL-016
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -

### Summary

Checks that the ⬇ button on a card really downloads a file and that the file name corresponds to the class name and confidence on the card.

### Preconditions

- IT-LOOP-020 environment is reused. At least 1 gallery item

### Input

- ⬇ button on the first card

### Steps

1. Press ⬇ on the first card and wait for the download event
2. Check the suggested file name and the contents

### Expected results

- The file name is `<label>_<YYYYMMDD-HHmmss-SSS>_<conf%>.jpg`, with label and conf% matching the card
- The contents are a JPEG
- The gallery count does not change

### Notes

-

## IT-GAL-017 Names in the ZIP when file names are duplicated

- **ID**: IT-GAL-017
- **Aspect**: Idempotency
- **Runner**: vitest
- **Reason**: -

### Summary

Checks, from the UI (CropGallery) through `buildZip`, that when several items share a `fileName` because they have the same millisecond, label and confidence, `_2` and `_3` are added in the ZIP and every entry is included without being overwritten.

### Preconditions

- Checked in the Node environment (`// @vitest-environment node`) through `buildZip` together with `unzipSync` rather than the CropGallery UI, to stay close to the real `buildZip` (the UI call is checked in IT-GAL-010)
- 3 gallery items (same `fileName`, different byte contents)

### Input

- The 3 items above

### Steps

1. Run `buildZip` to get a Blob
2. Unpack the `arrayBuffer` with `unzipSync`

### Expected results

- The entry names are `a.jpg`, `a_2.jpg`, `a_3.jpg`
- The contents of each entry match the original bytes in display order (newest first)

### Notes

To avoid overlap with the unit tests of `dedupeFileNames`, only the consistency of data passed from `blob → zip` is checked.

---

## 6-3. Flow 3: Camera and mode switching

## IT-CAM-001 Conditions of the camera start call

- **ID**: IT-CAM-001
- **Aspect**: UI-API interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when SCR-01 is shown, `getUserMedia` is called with the specified arguments and the stream is connected to the video.

### Preconditions

- Spy on `getUserMedia`. `enumerateDevices` returns 1 videoinput

### Input

- None

### Steps

1. Render CameraMode

### Expected results

- `getUserMedia` is called once with `{ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }`
- The obtained stream is set as the video's `srcObject`
- After the video size has loaded, the display area's aspect ratio matches the video

### Notes

-

## IT-CAM-002 Tracking reset on camera switch

- **ID**: IT-CAM-002
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that switching stops all tracks of the current stream, flips facingMode and requests a new stream, resets the tracker, and keeps auto-crop ON/OFF (SEQ-04).

### Preconditions

- `enumerateDevices` returns 2 videoinputs. Spy on the tracks' `stop`
- Auto-crop ON, 1 crop already made of a `cup` in the same place

### Input

- Switch camera button

### Steps

1. Press the switch camera button
2. Wait for the new stream
3. Return `detections` with `cup` in the same place

### Expected results

- `stop` is called on all tracks of the old stream
- The 2nd `getUserMedia` call uses `facingMode: { ideal: 'user' }`
- The status stays "● Collecting" (ON/OFF kept)
- Step 3: because the tracker was reset, the `cup` in the same place counts as new and is cropped again

### Notes

Switching once more returns to `environment`.

## IT-CAM-003 Races during switching (request pending, old requests)

- **ID**: IT-CAM-003
- **Aspect**: Asynchronous race
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that switching while a request is pending is ignored, and that the stream from an old request is discarded (all tracks stopped) even if it resolves later (generation counter).

### Preconditions

- The test can control when `getUserMedia` resolves. 2 videoinputs

### Input

- Press switch while the 1st request is unresolved. Also resolve an old request later

### Steps

1. Render (the 1st request is held)
2. Press the switch button (request pending)
3. Resolve the 1st request
4. After the camera has started, press switch, and press it again while the 2nd request is held

### Expected results

- Step 2: the number of `getUserMedia` calls does not increase
- Step 3: the stream is connected and the switch button can be used
- Step 4: when the old request resolves later, `stop` is called on all tracks of its stream, and only the stream from the latest request is set on the video

### Notes

-

## IT-CAM-004 When the switch button is shown

- **ID**: IT-CAM-004
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the switch button is hidden with fewer than 2 `videoinput` devices and shown with 2 or more.

### Preconditions

- Mock `enumerateDevices`

### Input

- 1, 2 and 0 videoinputs

### Steps

1. Render CameraMode with each number of devices

### Expected results

- 1 and 0: there is no "Switch camera" button
- 2: it is shown

### Notes

Other kinds such as `audioinput` are not counted.

## IT-CAM-005 Display for each camera error type and guidance to Upload Image

- **ID**: IT-CAM-005
- **Aspect**: Validation error propagation
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that each `getUserMedia` exception name (or lack of support) shows the matching message and a "Use Upload Image" button, and that the button goes to SCR-02 (the classification logic itself is covered by unit tests).

### Preconditions

- App is rendered and can switch to Live Camera

### Input

- (a) `navigator.mediaDevices` is undefined
- (b) `NotAllowedError`
- (c) `NotFoundError`
- (d) `NotReadableError`
- (e) Unknown error (`Error('x')`)

### Steps

1. Select Live Camera with each input
2. Check the banner text
3. Press "Use Upload Image"

### Expected results

- (a) MSG-E02, (b) MSG-E03, (c) MSG-E04, (d) MSG-E05, (e) MSG-E05
- The "Use Upload Image" button is shown in every case
- Pressing the button shows the image upload screen (SCR-02), with no confirmation dialog because the gallery is empty
- An ERROR log is written (including the exception name and message)

### Notes

-

## IT-CAM-006 A camera error stops auto-crop

- **ID**: IT-CAM-006
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when a camera problem occurs while auto-crop is ON, auto-crop stops, the start button is disabled and the existing gallery is kept.

### Preconditions

- Auto-crop ON, 1 gallery item, 2 videoinputs

### Input

- The new request during switching fails with `NotReadableError`

### Steps

1. Press the switch button and make the new request fail
2. Check the state

### Expected results

- MSG-E05 is shown and the status shows an error
- Auto-crop is OFF and the start button is disabled
- The 1 gallery item remains, and ZIP, individual download and delete still work

### Notes

-

## IT-CAM-007 Camera disconnected during playback

- **ID**: IT-CAM-007
- **Aspect**: External service failure
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when the stream's track becomes `ended`, it is treated as `CAMERA_IN_USE`, the message specified in the design is shown (not MSG-E04), and auto-crop stops.

### Preconditions

- Camera started. Auto-crop ON. The track's `onended` can be fired

### Input

- The track's `ended` event

### Steps

1. Fire `ended`
2. Check the screen

### Expected results

- A camera error banner is shown and auto-crop stops
- The text is MSG-E05, which corresponds to `CAMERA_IN_USE`

### Notes

Detailed design 3-2 says `track.onended` is "treated as `CAMERA_IN_USE` (MSG-E04)", which disagrees with the table in 5-2 (IN_USE → MSG-E05). The design document needs checking (carried over).

## IT-CAM-008 Banner display priority

- **ID**: IT-CAM-008
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that when several states apply at once, StatusBanner shows only one, by priority (E01 > camera error > W01 > W02 > loading).

### Preconditions

- A mock setup that can create each state separately

### Input

- Combinations of states: (E01 + camera error), (camera error + W01), (W01 + W02)

### Steps

1. Create each combination and check the banner

### Expected results

- Only one banner is ever shown, with the higher-priority text
- When the higher-priority state clears, the next text is shown

### Notes

-

## IT-CAM-009 Mode switch confirmation (DLG-03)

- **ID**: IT-CAM-009
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that trying to switch to Upload Image with a non-empty gallery shows a confirmation dialog, that Cancel stays on SCR-01, and that OK discards the gallery and goes to SCR-02.

### Preconditions

- App rendered with Live Camera selected. 2 gallery items (with the count reported to App)
- Spy on `window.confirm`, `revokeObjectURL` and the tracks' `stop`

### Input

- confirm: false → true

### Steps

1. Set confirm to false and press Upload Image
2. Set confirm to true and press Upload Image

### Expected results

- Step 1: the confirmation is MSG-C02 "Switching modes will discard 2 images in the gallery. Continue?". SCR-01 stays, the 2 gallery items and the camera continue, and `revokeObjectURL` is not called
- Step 2: SCR-02 (the image detection screen) is shown and the CameraMode unmount cleanup runs (tracks `stop`, Worker `terminate`, Object URLs released)
- With 1 item, `1 image` is shown

### Notes

-

## IT-CAM-010 With an empty gallery, switches without confirmation

- **ID**: IT-CAM-010
- **Aspect**: Feature interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that with 0 gallery items the mode switches without calling `window.confirm`, including after deleting all items.

### Preconditions

- IT-CAM-009 setup is reused. Delete the only gallery item so the count is 0

### Input

- Upload Image button

### Steps

1. Delete all (OK in DLG-01)
2. Press Upload Image

### Expected results

- `window.confirm` is called only once, for DLG-01, and not for the mode switch
- SCR-02 is shown
- On returning to Live Camera, the camera is requested again, the gallery is empty and auto-crop is OFF

### Notes

-

## IT-CAM-011 When beforeunload is registered

- **ID**: IT-CAM-011
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the `beforeunload` listener is registered only while the gallery has at least 1 item, and that it requests a leave confirmation when fired (DLG-02).

### Preconditions

- IT-LOOP-001 mock setup is reused

### Input

- Change the gallery count 0 → 1 → 0

### Steps

1. Fire `beforeunload` with 0 items and check `defaultPrevented`
2. Add 1 item with a crop and fire `beforeunload`
3. Delete the item and fire `beforeunload`
4. Add 1 item again, unmount and fire `beforeunload`

### Expected results

- Step 1: `defaultPrevented` is false
- Step 2: `preventDefault` is called (`defaultPrevented` is true) and `returnValue` is set
- Step 3: `defaultPrevented` is false when fired (listener removed)
- Step 4: no listener remains after unmounting

### Notes

The text and actual display of the browser's standard dialog are checked on a real device (carried over to the system tests).

## IT-CAM-012 Cleanup on unmount (camera)

- **ID**: IT-CAM-012
- **Aspect**: Resource release
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that unmounting CameraMode stops all camera tracks and clears `video.srcObject`. Also checks that if it unmounts while a request is pending, a stream that resolves late is stopped.

### Preconditions

- IT-CAM-003 setup is reused

### Input

- (a) Unmount after the camera has started, (b) unmount while a request is pending and resolve it later

### Steps

1. (a) Unmount
2. (b) Unmount with the request held, then resolve it

### Expected results

- (a) `stop` is called on all tracks and `srcObject` becomes null
- (b) `stop` is called on all tracks of the stream that resolves later
- No stream is connected to the video afterward

### Notes

-

## IT-CAM-013 When camera permission is requested

- **ID**: IT-CAM-013
- **Aspect**: UI-API interaction
- **Runner**: vitest
- **Reason**: -

### Summary

Checks that the initial view is SCR-02 without calling `getUserMedia`, and that it is first called when Live Camera is selected (requirement 5-3-1). The privacy notice (MSG-I01) is shown in the header in both modes.

### Preconditions

- Render App. Spy on `getUserMedia`

### Input

- Live Camera button, Upload Image button

### Steps

1. Check the initial display
2. Press Live Camera
3. Press Upload Image (gallery empty)

### Expected results

- Step 1: `getUserMedia` is called 0 times, the image detection screen is shown and the privacy notice is visible
- Step 2: `getUserMedia` is called once and the privacy notice is still visible
- Step 3: the camera tracks are stopped

### Notes

-

## IT-CAM-014 Camera denied in a real browser

- **ID**: IT-CAM-014
- **Aspect**: External service failure
- **Runner**: playwright
- **Reason**: -

### Summary

Selects Live Camera with camera permission denied and checks that MSG-E03 and the "Use Upload Image" guidance are shown, and that image upload can be used from there.

### Preconditions

- Run without the flag that grants the fake camera automatically (`--use-fake-ui-for-media-stream`), or do not grant camera permission in the context (denied state)

### Input

- None

### Steps

1. Open the app and select Live Camera
2. Check the banner
3. Press "Use Upload Image"

### Expected results

- MSG-E03 is shown and the start button is disabled
- "Use Upload Image" shows the image upload screen

### Notes

-

## IT-CAM-015 Response headers and absence of external requests

- **ID**: IT-CAM-015
- **Aspect**: Security headers / CORS
- **Runner**: playwright
- **Reason**: -

### Summary

Checks that the preview (production-equivalent) server adds the FILE-04 headers, and that normal use makes no external requests, sends no images and writes nothing to storage.

### Preconditions

- IT-LOOP-020 environment is reused (the server must apply `serve.json`; if `vite preview` does not, use `serve dist`)

### Input

- Response headers of the document request, network log

### Steps

1. Open the page and check the document's response headers
2. In Live Camera, start auto-crop, add at least 1 item to the gallery, and run an individual download and a ZIP download
3. Check the list of network requests made during this, and localStorage / sessionStorage / IndexedDB / cookies

### Expected results

- `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Permissions-Policy: camera=(self)` are present
- All requests are same-origin and none sends a body such as POST (only GETs for the model, WASM, JS and CSS)
- No image-related data is written to any storage

### Notes

-

## IT-CAM-016 Front/rear camera switching on a real device

- **ID**: IT-CAM-016
- **Aspect**: State transition
- **Runner**: manual
- **Reason**: needs a real device (phone) with physical front and rear cameras; a fake camera cannot reproduce the difference in facingMode

### Summary

Switches between front and rear on a phone (iOS Safari / Android Chrome) and checks that video, boxes and crops stay in correspondence.

### Preconditions

- A real device with HTTPS access and two cameras

### Input

- Operate the switch button

### Steps

1. Open Live Camera, select a target class and start auto-crop
2. Switch to the front camera with the switch button
3. Show a target object and check that it is cropped
4. Switch again to return to the rear camera

### Expected results

- After switching, the video is shown and boxes overlap the objects (the front camera is not mirrored)
- The crops correspond to the objects in the video
- Objects in view before switching count as new after switching
- The layout is not broken in portrait

### Notes

If this overlaps with a manual check in the system tests, it may be merged there.

## IT-CAM-017 Camera permission inside the HF Space iframe

- **ID**: IT-CAM-017
- **Aspect**: Configuration differences
- **Runner**: manual
- **Reason**: needs the production environment of the Hugging Face Space (iframe, real domain, real headers), which cannot be reproduced locally

### Summary

Checks that `Permissions-Policy: camera=(self)` and COEP do not stop the camera from working in the iframe on the Space page (note in detailed design 4-1).

### Preconditions

- The app is deployed to the HF Space

### Input

- Both the Space page (iframe) and the direct URL (`*.hf.space`)

### Steps

1. Select Live Camera on the Space page
2. Do the same at the direct URL

### Expected results

- It is recorded where the camera can be used
- If it cannot be used in the iframe, it can be concluded that Permissions-Policy must be reviewed or users pointed to the direct URL

### Notes

Results are kept in the execution report (not written in this specification).

---

## 7. Review results (notes from writing)

- Left out because unit tests cover it: `iou` / `filterTargets` / `toPixelRect` / `inferenceSize`, boundary values of `Tracker` (IoU=0.3, missed=14/15), `buildFileName` / `dedupeFileNames` / `buildZipName`, `classifyCameraError`, `galleryReducer` (limit 199/200)
- Replaced with stubs, and why (vitest): Worker/WASM (cannot run in jsdom), `getUserMedia` (no real camera), `createImageBitmap` / `cropToJpeg` (jsdom has no ImageBitmap or real JPEG encoding). The real ones are covered by playwright (IT-LOOP-020 to 022, IT-GAL-015 to 016).
- Points to confirm in the design documents (carried over):
  - IT-CAM-007: Detailed design 3-2 gives MSG-E04 as the message when a track is disconnected, but in the table in 5-2 `CAMERA_IN_USE` is MSG-E05. Check which is correct together with the implementation.
  - Consistency between basic design 2-3, "release the kept frame when auto-crop stops", and detailed design SEQ-05, "let crops in progress finish", is checked in IT-LOOP-014.
- Carried over to system tests / manual: portrait display on real phones, FPS targets (at least 5 on PC / 2 on phones, drop within 20%), download behavior in iOS Safari, actual display of the `beforeunload` dialog.
