# System test specification: camera environment, performance, guidance on failure and privacy (including non-functional tests)

- Created: 2026-12-05
- Test level: system
- Input: `docs/specs/requirements-definition.md` (F-09, O-06, chapter 5 Non-functional requirements) / screen details are in `docs/specs/basic-design.md` chapter 2 and texts in `docs/specs/detailed-design.md` 5-3
- The mapping from requirements to cases, the test environment policy and the test data (videos V-*) are shared from chapters 2 to 4 of `auto-crop-collection.md`.

## 1. Test policy

- Checks camera switching, the FPS display, guidance when the camera, model or server fails, and the promise that images never leave the device, through results the user can see.
- The performance targets (5-2-2) are "target values" in the requirements, and measurements depend on the device, so they are done manually. Automated tests only check things like "the display appears" and "the wait is not too long". Performance testing and vulnerability assessment (including running `npm audit` / `cargo audit`) are left to dedicated processes and are out of scope here.
- Screen text is in English. Text on the screen is shown in quotation marks (`" "`).
- Execution results such as pass/fail are not written in this document.

## 2. Additional test data and environment

- A fake camera with 1 device (default) and a fake camera with 2 devices (equivalent to `--use-fake-device-for-media-stream=device-count=2`; if Chromium does not support it, switch ST-ENV-003 to manual).
- To check permission denial, use a browser without the setting that grants the permission dialog automatically (set to deny permission).
- Real devices to check (manual): phones (iOS / Android), the production URL on the HF Space.

## 3. Test case list

## ST-ENV-001 The front and rear cameras can be switched on a phone

- **ID**: ST-ENV-001
- **Aspect**: Normal scenario
- **Runner**: manual
- **Reason**: needs the front and rear cameras of a real phone, which the automated test environment cannot reproduce
- **Requirement ID**: F-09

### Summary
Switches between front and rear on a phone and checks that the video changes.

### Preconditions
- A phone with front and rear cameras (both iOS Safari and Android Chrome). The production URL on the HF Space.

### Steps
1. Open "Live Camera" and allow camera use.
2. Check that the video is from the rear camera (initial).
3. Press the "Switch camera" button.
4. Press it again.

### Expected results
- In step 2, video from the rear camera appears.
- After step 3, it switches to video from the front camera (facing the user).
- After step 4, it returns to the rear camera. The screen does not freeze and no error appears while switching.

---

## ST-ENV-002 The switch button does not appear on devices with only one camera

- **ID**: ST-ENV-002
- **Aspect**: Behavior by permission and state
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-09

### Summary
Does not show an unusable button where switching is impossible.

### Preconditions
- Fake camera with 1 device.

### Steps
1. Press "Live Camera" and wait for the video.
2. Look at the control panel.

### Expected results
- The "Switch camera" button is not shown. Other operations (start, class selection etc.) work as usual.

---

## ST-ENV-003 Auto-crop continues after switching cameras, and the same object is cropped as new

- **ID**: ST-ENV-003
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-09, F-03

### Summary
The collecting state is kept after switching, and objects in view after the switch count as new.

### Preconditions
- Fake camera with 2 devices. Video V-CUP-STAY. "cup" is selected, auto-crop has been started and the gallery has 1 image.

### Steps
1. Press the "Switch camera" button.
2. Wait a few seconds for the video to switch.
3. Check the status and the gallery count.

### Expected results
- The status stays "● Collecting".
- If the camera after the switch also shows the cup, the gallery count becomes "2 / 200" (it counts as new after the switch).
- No error is shown.

---

## ST-ENV-004 The inference speed (FPS) is shown on screen

- **ID**: ST-ENV-004
- **Aspect**: Display accuracy
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: O-06

### Summary
The current detection speed is shown as a number near the status and is updated.

### Preconditions
- Fake camera video: any. Live Camera is open and the model is ready.

### Steps
1. Look at the "FPS" display next to the status.
2. Wait a few seconds and look again.

### Expected results
- A number above 0 is shown in the form "N FPS" and is updated over time. While the model is loading, no number is shown, or 0 is shown.

---

## ST-ENV-005 Detection speed targets (at least 5 FPS on PC, at least 2 FPS on phones, drop within 20%)

- **ID**: ST-ENV-005
- **Aspect**: Perceived performance
- **Runner**: manual
- **Reason**: performance depends on the real device, and a person has to read the measured values and compare them with the targets
- **Requirement ID**: O-06, 5-2-2

### Summary
Reads the FPS display on real devices and checks whether the targets are met and whether the drop caused by auto-crop is within 20%.

### Preconditions
- A typical laptop (from the last few years) and a mid-range phone. The HF Space production URL. Close other apps.

### Steps
1. Open Live Camera and, with auto-crop stopped, show an object to the camera and read the FPS display for about 30 seconds (record the average).
2. Select "cup" or similar, start auto-crop and read the FPS display for about 30 seconds under the same conditions.
3. Do this on both the PC and the phone.

### Expected results
- At least 5 FPS on the PC and at least 2 FPS on the phone.
- The FPS in step 2 is no more than 20% lower than in step 1.
- If a target is missed, record the measured values and device information as input for a review (the requirements define them as target values).

---

## ST-ENV-006 "Loading" is shown during the first view, and the app can be used once ready

- **ID**: ST-ENV-006
- **Aspect**: Perceived performance
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-2-2

### Summary
Keeps the user informed while waiting for the model to load.

### Preconditions
- Open the production build. Throttle the network so that the model takes a few seconds to load.

### Steps
1. Open the app and press "Live Camera".
2. Watch the screen until it is ready.

### Expected results
- "Loading model…" is shown while loading.
- When ready, the message disappears, the status becomes "Stopped" and the app can be used.

---

## ST-ENV-007 Targets: first view within 10 seconds, crop display within 0.5 seconds

- **ID**: ST-ENV-007
- **Aspect**: Perceived performance
- **Runner**: manual
- **Reason**: needs real measurements (with a stopwatch) of perceived time on a typical connection and real device
- **Requirement ID**: 5-2-2

### Summary
Measures waiting times in the real environment (HF Space, typical connection).

### Preconditions
- The HF Space production URL (with the browser cache cleared). A typical PC connection.

### Steps
1. Start a stopwatch when the page is opened, and press "Live Camera".
2. Record the time until "Loading model…" disappears and the app can be used.
3. Start auto-crop and, by stepping through a screen recording frame by frame, measure the time from the moment an object is shown until its thumbnail appears in the gallery.

### Expected results
- Step 2 is within 10 seconds (including the first load).
- Step 3 is within 0.5 seconds.
- If exceeded, record the measured values.

---

## ST-ENV-008 Creating a ZIP of 200 images starts saving within 10 seconds

- **ID**: ST-ENV-008
- **Aspect**: Perceived performance
- **Runner**: manual
- **Reason**: needs the time measured on a real device, and the save dialog depends on the browser
- **Requirement ID**: F-08, 5-2-2

### Summary
Whether saving the ZIP starts within 10 seconds when the gallery is at the limit (200 images).

### Preconditions
- 200 images in the gallery (made in the same way as ST-GAL-017). A typical PC browser.

### Steps
1. Start a stopwatch when "Download all (ZIP)" is pressed.
2. Record the time until the save dialog or the start of the download is shown.

### Expected results
- Saving starts within 10 seconds. Until then the button shows "Creating ZIP…".

---

## ST-ENV-009 When camera use is denied, the reason and an alternative are shown

- **ID**: ST-ENV-009
- **Aspect**: Recovery path on failure
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-1-2, 5-3-1

### Summary
Denying camera permission is not a dead end; the user is guided to image upload.

### Preconditions
- A browser set to deny camera permission.

### Steps
1. Press "Live Camera".
2. Choose "Block" when asked about camera use (or it is denied automatically).
3. Check the error message and the link on screen.
4. Press "Use Upload Image".

### Expected results
- "Camera access was denied. Allow camera access in your browser settings, or try Upload Image." is shown.
- After step 4, the image upload screen appears and image detection can be used.
- The auto-crop start button cannot be pressed or used.

---

## ST-ENV-010 When no camera is found, the reason and an alternative are shown

- **ID**: ST-ENV-010
- **Aspect**: Recovery path on failure
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-1-2

### Summary
On a device without a camera, the reason and an alternative are clear.

### Preconditions
- A browser started without a fake camera (no camera device exists).

### Steps
1. Press "Live Camera".
2. Check the error message and press "Use Upload Image".

### Expected results
- "No camera found. Try Upload Image instead." is shown.
- "Use Upload Image" leads to the image upload screen.
- Note: the case where another app is using the camera ("Could not start the camera. It may be in use by another app.") is checked on a real device together with ST-ENV-001.

---

## ST-ENV-011 Camera permission is first requested when Live Camera is selected

- **ID**: ST-ENV-011
- **Aspect**: Behavior by permission and state
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-3-1

### Summary
Just opening the app does not ask for camera permission.

### Preconditions
- With a fake camera. Requests for camera use can be recorded.

### Steps
1. Open the app and wait a few seconds on the image upload screen.
2. Press "Live Camera".

### Expected results
- During step 1, there is no camera permission prompt and no camera-in-use indicator.
- Camera use starts for the first time after step 2.

---

## ST-ENV-012 A message is shown when the model fails to load

- **ID**: ST-ENV-012
- **Aspect**: Recovery path on failure
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-1-2

### Summary
When the model cannot be fetched, the user can take the next step, reloading.

### Preconditions
- Make fetching the model file fail (block the request).

### Steps
1. Press "Live Camera".
2. Wait a while.

### Expected results
- "Failed to load the model. Please reload the page." is shown and the auto-crop start button cannot be pressed.

---

## ST-ENV-013 After the page has loaded, the app keeps working even if the server stops

- **ID**: ST-ENV-013
- **Aspect**: Recovery path on failure
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-1-2

### Summary
Detection, cropping and downloads continue even if the network is lost after loading.

### Preconditions
- Fake camera video V-CUP-CYCLE. Live Camera is open, "cup" is selected, auto-crop has been started and at least 1 image has been collected.

### Steps
1. Take the browser offline (reproducing a stopped server).
2. Wait for two cycles of the cup appearing.
3. Download an image individually and all images as a ZIP.

### Expected results
- Detection, boxes and cropping continue, and the gallery grows.
- The individual download and the ZIP download succeed.

---

## ST-ENV-014 No external communication during use (automated check)

- **ID**: ST-ENV-014
- **Aspect**: Requirement coverage
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-3-2

### Summary
Camera video, crops and ZIPs are not sent outside, and the app communicates only with its own origin.

### Preconditions
- Record all browser traffic. Fake camera video V-CUP-CYCLE.

### Steps
1. Start recording traffic, then open the app.
2. Run auto-crop in Live Camera and collect a few images.
3. Download an image individually and all images as a ZIP.
4. Check the recorded traffic.

### Expected results
- All requests go only to the origin that serves the app.
- There is not a single request to an external delivery network (CDN), analytics, advertising or similar.
- There is not a single request that sends image data (a request with a data upload).

---

## ST-ENV-015 Confirm through network monitoring in the real environment that no images are sent

- **ID**: ST-ENV-015
- **Aspect**: Requirement coverage
- **Runner**: manual
- **Reason**: checking traffic on the production HF Space and real devices requires a person to read developer tools or network monitoring tools and judge
- **Requirement ID**: 5-3-2

### Summary
Checks by eye in production, from the traffic, that images do not leave the device.

### Preconditions
- The HF Space production URL. The network panel of the browser's developer tools (or an equivalent monitoring tool).

### Steps
1. Open the network panel and clear the log.
2. Open Live Camera, wait for the model to finish loading, and clear the log once.
3. Collect a few images with auto-crop, then do an individual download and a ZIP download.
4. Check the requests added during that time.

### Expected results
- During step 3, there are no new requests (or only requests that contain no images).
- There are no requests to external services.

---

## ST-ENV-016 Every screen shows that images are processed on the device and never uploaded

- **ID**: ST-ENV-016
- **Aspect**: Display accuracy
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-3-2

### Summary
The privacy notice appears at the top of the screen in both modes to reassure users.

### Preconditions
- The app has just been opened.

### Steps
1. Look at the header of the image upload screen.
2. Switch to "Live Camera" and look at the header.

### Expected results
- Both screens show "🔒 All images are processed on your device and never uploaded."

---

## ST-ENV-017 Collected images are not saved in browser storage

- **ID**: ST-ENV-017
- **Aspect**: Requirement coverage
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-3-2, 4-4

### Summary
The gallery exists only in memory and leaves nothing in browser storage.

### Preconditions
- Fake camera video V-CUP-CYCLE. Start with empty browser storage (local storage, session storage, IndexedDB, cookies).

### Steps
1. Collect a few images with auto-crop.
2. Check the contents of browser storage.

### Expected results
- No images or image information are stored in local storage, session storage, IndexedDB or cookies.

---

## ST-ENV-018 The production build's serving settings (COOP/COEP) are active

- **ID**: ST-ENV-018
- **Aspect**: Requirement coverage
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-3-3

### Summary
The existing secure serving settings are kept and the app runs in an isolated state.

### Preconditions
- `npm run preview` of the production build.

### Steps
1. Open the app and check the settings the page is served with (response headers).
2. Check that detection works in Live Camera.

### Expected results
- The page response has the COOP (`same-origin`) and COEP (`require-corp`) settings.
- Detection and cropping work as usual.
- Note: the same settings in Docker (HF Space production) are checked with developer tools together with ST-ENV-019.

---

## ST-ENV-019 On the HF Space (inside the iframe), the camera works and the COOP/COEP settings are kept

- **ID**: ST-ENV-019
- **Aspect**: Alternative flow
- **Runner**: manual
- **Reason**: camera permission in the HF Space iframe can only be reproduced in production
- **Requirement ID**: 5-3-1, 5-3-3

### Summary
The camera works both on the HF Space page (embedded in an iframe) and at the direct URL.

### Preconditions
- The public HF Space page and the app's direct URL (`*.hf.space`). A PC webcam.

### Steps
1. Press "Live Camera" on the HF Space page (inside the iframe) and check the camera permission prompt.
2. Allow it, run auto-crop and collect a few images.
3. Do the same at the direct URL.
4. With developer tools, check that the response headers of the page at the direct URL have the COOP / COEP settings.

### Expected results
- Both in the iframe and at the direct URL, camera permission is requested, video and detection work after it is granted, and images are collected.
- If it cannot be allowed in the iframe, an error (the reason and guidance to Upload Image) is shown.
- In step 4, the COOP / COEP settings are present.

---

## ST-ENV-020 Images and ZIPs can be downloaded in iOS Safari

- **ID**: ST-ENV-020
- **Aspect**: Alternative flow
- **Runner**: manual
- **Reason**: download behavior in iOS Safari (save location, handling in the Files app) can only be checked on a real device
- **Requirement ID**: F-07, F-08

### Summary
Individual downloads and ZIPs can be kept by the user in Safari on an iPhone.

### Preconditions
- iPhone (iOS Safari). The HF Space production URL. The gallery has a few images.

### Steps
1. Press the download button of one image.
2. Follow the save prompt or save location and check the file in the Files app.
3. Press "Download all (ZIP)" and check in the same way.

### Expected results
- The image and the ZIP can be saved, the file names follow the rule (`cup_...jpg`, `crops_....zip`), the image opens and the ZIP can be unpacked.
- If saving fails in some way, record the behavior and a workaround (for example, press and hold to save).

---

## ST-ENV-021 The UI does not freeze during auto-crop

- **ID**: ST-ENV-021
- **Aspect**: Perceived performance
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 5-2-3

### Summary
The screen responds immediately to buttons and the slider even during detection and cropping.

### Preconditions
- Fake camera video V-FIVE-CUPS-CYCLE. "cup" is selected and auto-crop has been started.

### Steps
1. While collecting, move the threshold slider.
2. Change which target classes are checked.
3. Press the delete button of an image.

### Expected results
- Each operation is reflected on screen within about 1 second (the screen does not freeze).

---

## ST-ENV-022 The layout is easy to use on a phone in portrait

- **ID**: ST-ENV-022
- **Aspect**: Accessibility / usability
- **Runner**: manual
- **Reason**: appearance and ease of tapping in portrait on a real device have to be judged with human eyes and fingers
- **Requirement ID**: 3-3 (usage scenes), F-01, F-05

### Summary
On a phone in portrait, the order is camera video → control panel → gallery, and it is easy to use.

### Preconditions
- A phone (less than 900px wide). The HF Space production URL.

### Steps
1. Open "Live Camera" in portrait.
2. Scroll down and check the order.
3. Open and close the target class list (collapsible) and select "cup".
4. Start auto-crop, then check and delete images in the gallery.

### Expected results
- From top to bottom: "camera video", "control panel", "gallery".
- The class list is collapsed and can be opened and closed to make a selection.
- Buttons and checkboxes are easy to tap and the screen does not overflow sideways.
