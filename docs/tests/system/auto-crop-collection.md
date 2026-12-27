# System test specification: auto-crop collection flow (select classes → auto-crop → images collect in the gallery)

- Created: 2026-12-05
- Test level: system
- Input: `docs/specs/requirements-definition.md` (F-01 to F-05, 4-3, 4-4) / screen details are in `docs/specs/basic-design.md` chapter 2 and texts in `docs/specs/detailed-design.md` 5-3
- Related files: gallery operations, downloads and the limit are in `auto-crop-gallery-download.md`; environment and non-functional tests are in `auto-crop-environment.md`

## 1. Test policy

- Checks, through what the user sees on screen, that the user can go through "open Live Camera → select target classes → start auto-crop → point the camera at an object → crops accumulate".
- Checks the rule "crop once only when an object newly appears" (requirement 4-3 (1)) in each situation: the object stays in view, disappears, reappears, or several are in view at once.
- Internal tracking calculations (IoU values etc.) are covered by unit tests; here only the number and content of images the user sees are checked.
- The UI is in English (buttons are named `Start auto-crop` etc.). Text on the screen is shown in quotation marks (`" "`).
- Execution results such as pass/fail are not written in this document.

## 2. Scope and mapping from requirements to cases (shared by the 3 files)

| Requirement ID | Description | Cases |
| --- | --- | --- |
| F-01 | Target class selection | ST-CROP-001, 002, 003, 004, ST-ENV-022 |
| F-02 | Start/stop auto-crop | ST-CROP-005, 006, 007, ST-GAL-019 |
| F-03 | New-appearance check and crop | ST-CROP-001, 008 to 012, 016 |
| F-04 | Confidence threshold | ST-CROP-013, 014, 015 |
| F-05 | Gallery display | ST-CROP-001, ST-GAL-001, 002, ST-ENV-022 |
| F-06 | Delete / sort out | ST-GAL-003 to 006 |
| F-07 | Individual download | ST-GAL-007, 008, ST-CROP-017, ST-ENV-020 |
| F-08 | Bulk ZIP download | ST-GAL-009 to 012, ST-ENV-008, 020 |
| F-09 | Camera switching | ST-ENV-001, 002, 003 |
| F-10 | Leave warning | ST-GAL-013 to 016 |
| F-11 | Gallery limit | ST-GAL-017, 018, 019, ST-CROP-016 |
| O-06 | Inference speed (FPS) display | ST-ENV-004, 005 |
| 4-3 (2) | Crop quality | ST-CROP-017, 018 |
| 4-3 (3) | File naming rule | ST-GAL-007, 008, 009 |
| 4-3 (4) | Box display for non-target classes | ST-CROP-011 |
| 4-4 | Out of scope (no persistent storage) | ST-GAL-020 |
| 5-1 | Availability (guidance on failure, no dependence on the server) | ST-ENV-009 to 013 |
| 5-2 | Performance targets | ST-ENV-005 to 008, 021 |
| 5-3 | Security (nothing sent, nothing stored, same origin) | ST-ENV-011, 014 to 019 |

Requirements O-01 to O-05 are "desirable functions" and are not verified this time.

## 3. Test environment policy

- Automated (playwright): Chromium. Uses the fake camera with `--use-fake-device-for-media-stream`, `--use-fake-ui-for-media-stream` (grants the permission dialog automatically) and `--use-file-for-fake-video-capture=<test video>.y4m`. Runs against the production build (`npm run build`, then `npm run preview`). Downloads are captured with the download event, and the names and contents of the saved files are checked.
- Manual: real cameras on phones and PCs, production on the HF Space, iOS Safari.
- The fake camera video loops. Using a video in which the object disappears or appears when it returns to the start makes it easier to reproduce new appearances.
- There are no user accounts (no login). No cleanup is needed (the gallery is only in browser memory and disappears when the page closes). Each case starts from a newly opened browser and does not depend on other cases.

## 4. Test data policy

Fake camera videos for testing (1280×720, y4m). Footage that could identify a person, such as faces, is not used; the material has no license problems or is a synthetic image made for this purpose.

| Video | Description |
| --- | --- |
| V-EMPTY | Background only, with nothing detectable |
| V-CUP-STAY | One cup stays still in view for the whole video (confidence is high enough; shown large) |
| V-CUP-CYCLE | Repeats "no cup for about 1 second → cup for about 3 seconds → no cup for about 3 seconds (gone for 15 frames or more)" |
| V-CUP-GAP-SHORT | Includes a moment where the cup is hidden for only about 0.2 seconds and comes right back (missing for fewer than 15 frames) |
| V-TWO-CUPS | Two cups stay in view at the same time, apart from each other |
| V-MIXED | A cup, a bottle and a person (an illustration is fine) in view at the same time |
| V-LOWCONF | A cup with a confidence of about 0.3 to 0.45, for example because it is small or blurred |
| V-PHONE | A cell phone is in view |
| V-FIVE-CUPS-CYCLE | Five cups in view, apart from each other, that all disappear and reappear together in a repeating cycle (for reaching the limit of 200) |

## 5. Test case list

## ST-CROP-001 Selecting target classes and pointing the camera collects crops in the gallery (main scenario)

- **ID**: ST-CROP-001
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-01, F-02, F-03, F-05

### Summary
Checks that the user can follow the basic flow from start to finish and that crops of the intended object collect in the gallery.

### Preconditions
- Use V-CUP-CYCLE as the fake camera video.
- The app has just been opened (the image upload screen is shown).

### Steps
1. Press the "Live Camera" button.
2. After "Loading model…" appears, wait for the camera video and control panel to be shown.
3. Check "cup" in the target class list.
4. Press the "Start auto-crop" button.
5. Wait for two cycles of the cup appearing (about 15 seconds).

### Expected results
- After step 3, the target class heading shows "1" selected.
- After step 4, the status shows "● Collecting" and the button changes to its stop label.
- One image is added to the gallery each time the cup appears, and after the 2nd cycle the gallery count is "2 / 200".
- Each image shows the class name "cup", the confidence (%) and the capture time.
- Newer images come first (top left).

---

## ST-CROP-002 Several classes can be selected, and the number and state of the selection are clear

- **ID**: ST-CROP-002
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-01

### Summary
Several target classes can be selected, and the screen shows which and how many.

### Preconditions
- Fake camera video: V-MIXED. Live Camera is open and the model is ready.

### Steps
1. Look at the target class list and find "cup", "bottle" and "person".
2. Check "cup" and "bottle".
3. Uncheck "bottle".

### Expected results
- The list shows all 80 COCO classes.
- After step 2, the heading shows "2" selected and both are checked.
- After step 3, "1" is shown and only "cup" remains checked.

---

## ST-CROP-003 During a search, select all / clear applies only to visible classes

- **ID**: ST-CROP-003
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-01

### Summary
"Select all" and "Clear" during a search act only on the classes in view.

### Preconditions
- Live Camera has just been opened. No target classes selected.

### Steps
1. Type "ph" in the search box and check that the list is filtered. Note the number of classes shown (N).
2. Press the "Select all" button.
3. Empty the search box to show all classes again and check the number selected.
4. Type "ph" in the search box again and press the "Clear" button.
5. Empty the search box and check the number selected.

### Expected results
- In step 1, only classes with "ph" in their name (cell phone etc.) are shown.
- In step 3, the number selected is N and all other classes are still unselected.
- In step 5, the number selected is "0".

---

## ST-CROP-004 Select all and clear work

- **ID**: ST-CROP-004
- **Aspect**: Boundary / large data
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-01

### Summary
All 80 classes can be selected or cleared in one operation.

### Preconditions
- Live Camera has just been opened. The search box is empty.

### Steps
1. Press the "Select all" button.
2. Press the "Clear" button.

### Expected results
- After step 1, the number selected is "80" and everything is checked.
- After step 2, the number selected is "0" and everything is unchecked.

---

## ST-CROP-005 Detection boxes continue after auto-crop is stopped, and it can be restarted

- **ID**: ST-CROP-005
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-02

### Summary
Stopping (OFF) does not stop detection or the boxes; only cropping stops.

### Preconditions
- Fake camera video V-CUP-CYCLE. Live Camera is open, "cup" is selected and auto-crop has been started. The gallery has at least 1 image.

### Steps
1. Note the current gallery count.
2. Press the stop button.
3. Wait for two cycles of the cup appearing (about 15 seconds).
4. Press the "Start auto-crop" button and wait for one cycle.

### Expected results
- After step 2, the status shows "Stopped".
- During step 3, the cup in the video still gets a detection box, but the gallery count does not grow from step 1.
- After step 4, the status returns to "● Collecting" and a new image is added.

---

## ST-CROP-006 With 0 target classes, auto-crop cannot start and the reason is shown

- **ID**: ST-CROP-006
- **Aspect**: Input error display
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-02, F-01

### Summary
Auto-crop cannot be started without selecting a target class, and it is clear what to do.

### Preconditions
- Live Camera is open and the model is ready. No target classes selected.

### Steps
1. Check the state of the "Start auto-crop" button.
2. Try to press the button.
3. Check "cup".

### Expected results
- In step 1, the button looks unavailable (disabled) and "Select at least one class to start auto-crop." is shown.
- In step 2, nothing happens (it does not start collecting).
- After step 3, the button becomes available and the message disappears.

---

## ST-CROP-007 Cannot start while the model is loading

- **ID**: ST-CROP-007
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-02

### Summary
Auto-crop cannot be started before the model has finished loading.

### Preconditions
- Delay delivery of the model file on purpose (add a few seconds).

### Steps
1. Press the "Live Camera" button.
2. While the model is loading, select a target class and check the state of the "Start auto-crop" button.
3. Wait for loading to finish.

### Expected results
- In step 2, the status shows "Loading model…" and the start button cannot be pressed.
- After step 3, the status changes to "Stopped" and the button can be pressed.

---

## ST-CROP-008 The same object staying in view is not cropped repeatedly

- **ID**: ST-CROP-008
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-03

### Summary
Even if the same object stays in view, only the first crop is made.

### Preconditions
- Fake camera video V-CUP-STAY. Live Camera is open and "cup" is selected.

### Steps
1. Press "Start auto-crop".
2. Keep watching the camera video for about 30 seconds.

### Expected results
- The gallery count stays at "1 / 200" and does not grow.
- The detection box stays on the cup in the video.

---

## ST-CROP-009 An object that disappears and reappears is cropped once more, and short gaps add nothing

- **ID**: ST-CROP-009
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-03

### Summary
An object that returns after being out of view for a set time (15 frames) counts as a new appearance, while a very short gap adds nothing.

### Preconditions
- "cup" selected. Run in two parts (open a new browser for each).

### Steps
1. Start auto-crop with the fake camera video V-CUP-CYCLE and watch three cycles of the cup appearing and disappearing. Check the gallery count.
2. Reopen the browser, start auto-crop with the fake camera video V-CUP-GAP-SHORT and watch for about 20 seconds (long enough for several short gaps). Check the gallery count.

### Expected results
- In step 1, the gallery count is "3", the same as the number of cycles (one per appearance).
- In step 2, the gallery count stays at "1" even when the cup returns after being briefly hidden (about 0.2 seconds).

---

## ST-CROP-010 When several objects of the same class are in view at once, each is cropped once

- **ID**: ST-CROP-010
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-03

### Summary
When two cups are in view at once, they are cropped once each as separate objects.

### Preconditions
- Fake camera video V-TWO-CUPS. "cup" is selected.

### Steps
1. Press "Start auto-crop".
2. Wait about 15 seconds.

### Expected results
- The gallery count becomes "2 / 200" and does not grow after that.
- The two images show different cups.

---

## ST-CROP-011 Non-target classes are not cropped, but boxes are shown for all classes

- **ID**: ST-CROP-011
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-03, 4-3 (4)

### Summary
Classes that are not selected are not cropped. Boxes in the video appear for all classes (target classes have a different color).

### Preconditions
- Fake camera video V-MIXED (shows a cup, a bottle and a person). Only "cup" is selected as a target class.

### Steps
1. Press "Start auto-crop".
2. Wait about 15 seconds.
3. Check the contents of the gallery.
4. Add "bottle" to the target classes.
5. Wait a few seconds.

### Expected results
- During step 2, boxes for the cup, bottle and person are shown in the video, and only the cup is highlighted in a different color.
- In step 3, the gallery has only "cup" images and no bottle or person.
- After step 5, the bottle that has been in view counts as a newly appeared object from the moment it is selected, and a "bottle" image is added.

---

## ST-CROP-012 After stop → start, all target objects in view are cropped as new

- **ID**: ST-CROP-012
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-03

### Summary
Turning auto-crop OFF→ON resets its memory, and target objects in view are cropped once more.

### Preconditions
- Fake camera video V-CUP-STAY. "cup" is selected, auto-crop has been started and 1 image has been collected.

### Steps
1. Check that the gallery count is "1".
2. Press the stop button.
3. Press "Start auto-crop".
4. Wait a few seconds.

### Expected results
- After step 4, the gallery count becomes "2 / 200" (the same cup counts as new and one more image is added). It does not grow after that.

---

## ST-CROP-013 Range, initial value and step of the threshold slider

- **ID**: ST-CROP-013
- **Aspect**: Boundary / large data
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-04

### Summary
The slider moves within the specified range and steps, and the current value is visible.

### Preconditions
- Live Camera has just been opened.

### Steps
1. Check the initial value shown for the threshold slider.
2. Move the slider to the minimum.
3. Move the slider to the maximum.
4. Move it one step with the left arrow key.

### Expected results
- In step 1, "0.50" is shown.
- It shows "0.25" in step 2 and "0.95" in step 3, and moves no further.
- In step 4, the value changes by one step of 0.05 (0.95 → 0.90).

---

## ST-CROP-014 Objects with confidence below the threshold are not cropped

- **ID**: ST-CROP-014
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-04

### Summary
Detections with confidence below the setting are not cropped; those at or above it are.

### Preconditions
- Fake camera video V-LOWCONF. "cup" selected.

### Steps
1. Leave the threshold at "0.50", start auto-crop and wait about 15 seconds. Check the gallery.
2. Lower the threshold to "0.25", stop and press "Start auto-crop" again, and wait about 15 seconds.
3. Look at the confidence shown on the added images.

### Expected results
- After step 1, the gallery has 0 images (the "No crops yet…" message is shown).
- After step 2, images are added.
- In step 3, the confidence shown on the added images is at least 25% and below 50%.

---

## ST-CROP-015 Threshold changes take effect right after the operation

- **ID**: ST-CROP-015
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-04

### Summary
Moving the slider during auto-crop takes effect at once, without stopping.

### Preconditions
- Fake camera video V-LOWCONF. "cup" selected and auto-crop started with threshold 0.50. The gallery has 0 images.

### Steps
1. While collecting, lower the slider to "0.25".
2. Wait from a few seconds to one cycle.

### Expected results
- The value shown in step 1 changes to "0.25" immediately.
- After step 2, at least 1 image is added even though auto-crop was not stopped.

---

## ST-CROP-016 Objects that could not be cropped are not captured again while they stay in view, and can be captured with stop → start

- **ID**: ST-CROP-016
- **Aspect**: Boundary / large data
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-03, F-11

### Summary
Checks that objects not cropped because of the limit are not captured again while they stay in view (accepted behavior), and how to capture them.

### Preconditions
- Fake camera video V-FIVE-CUPS-CYCLE. "cup" selected. Start with 198 images in the gallery (built up in the same way as ST-GAL-017; stop when the count reaches 198, then begin).

### Steps
1. With 198 images, start auto-crop and wait for the five cups to appear together. Check that 2 images are added, the limit (200) is reached and the "Limit reached" notice appears.
2. Delete 3 images (197 left).
3. Before pressing "Start auto-crop", check that the cups are in view and wait a few seconds.
4. Press "Start auto-crop" and wait a few seconds.

### Expected results
- In step 1, only 2 of the 5 are added and the other 3 are not cropped.
- During step 3, no images are added because auto-crop is stopped.
- After step 4, images are added only for the free slots (3), and the limit notice appears again at 200.

---

## ST-CROP-017 Crops are made from the camera's full resolution and are in JPEG format

- **ID**: ST-CROP-017
- **Aspect**: Acceptance criteria
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 4-3 (2), F-07

### Summary
Crops are taken from the full resolution, not from the reduced image used for inference, and become JPEG image files.

### Preconditions
- Fake camera video V-CUP-STAY (1280×720). The cup takes up more than half of the frame width. "cup" is selected.

### Steps
1. Start auto-crop and wait until the gallery has 1 image.
2. Press that image's download button and open the saved file.
3. Check the image size (width×height) and type.

### Expected results
- The saved file opens as a JPEG image.
- The image is wider than 640 pixels (more than the maximum width possible if it had been cropped from the 640×480 image reduced for inference).

---

## ST-CROP-018 Crops match the position of the boxes

- **ID**: ST-CROP-018
- **Aspect**: Display accuracy
- **Runner**: manual
- **Reason**: a person has to judge by eye whether the crop shows the same object and area as the box on screen
- **Requirement ID**: 4-3 (2)

### Summary
Checks by eye that the area inside the box is what was cropped, with no shift in position and no other object in its place.

### Preconditions
- Open Live Camera on real devices (a PC webcam, and a phone in portrait). Prepare objects at hand such as a cup and a bottle.

### Steps
1. Select "cup" and "bottle" and start auto-crop.
2. Show the cup while moving it to the left edge, center, right edge, top and bottom of the camera view. Do the same with the bottle.
3. Enlarge and check the images in the gallery.
4. Hold the phone in portrait and repeat steps 1 to 3.

### Expected results
- At every position, the whole object roughly fills the image, with no part cut off and no other place shown.
- The same is true on a phone in portrait.
