# System test specification: sorting the gallery, downloads, leave warning and limit

- Created: 2026-12-05
- Test level: system
- Input: `docs/specs/requirements-definition.md` (F-05 to F-11, 4-3 (3), 4-4) / screen details are in `docs/specs/basic-design.md` chapter 2 and texts in `docs/specs/detailed-design.md` 5-3
- The mapping from requirements to cases, the test environment policy and the test data (videos V-*) are shared from chapters 2 to 4 of `auto-crop-collection.md`.

## 1. Test policy

- Checks, through results the user can see, the flow for collected crops: "sort (delete) → take away (individually / ZIP) → do not lose (leave warning) → do not pile up too much (limit)".
- For downloads, checks the names and contents of the saved files (whether they open as images, what the ZIP contains).
- Screen text is in English. In this document, text on the screen is shown in quotation marks (`" "`). The text of the browser's standard confirmation dialog depends on the browser, so only its appearance is checked.
- Execution results such as pass/fail are not written in this document.

## 2. Common preconditions

- Unless noted otherwise, cases start from the "gallery filled" state: "cup" selected with the fake camera video V-CUP-CYCLE and at least 3 images in the gallery.
- Once the gallery has images, auto-crop may be stopped if needed.

## 3. Test case list

## ST-GAL-001 Gallery cards show the required information, newest first

- **ID**: ST-GAL-001
- **Aspect**: Display accuracy
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-05

### Summary
Each image has its class name, confidence and capture time, images are ordered newest first, and the total is clear.

### Preconditions
- Gallery filled state (at least 3 images).

### Steps
1. Look at the count in the gallery heading.
2. Look at the contents and order of the cards.

### Expected results
- The heading has the form "N / 200", and N matches the actual number of cards.
- Each card shows a thumbnail, the class name (cup), the confidence (for example 87%), the capture time (HH:mm:ss), a download button and a delete button.
- From the top left, cards are ordered from newest to oldest capture time.

---

## ST-GAL-002 A message is shown when the gallery is empty

- **ID**: ST-GAL-002
- **Aspect**: Boundary / large data
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-05

### Summary
With 0 images, the layout is not broken and it is clear what to do next.

### Preconditions
- Fake camera video V-EMPTY. Live Camera has just been opened.

### Steps
1. Look at the gallery area.

### Expected results
- "No crops yet. Start auto-crop and point the camera at a target." is shown.
- The count is "0 / 200", and the bulk download and delete all buttons cannot be pressed.

---

## ST-GAL-003 Images can be deleted one at a time

- **ID**: ST-GAL-003
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-06

### Summary
A single unwanted image can be chosen and deleted.

### Preconditions
- Gallery filled state. Auto-crop is stopped (so that the count does not change).

### Steps
1. Note the count N and the capture time of a card near the middle.
2. Press the delete button of that card.

### Expected results
- Only that card disappears and the count becomes "N-1 / 200".
- The other cards remain unchanged and in the same order.

---

## ST-GAL-004 Delete all (OK in the confirmation)

- **ID**: ST-GAL-004
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-06

### Summary
A confirmation appears before deleting everything, and OK removes all images.

### Preconditions
- Gallery filled state (count N).

### Steps
1. Press the "Delete all" button.
2. Read the confirmation dialog and choose OK.

### Expected results
- The confirmation dialog "Delete all N images?" appears (N is the count).
- After OK, the gallery is empty, and the "No crops yet…" message and "0 / 200" are shown.

---

## ST-GAL-005 Delete all (Cancel in the confirmation)

- **ID**: ST-GAL-005
- **Aspect**: Interrupting / canceling an operation
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-06

### Summary
Canceling the confirmation deletes nothing.

### Preconditions
- Gallery filled state (count N).

### Steps
1. Press the "Delete all" button.
2. Choose Cancel in the confirmation dialog.

### Expected results
- No image is deleted and the count stays at "N / 200".

---

## ST-GAL-006 With 0 images, "Delete all" and "Download all (ZIP)" cannot be used

- **ID**: ST-GAL-006
- **Aspect**: Boundary / large data
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-06, F-08

### Summary
The buttons are disabled so that nothing happens when pressed in the empty state.

### Preconditions
- The gallery has 0 images (after ST-GAL-004, or started with V-EMPTY).

### Steps
1. Check the state of the "Delete all" and "Download all (ZIP)" buttons.
2. Try to press them.

### Expected results
- Both buttons look unavailable (disabled), and pressing them causes no confirmation dialog or download.

---

## ST-GAL-007 A single image can be downloaded, and its file name follows the rule

- **ID**: ST-GAL-007
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-07, 4-3 (3)

### Summary
The chosen image is saved as an image file with the specified name.

### Preconditions
- Gallery filled state. Browser settings that allow image downloads to be checked.

### Steps
1. Note the card's capture time and confidence (for example 87%).
2. Press the download button of that card.
3. Check the name of the saved file and the image when opened.

### Expected results
- One file is saved.
- The file name has the form "cup_YYYYMMDD-HHmmss-SSS_87.jpg" (class name_date-time-milliseconds_confidence %). The date and time are in the device's local time and match the card's capture time (hour:minute:second).
- It opens as an image and shows the cup.
- The image remains in the gallery after the download.

---

## ST-GAL-008 Spaces in class names are replaced with hyphens

- **ID**: ST-GAL-008
- **Aspect**: Languages / character types
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-07, 4-3 (3)

### Summary
A name such as "cell phone" becomes "cell-phone" in the file name.

### Preconditions
- Fake camera video V-PHONE. "cell phone" is selected and auto-crop has collected at least 1 image.

### Steps
1. Press the download button of a "cell phone" image.
2. Check the name of the saved file.

### Expected results
- The file name starts with "cell-phone_" and contains no spaces. The extension is ".jpg".

---

## ST-GAL-009 All images can be downloaded together as a ZIP whose contents match

- **ID**: ST-GAL-009
- **Aspect**: Normal scenario
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-08, 4-3 (3)

### Summary
All gallery images are saved in one ZIP.

### Preconditions
- Gallery filled state (count N).

### Steps
1. Press the "Download all (ZIP)" button.
2. Check the name of the saved ZIP file.
3. Unpack the ZIP and check its contents.

### Expected results
- The file name has the form "crops_YYYYMMDD-HHmmss.zip" (the device's local time).
- It contains N images, and each file name follows the individual download rule (class name_date and time_confidence.jpg).
- All of them open as images.

---

## ST-GAL-010 The gallery is kept after a ZIP download

- **ID**: ST-GAL-010
- **Aspect**: Consistency across features
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-08

### Summary
The gallery remains after saving a ZIP and can still be used.

### Preconditions
- Gallery filled state (count N).

### Steps
1. Press "Download all (ZIP)" and wait for it to be saved.
2. Check the gallery count and the individual download of each card.

### Expected results
- The gallery count stays at "N / 200".
- The button shows "Download all (ZIP)" again and can be pressed again.

---

## ST-GAL-011 During ZIP creation the display changes and it cannot run twice

- **ID**: ST-GAL-011
- **Aspect**: Perceived performance
- **Runner**: manual
- **Reason**: the in-progress display lasts long enough to see only with around 200 images, and a person has to check it together with the browser's save dialog
- **Requirement ID**: F-08, 5-2-2

### Summary
Checks that while a ZIP of many images is being created, it is clear that work is in progress, and repeated presses do not create it twice.

### Preconditions
- The gallery has 200 images (or at least 100), made in the same way as ST-GAL-017. A real PC browser.

### Steps
1. Press "Download all (ZIP)".
2. While it is being created, press the same button again repeatedly.
3. Wait for the save dialog or for saving to finish.

### Expected results
- Right after pressing, the button shows "Creating ZIP…" and cannot be pressed.
- Step 2 creates no additional ZIP, and only one file is saved.
- After completion, the button returns to normal.

---

## ST-GAL-012 When ZIP creation fails, the next step is shown

- **ID**: ST-GAL-012
- **Aspect**: Recovery path on failure
- **Runner**: manual
- **Reason**: the user cannot cause the failure on purpose, and device conditions such as low memory have to be created
- **Requirement ID**: F-08

### Summary
When a ZIP cannot be created, a message keeps the user from getting stuck.

### Preconditions
- A device with little memory (or a test build in which the developer has provided a way to make ZIP creation fail). A gallery with many images.

### Steps
1. Press "Download all (ZIP)".
2. Check the screen when it fails.
3. Following the message, delete a few images or download them one at a time.

### Expected results
- "Failed to create the ZIP. Try deleting some images or downloading them individually." is shown.
- The gallery is kept, and individual downloads and deletion still work. The button can be pressed again.

---

## ST-GAL-013 A warning appears when reloading or closing the tab with images present

- **ID**: ST-GAL-013
- **Aspect**: Interrupting / canceling an operation
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-10

### Summary
The browser's standard confirmation appears before collected images are lost.

### Preconditions
- Gallery filled state.

### Steps
1. Reload the browser page.
2. When the confirmation dialog appears, choose to stay on the page.
3. Try to close the browser tab.

### Expected results
- In both steps 1 and 3, the browser's standard "Leave this site?" confirmation dialog appears.
- After staying in step 2, the gallery images are still there.

---

## ST-GAL-014 No warning appears when there are no images

- **ID**: ST-GAL-014
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-10

### Summary
With an empty gallery, reloading or closing the tab gives no unnecessary warning.

### Preconditions
- Fake camera video V-EMPTY. Live Camera has just been opened (0 images).

### Steps
1. Reload.

### Expected results
- No confirmation dialog appears and the page reloads.

---

## ST-GAL-015 The warning stops appearing after Delete all returns the count to 0

- **ID**: ST-GAL-015
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-10, F-06

### Summary
The leave warning is removed after all images are deleted.

### Preconditions
- Gallery filled state (auto-crop stopped).

### Steps
1. Press "Delete all" and choose OK.
2. Reload.

### Expected results
- In step 2, no confirmation dialog appears and the page reloads.

---

## ST-GAL-016 A confirmation appears when switching to Upload Image with images present

- **ID**: ST-GAL-016
- **Aspect**: Interrupting / canceling an operation
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-10

### Summary
Switching modes also clears the gallery, so the user is asked first.

### Preconditions
- Gallery filled state (count N).

### Steps
1. Press the "Upload Image" button.
2. Choose Cancel in the confirmation dialog.
3. Press the "Upload Image" button again and this time choose OK.
4. Press "Live Camera" again.

### Expected results
- In step 1, "Switching modes will discard N images in the gallery. Continue?" appears.
- After step 2, the Live Camera screen and the gallery remain as they were.
- After step 3, the image upload screen appears.
- After step 4, the gallery is empty.
- With 0 images in the gallery, the mode switches without confirmation (additional check).

---

## ST-GAL-017 When the gallery reaches 200 images, auto-crop stops and a notice appears

- **ID**: ST-GAL-017
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-11

### Summary
On reaching the limit (200 images), collection stops and the user is told what to do next.

### Preconditions
- Fake camera video V-FIVE-CUPS-CYCLE. "cup" selected. Threshold 0.50.
- The cycle repeats until 200 images are reached, so allow a few minutes of waiting in the test.

### Steps
1. Press "Start auto-crop".
2. Watch the gallery grow and wait until it has 200 images.
3. Check the screen right after it reaches 200.
4. Wait about 15 more seconds.

### Expected results
- When the gallery count reaches "200 / 200", the status in the control panel changes to "Limit reached", "Gallery limit (200) reached. Auto-crop stopped. Download or delete images to continue." (MSG-W01) is shown at the top of the screen, and auto-crop stops.
- The notice "Gallery limit (200) reached. Auto-crop stopped. Download or delete images to continue." appears.
- During step 4, the count does not exceed 200.

---

## ST-GAL-018 Deleting an image after the limit clears the notice, and auto-crop does not restart by itself

- **ID**: ST-GAL-018
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-11, F-06

### Summary
After the limit is reached, deleting one image clears the notice, but the user restarts collection.

### Preconditions
- ST-GAL-017 has just finished (200 images, with the limit notice showing).

### Steps
1. Delete 1 image.
2. Wait a few seconds.
3. Press "Start auto-crop".

### Expected results
- After step 1, the count becomes "199 / 200" and the limit notice disappears.
- During step 2, no images are added (it stays stopped).
- After step 3, the status returns to "● Collecting".

---

## ST-GAL-019 The start button cannot be used while the limit is reached

- **ID**: ST-GAL-019
- **Aspect**: State transition consistency
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: F-11, F-02

### Summary
Trying to start collecting at the limit does not start it.

### Preconditions
- ST-GAL-017 has just finished (200 images, with the limit notice showing).

### Steps
1. Check the state of the "Start auto-crop" button.
2. Try to press the button.

### Expected results
- The button looks unavailable (disabled), and the limit notice is on screen as the reason.
- Pressing it does not start collecting, and the count does not grow.

---

## ST-GAL-020 Reloading empties the gallery, and nothing is saved in the browser

- **ID**: ST-GAL-020
- **Aspect**: Business rule
- **Runner**: playwright
- **Reason**: -
- **Requirement ID**: 4-4, F-10

### Summary
Persistent storage is out of scope by design, so the gallery is not restored after a reload.

### Preconditions
- Gallery filled state.

### Steps
1. Reload and choose "Leave" in the leave confirmation.
2. Open "Live Camera" again.

### Expected results
- The gallery is empty ("0 / 200" and "No crops yet…") and the previous images are not restored.
