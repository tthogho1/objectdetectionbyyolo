# Integration test specification: model switching

- Target: `App` × `ModelSelector` × `useDetectorWorker` × `CameraMode` / `ImageDetector`
- Input: `docs/specs/basic-design.md` 2-3 and 3-1, `docs/specs/detailed-design.md` SEQ-01, `docs/specs/requirements-definition.md` F-12 and 4-3 (5)
- Runner: vitest (`web/tests/integration/modelSwitch.test.tsx`)

## 1. Test policy

- The Worker is replaced with a fake, and the sent messages and the screen are checked. Inference itself is checked in `docs/tests/unit/yolo.md`.
- jsdom cannot measure pixel alignment between the image and the detection boxes, so the tests only check that the boxes are inside the same element as the image.

## 2. Test data policy

- Detection results are created with the factories in `tests/integration/helpers.tsx`.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| IT-MODEL-001 | App, ModelSelector | Initial state | The default is YOLO11n and both models can be selected |
| IT-MODEL-002 | useDetectorWorker, useFrameLoop | State transition | Camera: the Worker is recreated and no detection is sent before it is ready |
| IT-MODEL-003 | CameraMode, Tracker | Feature interaction | Camera: only tracking is reset |
| IT-MODEL-004 | App, ModelSelector | Display | Shows the inference time and clears it on a switch |
| IT-MODEL-005 | ImageDetector | Asynchronous | Image: re-detects the same image exactly once after a switch |
| IT-MODEL-006 | useDetectorWorker | Behavior on failure | After a load failure, selecting another model recovers |
| IT-MODEL-007 | ImageDetector | Asynchronous | Image: if the image becomes ready while the model is loading, detects exactly once after ready |
| IT-MODEL-008 | ImageDetector, App | Behavior on failure | Image: selecting an image that cannot be opened clears the previous result, and switching does not re-detect |
| IT-MODEL-009 | ImageDetector, useDetectorWorker | Behavior on failure | Image: repeated detection failures are not treated as a model load failure |
| IT-MODEL-010 | ImageDetector | Asynchronous | Image: when another image is selected during detection, ignores the previous image's results and errors |

## 4. Test case details

### IT-MODEL-001: The default is YOLO11n and both models can be selected

- Target: App, ModelSelector
- Aspect: Initial state
- Precondition: none
- Steps: render App
- Expected results:
  - YOLO11n is selected, and the options are YOLOv8n and YOLO11n
  - The path and type of YOLO11n are sent to the Worker

### IT-MODEL-002: Camera: the Worker is recreated and no detection is sent before it is ready

- Target: useDetectorWorker, useFrameLoop
- Aspect: State transition
- Precondition: detecting in camera mode
- Steps: switch the model and advance frames before and after `ready`
- Expected results:
  - The previous Worker is terminated
  - Only `init` is sent to the new Worker, and `detect` is sent after `ready`

### IT-MODEL-003: Camera: only tracking is reset

- Target: CameraMode, Tracker
- Aspect: Feature interaction
- Precondition: auto-crop ON, 1 gallery item
- Steps: switch the model and detect the same object
- Expected results:
  - The gallery still has 1 item right after the switch
  - Auto-crop continues and the count becomes 2

### IT-MODEL-004: Shows the inference time and clears it on a switch

- Target: App, ModelSelector
- Aspect: Display
- Precondition: camera mode
- Steps: return a response with an inference time of 123.4 ms, then switch the model
- Expected results:
  - "Inference: 123 ms" is shown
  - After the switch it becomes "Inference: –"

### IT-MODEL-005: Image: re-detects the same image exactly once after a switch

- Target: ImageDetector
- Aspect: Asynchronous
- Precondition: an image has been detected
- Steps: switch the model and return `ready`
- Expected results:
  - The detection boxes are drawn inside the same element as the image
  - The previous result disappears right after the switch
  - After `ready`, `detect` is sent exactly once and the result is updated

### IT-MODEL-006: After a load failure, selecting another model recovers

- Target: useDetectorWorker
- Aspect: Behavior on failure
- Precondition: image mode
- Steps: return an initialization error, select another model and return `ready`
- Expected results:
  - An error (MSG-E01) is shown
  - Switching clears the error, and a file can be selected

### IT-MODEL-007: Image: if the image becomes ready while the model is loading, detects exactly once after ready

- Target: ImageDetector
- Aspect: Asynchronous
- Precondition: image mode
- Steps: select a file, switch the model, finish loading the image and return `ready`, in that order
- Expected results:
  - `detect` is not sent before `ready`
  - It is sent exactly once after `ready`

### IT-MODEL-008: Image: selecting an image that cannot be opened clears the previous result, and switching does not re-detect

- Target: ImageDetector, App
- Aspect: Behavior on failure
- Precondition: an image has been detected
- Steps: select an image that cannot be opened, then switch the model
- Expected results:
  - MSG-E07 is shown and the previous result disappears
  - `detect` is not sent after the switch either

### IT-MODEL-009: Image: repeated detection failures are not treated as a model load failure

- Target: ImageDetector, useDetectorWorker
- Aspect: Behavior on failure
- Precondition: image mode
- Steps: return a detection error `DETECT_ERROR_LIMIT` + 1 times, selecting an image again each time
- Expected results:
  - Only MSG-E07 is shown; MSG-E01 does not appear
  - A file can be selected

### IT-MODEL-010: Image: when another image is selected during detection, ignores the previous image's results and errors

- Target: ImageDetector
- Aspect: Asynchronous
- Precondition: detecting image A
- Steps: select image B, then return A's result, A's error and B's result, in that order
- Expected results:
  - A's result and error are not shown, and "Detecting…" stays
  - Only B's result is shown
