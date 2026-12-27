# Unit test specification: detection (`web/src/lib/detection.ts`)

- Target: `clampBbox` / `iou` / `filterTargets` / `toPixelRect` / `inferenceSize`
- Input: `docs/specs/detailed-design.md` 2-4 "lib/detection.ts", 5-1 (`INFERENCE_LONG_SIDE` = 640)
- Runner: vitest (jsdom)

## 1. Test policy

- Pure functions with no side effects. No mocks or stubs needed. Verified only by comparing inputs and return values (table-driven with `it.each`).
- Coordinates are `Bbox = [x1, y1, x2, y2]` normalized to 0-1. To avoid floating-point error, expected values are preferably ones that binary can represent exactly (0.25, 0.5, 0.75 etc.). Comparisons that may have error use `toBeCloseTo`.
- Test names include the ID (for example `UT-DET-001`).
- Out of scope: pixel-level checks of `crop.ts` (done in Playwright because `ImageBitmap` / `OffscreenCanvas` do not work in jsdom).

## 2. Test data policy

- All data is literals created in the tests. No images, personal information or external files are used.
- `Detection` is created with the factory function `det(label, confidence, bbox?)`, which returns `{ bbox, label, confidence }`.
- Each case is independent (no shared mutable state). Idempotent.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-DET-001 | clampBbox | Normal value | Values in range are unchanged |
| UT-DET-002 | clampBbox | Boundary value | Exactly 0 and 1 are unchanged |
| UT-DET-003 | clampBbox | Abnormal value | Out-of-range values are clamped to 0 to 1 |
| UT-DET-004 | clampBbox | Conditional branch | Swaps x1>x2 / y1>y2 |
| UT-DET-005 | clampBbox | Abnormal value | NaN / Infinity are treated as 0 |
| UT-DET-006 | clampBbox | Output correctness | Does not modify the input array |
| UT-DET-007 | iou | Normal value | Identical boxes give 1 |
| UT-DET-008 | iou | Normal value | No overlap gives 0 |
| UT-DET-009 | iou | Boundary value | Touching only at an edge gives 0 |
| UT-DET-010 | iou | Normal value | Partial overlap (1/3) |
| UT-DET-011 | iou | Normal value | Containment (0.25) |
| UT-DET-012 | iou | Boundary value | A union of 0 (identical boxes with area 0) gives 0 |
| UT-DET-013 | iou | Output correctness | Swapping the arguments gives the same result |
| UT-DET-014 | filterTargets | Boundary value | Confidence exactly at the threshold is kept |
| UT-DET-015 | filterTargets | Boundary value | Slightly below the threshold is excluded |
| UT-DET-016 | filterTargets | Conditional branch | Non-target labels are excluded |
| UT-DET-017 | filterTargets | Output correctness | Keeps the order |
| UT-DET-018 | filterTargets | Iteration | Empty input or empty targets give an empty array |
| UT-DET-019 | filterTargets | Output correctness | Does not modify the input array |
| UT-DET-020 | toPixelRect | Normal value | Coordinates that fall on whole pixels |
| UT-DET-021 | toPixelRect | Boundary value | Fractional coordinates are expanded outward with floor / ceil |
| UT-DET-022 | toPixelRect | Boundary value | A box with width or height 0 becomes at least 1px |
| UT-DET-023 | toPixelRect | Boundary value | Does not go outside the image at the bottom right (1,1) |
| UT-DET-024 | toPixelRect | Abnormal value | Out-of-range coordinates fit within the whole image |
| UT-DET-025 | toPixelRect | Conditional branch | Normalizes reversed coordinates |
| UT-DET-026 | toPixelRect | Combination | Image sizes with different width and height |
| UT-DET-027 | toPixelRect | Boundary value | 1x1 image |
| UT-DET-028 | inferenceSize | Normal value | Landscape (1280x720 → 640x360) |
| UT-DET-029 | inferenceSize | Normal value | Portrait (720x1280 → 360x640) |
| UT-DET-030 | inferenceSize | Boundary value | Long side already 640 |
| UT-DET-031 | inferenceSize | Boundary value | Rounding of the short side |
| UT-DET-032 | inferenceSize | Boundary value | At least 1 even when the short side is tiny |
| UT-DET-033 | inferenceSize | Abnormal value | 640x480 when w or h is 0 / NaN / negative |
| UT-DET-034 | inferenceSize | Boundary value | Small video is enlarged to 640 |

## UT-DET-001 Values in range are returned unchanged

- **ID**: UT-DET-001
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`[0.1, 0.2, 0.5, 0.9]`

### Expected results
`[0.1, 0.2, 0.5, 0.9]` (`toEqual`).

## UT-DET-002 Exactly 0 and 1 are returned unchanged

- **ID**: UT-DET-002
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`[0, 0, 1, 1]`

### Expected results
`[0, 0, 1, 1]`

## UT-DET-003 Out-of-range values are clamped to 0 to 1

- **ID**: UT-DET-003
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| Input | Expected |
| --- | --- |
| `[-0.1, 0.2, 1.2, 0.9]` | `[0, 0.2, 1, 0.9]` |
| `[-5, -5, 5, 5]` | `[0, 0, 1, 1]` |
| `[1.5, 1.5, 2, 2]` | `[1, 1, 1, 1]` |
| `[-2, -1, -0.5, -0.1]` | `[0, 0, 0, 0]` |

### Expected results
Matches the expected values in the table above.

## UT-DET-004 Swaps x1>x2 / y1>y2

- **ID**: UT-DET-004
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| Input | Expected |
| --- | --- |
| `[0.8, 0.1, 0.2, 0.9]` (only x reversed) | `[0.2, 0.1, 0.8, 0.9]` |
| `[0.1, 0.9, 0.5, 0.2]` (only y reversed) | `[0.1, 0.2, 0.5, 0.9]` |
| `[0.8, 0.9, 0.2, 0.1]` (both reversed) | `[0.2, 0.1, 0.8, 0.9]` |
| `[1.5, 0.9, -0.5, 0.1]` (reversed and out of range) | `[0, 0.1, 1, 0.9]` |

### Expected results
Matches the expected values in the table above.

## UT-DET-005 NaN / Infinity are treated as 0

- **ID**: UT-DET-005
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| Input | Expected |
| --- | --- |
| `[NaN, 0.2, 0.5, 0.9]` | `[0, 0.2, 0.5, 0.9]` |
| `[0.1, 0.2, Infinity, 0.9]` | `[0, 0.2, 0.1, 0.9]` (Infinity becomes 0, then x1=0.1 and x2=0 are swapped to give x1=0, x2=0.1) |

### Expected results
As in the table above. No exception is thrown, and all elements are finite numbers in [0,1] with x1<=x2, y1<=y2.

> Note: the design document does not specify how non-finite values are handled (a safeguard from the implementation). If the implementation changes, the minimum pass criterion is "no exception, all elements are finite numbers in [0,1], x1<=x2, y1<=y2".

## UT-DET-006 Does not modify the input array

- **ID**: UT-DET-006
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
`const b: Bbox = [0.8, 0.9, 0.2, 0.1]`

### Expected results
After the call, `b` is still `[0.8, 0.9, 0.2, 0.1]`. The return value is a different array (`not.toBe(b)`).

## UT-DET-007 The IoU of identical boxes is 1

- **ID**: UT-DET-007
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`a = b = [0.1, 0.2, 0.6, 0.8]`

### Expected results
`iou(a, b)` is `toBeCloseTo(1)`.

## UT-DET-008 The IoU is 0 when there is no overlap

- **ID**: UT-DET-008
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`a = [0, 0, 0.25, 0.25]`, `b = [0.5, 0.5, 1, 1]`

### Expected results
`0`

## UT-DET-009 The IoU of boxes touching only at an edge is 0

- **ID**: UT-DET-009
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`a = [0, 0, 0.5, 1]`, `b = [0.5, 0, 1, 1]` (touching at x=0.5)

### Expected results
`0` (intersection width 0).

## UT-DET-010 Partial overlap

- **ID**: UT-DET-010
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`a = [0, 0, 1, 1]`, `b = [0.5, 0, 1.5, 1]` (unclamped values are passed as they are)

### Expected results
Intersection 0.5, union 1.5, so `toBeCloseTo(1/3)`.

## UT-DET-011 IoU with containment

- **ID**: UT-DET-011
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`a = [0, 0, 1, 1]`, `b = [0, 0, 0.5, 0.5]`

### Expected results
`0.25`

## UT-DET-012 A union of 0 gives 0

- **ID**: UT-DET-012
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`a = b = [0.5, 0.5, 0.5, 0.5]` (area 0)

### Expected results
`0` (division by zero does not give NaN; `Number.isNaN` is false).

## UT-DET-013 Does not depend on argument order

- **ID**: UT-DET-013
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
UT-DET-010 / UT-DET-011 with a and b swapped.

### Expected results
`iou(a, b) === iou(b, a)`.

## UT-DET-014 Confidence exactly at the threshold is kept

- **ID**: UT-DET-014
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`dets = [person@0.5]`, `targets = {person}`, `threshold = 0.5`

### Expected results
1 item remains (`>=`).

## UT-DET-015 Slightly below the threshold is excluded

- **ID**: UT-DET-015
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`dets = [person@0.49, person@0.5, person@0.51]`, `targets = {person}`, `threshold = 0.5`

### Expected results
Only the 2 items `0.5` and `0.51` remain. `0.49` is excluded.

## UT-DET-016 Non-target labels are excluded

- **ID**: UT-DET-016
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`dets = [person@0.9, dog@0.9, cell phone@0.9]`, `targets = {person, cell phone}`, `threshold = 0.5`

### Expected results
Only `person` and `cell phone`. Labels are compared by exact match (`cell phone`, which contains a space, also matches).

## UT-DET-017 Keeps the input order

- **ID**: UT-DET-017
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
`dets = [dog@0.6, person@0.9, dog@0.7, person@0.3]`, `targets = {dog, person}`, `threshold = 0.5`

### Expected results
`[dog@0.6, person@0.9, dog@0.7]` (input order; not sorted by confidence).

## UT-DET-018 Empty input / empty targets

- **ID**: UT-DET-018
- **Aspect**: Iteration
- **Runner**: vitest
- **Reason**: -

### Input
(a) `dets = []`, (b) `targets = {}` with several dets

### Expected results
Both `[]`.

## UT-DET-019 Does not modify the input array

- **ID**: UT-DET-019
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
Several `dets` (under conditions that exclude some).

### Expected results
The length and contents of `dets` are unchanged after the call. The return value is a new array.

## UT-DET-020 Coordinates that fall on whole pixels

- **ID**: UT-DET-020
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`b = [0.25, 0.25, 0.5, 0.5]`, `w = h = 640`

### Expected results
`{ sx: 160, sy: 160, sw: 160, sh: 160 }`

## UT-DET-021 Fractional coordinates are expanded outward

- **ID**: UT-DET-021
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
(a) `b = [0.25, 0.25, 0.5, 0.5]`, `w = h = 10` (x1*w=2.5, x2*w=5)
(b) `b = [0.25, 0.25, 0.55, 0.55]`, `w = h = 10` (x2*w=5.5)

### Expected results
(a) `{ sx: 2, sy: 2, sw: 3, sh: 3 }` (`sx = floor(2.5) = 2`, `sw = ceil(5) − 2 = 3`).
(b) `sw = sh = ceil(5.5) − 2 = 4`.

## UT-DET-022 A box with width or height 0 becomes at least 1px

- **ID**: UT-DET-022
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`b = [0.5, 0.5, 0.5, 0.5]`, `w = h = 10`

### Expected results
`{ sx: 5, sy: 5, sw: 1, sh: 1 }`

## UT-DET-023 Does not go outside the image even at the bottom right

- **ID**: UT-DET-023
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`b = [1, 1, 1, 1]`, `w = h = 10` (sx=10 and sw=1 would give 11)

### Expected results
`{ sx: 9, sy: 9, sw: 1, sh: 1 }` (sx is reduced to satisfy `sx + sw <= w`).

## UT-DET-024 Out-of-range coordinates fit within the whole image

- **ID**: UT-DET-024
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input
`b = [-0.5, -0.5, 1.5, 1.5]`, `w = 20, h = 10`

### Expected results
`{ sx: 0, sy: 0, sw: 20, sh: 10 }`

## UT-DET-025 Normalizes reversed coordinates

- **ID**: UT-DET-025
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`b = [0.75, 0.75, 0.25, 0.25]`, `w = h = 100`

### Expected results
`{ sx: 25, sy: 25, sw: 50, sh: 50 }`

## UT-DET-026 Image sizes with different width and height

- **ID**: UT-DET-026
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input
`b = [0.25, 0.5, 0.75, 1]`, `w = 1280, h = 720`

### Expected results
`{ sx: 320, sy: 360, sw: 640, sh: 360 }` (x is multiplied by w and y by h, with no mix-up).

## UT-DET-027 1x1 image

- **ID**: UT-DET-027
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`b = [0, 0, 1, 1]`, `w = h = 1`

### Expected results
`{ sx: 0, sy: 0, sw: 1, sh: 1 }`

## UT-DET-028 Inference size for landscape

- **ID**: UT-DET-028
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| w x h | Expected |
| --- | --- |
| 1280 x 720 | `{640, 360}` |
| 1920 x 1080 | `{640, 360}` |
| 800 x 600 | `{640, 480}` |

### Expected results
As in the table above.

## UT-DET-029 Inference size for portrait

- **ID**: UT-DET-029
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`w = 720, h = 1280`

### Expected results
`{ width: 360, height: 640 }`

## UT-DET-030 Long side is already 640

- **ID**: UT-DET-030
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`640 x 480`, `480 x 640`

### Expected results
`{640, 480}`, `{480, 640}` (unchanged).

## UT-DET-031 Rounding of the short side

- **ID**: UT-DET-031
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`w = 1000, h = 999` (scale = 0.64, short side 639.36)

### Expected results
`{ width: 640, height: 639 }` (rounded to nearest, not always down or up).

## UT-DET-032 At least 1 even when the short side is tiny

- **ID**: UT-DET-032
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`w = 10000, h = 1` (short side 0.064 → round could give 0)

### Expected results
`{ width: 640, height: 1 }`. Both `width` and `height` are at least 1.

## UT-DET-033 Invalid dimensions give 640x480

- **ID**: UT-DET-033
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`(0, 0)`, `(0, 720)`, `(1280, 0)`, `(NaN, 720)`, `(1280, NaN)`, `(-1, 720)`

### Expected results
All `{ width: 640, height: 480 }`.

## UT-DET-034 Small video is enlarged

- **ID**: UT-DET-034
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`w = h = 320`, `w = 160, h = 120`

### Expected results
`{640, 640}`, `{640, 480}` (the long side is always 640).
