# Unit test specification: tracker (`web/src/lib/tracker.ts`)

- Target: `Tracker` (`update` / `prune` / `reset` / `size`), activity diagram ACT-01
- Input: `docs/specs/detailed-design.md` 1-2 ACT-01, 2-4 "lib/tracker.ts", 5-1 (`TRACK_IOU_THRESHOLD` = 0.3, `TRACK_MAX_MISSED` = 15)
- Runner: vitest (jsdom)

## 1. Test policy

- `Tracker` depends only on `iou` (detection.ts). The real `iou` is used, with no mocks (`iou` is a pure function verified in another specification).
- Every branch of ACT-01 (creating candidate pairs / greedy assignment in descending IoU / skipping assigned ones / incrementing missed / deleting at the missed limit / creating new tracks) is run at least once.
- "IoU exactly at the threshold" is verified with values that binary can represent exactly (0.5, 0.25), set through `new Tracker({ iouThreshold })`, to avoid floating-point error. For the default 0.3, values on either side (0.29 / 0.31) check both sides of the boundary (UT-TRK-005 / 006).
- "missed 14/15" is created by the number of repeated `update([])` calls. The track survives 14 and is deleted at 15.
- The return value is the newly appeared dets. Only the return value and `size` can be observed, so internal state (bbox updates, missedFrames) is verified indirectly through the behavior of later `update` calls.
- Test names include the ID (for example `UT-TRK-001`). Each case creates a `new Tracker()` so there is no order dependence.

## 2. Test data policy

- All data is literals in the tests. Factory: `det(label, bbox, confidence = 0.9)`.
- Reference box: `A = [0, 0, 1, 1]`. A partial box `[0, 0, w, 1]` has an IoU of `w` with A (intersection w, union 1).
- No personal information or external files are used. Idempotent.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-TRK-001 | update | Normal value | All detections in the first frame are returned as new |
| UT-TRK-002 | update | Normal value | The same object in the next frame is not new |
| UT-TRK-003 | update | Conditional branch | A different label in the same place is a different object |
| UT-TRK-004 | update | Boundary value | IoU exactly at the threshold (set to 0.5) is the same object |
| UT-TRK-005 | update | Boundary value | Slightly below the default threshold 0.3 (0.29) is new |
| UT-TRK-006 | update | Boundary value | Slightly above the default threshold 0.3 (0.31) is the same object |
| UT-TRK-007 | update | Boundary value | IoU slightly below the threshold (0.49 when set to 0.5) is new |
| UT-TRK-008 | update | Boundary value | The track remains after 14 consecutive misses |
| UT-TRK-009 | update | Boundary value | The track disappears after 15 consecutive misses, and reappearance is new |
| UT-TRK-010 | update | State transition | Re-detection returns missed to 0 |
| UT-TRK-011 | update | Conditional branch | Only one det is assigned to one track |
| UT-TRK-012 | update | Conditional branch | The det with the higher IoU is assigned first |
| UT-TRK-013 | update | Combination | Matching several tracks with several dets |
| UT-TRK-014 | update | Iteration | update with an empty array returns nothing and only advances missed |
| UT-TRK-015 | update | State transition | A moving object is followed by its latest bbox |
| UT-TRK-016 | update | Output correctness | New dets are returned in input order |
| UT-TRK-017 | update | Output correctness | Does not modify the input array or dets |
| UT-TRK-018 | constructor | Normal value | Defaults are iou 0.3 / maxMissed 15 |
| UT-TRK-019 | constructor | Boundary value | When a track is deleted if maxMissed is set (3) |
| UT-TRK-020 | prune | Normal value | Only tracks of non-target classes disappear |
| UT-TRK-021 | prune | Boundary value | An empty set removes all tracks |
| UT-TRK-022 | prune | Boundary value | A set containing everything removes nothing |
| UT-TRK-023 | prune | State transition | A class removed by prune is new when it reappears |
| UT-TRK-024 | reset | State transition | reset removes all tracks, and the same object becomes new |
| UT-TRK-025 | reset | Boundary value | reset / prune with no tracks do nothing |
| UT-TRK-026 | size | Output correctness | size reflects the number of tracks |

## UT-TRK-001 All detections in the first frame are returned as new

- **ID**: UT-TRK-001
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`new Tracker()` (empty).

### Input
`update([person@A, dog@[0,0,0.2,0.2]])`

### Expected results
- The return value is the same 2 items as the input (same det references).
- `size === 2`.

## UT-TRK-002 The same object in the next frame is not new

- **ID**: UT-TRK-002
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@A])` already done.

### Input
`update([person@A])` (same place)

### Expected results
Return value `[]`, `size === 1`.

## UT-TRK-003 A different label is a different object

- **ID**: UT-TRK-003
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@A])` already done.

### Input
`update([dog@A])` (same bbox, only the label differs)

### Expected results
The return value is the 1 `dog`. `size === 2` (the person track remains with missed=1).

## UT-TRK-004 IoU exactly at the threshold is the same object (boundary)

- **ID**: UT-TRK-004
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`new Tracker({ iouThreshold: 0.5 })`. `update([person@[0,0,1,1]])` already done.

### Input
`update([person@[0,0,0.5,1]])` (IoU with A = 0.5/1 = exactly 0.5)

### Expected results
Return value `[]` (assigned because of `>=`). `size === 1`.

## UT-TRK-005 Slightly below the default threshold 0.3 is new (boundary)

- **ID**: UT-TRK-005
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`new Tracker()` (defaults). `update([person@[0,0,1,1]])` already done.

### Input
`update([person@[0,0,0.29,1]])` (IoU = 0.29)

### Expected results
The return value is the 1 input item (new). `size === 2`.

## UT-TRK-006 Slightly above the default threshold 0.3 is the same object (boundary)

- **ID**: UT-TRK-006
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
UT-TRK-005 setup is reused.

### Input
`update([person@[0,0,0.31,1]])` (IoU = 0.31)

### Expected results
Return value `[]`. `size === 1`.

## UT-TRK-007 IoU slightly below the threshold is new (boundary)

- **ID**: UT-TRK-007
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`new Tracker({ iouThreshold: 0.5 })`. `update([person@[0,0,1,1]])` already done.

### Input
`update([person@[0,0,0.49,1]])` (IoU = 0.49)

### Expected results
The return value is 1 item (new). `size === 2`.

## UT-TRK-008 The track remains after 14 consecutive misses (boundary)

- **ID**: UT-TRK-008
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`new Tracker()`. `update([person@A])` already done.

### Input
`update([])` 14 times, then `update([person@A])`

### Expected results
- `size === 1` after the 14th `update([])`.
- The last `update` returns `[]` (treated as the same object, not new).

## UT-TRK-009 The track disappears after 15 consecutive misses (boundary)

- **ID**: UT-TRK-009
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
UT-TRK-008 setup is reused.

### Input
`update([])` 15 times, then `update([person@A])`

### Expected results
- `size === 1` up to the 14th, and `size === 0` after the 15th `update([])` (deleted by `missedFrames >= TRACK_MAX_MISSED`).
- The last `update` returns the 1 input item (reappeared as new). `size === 1`.

## UT-TRK-010 Re-detection returns missed to 0

- **ID**: UT-TRK-010
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@A])` already done.

### Input
`update([])` 10 times → `update([person@A])` (re-detected) → `update([])` 14 times

### Expected results
`size === 1` (re-detection returns missed to 0, so the following 14 calls do not remove the track; otherwise it would have been removed within the 24 in total).

## UT-TRK-011 Only one det is assigned to one track

- **ID**: UT-TRK-011
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@[0,0,1,1]])` already done.

### Input
`update([person@[0,0,0.9,1], person@[0,0,0.8,1]])` (both IoU >= 0.3)

### Expected results
The return value is 1 item, the det with the lower IoU, `[0,0,0.8,1]`. `size === 2`.

## UT-TRK-012 The det with the higher IoU takes priority

- **ID**: UT-TRK-012
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@[0,0,1,1]])` already done.

### Input
Two runs with different input order:
(a) `update([person@[0,0,0.5,1], person@[0,0,0.9,1]])`
(b) `update([person@[0,0,0.9,1], person@[0,0,0.5,1]])`

### Expected results
In both, only the det with the lower IoU, `[0,0,0.5,1]`, is returned (the higher IoU is assigned regardless of input order).

## UT-TRK-013 Matching several tracks with several dets

- **ID**: UT-TRK-013
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@[0,0,0.4,1], person@[0.6,0,1,1]])` already done (`size === 2`).

### Input
`update([person@[0.62,0,1,1], person@[0.01,0,0.41,1], dog@[0.4,0,0.6,1]])`

### Expected results
Only the 1 `dog` is returned (the two people are matched by position even though the input order is reversed). `size === 3`.

## UT-TRK-014 update with an empty array

- **ID**: UT-TRK-014
- **Aspect**: Iteration
- **Runner**: vitest
- **Reason**: -

### Input
(a) `update([])` on an empty Tracker, (b) `update([])` with tracks present

### Expected results
(a) Return value `[]`, `size === 0`. (b) Return value `[]`, `size` unchanged (only missed increases).

## UT-TRK-015 A moving object is followed by its latest bbox

- **ID**: UT-TRK-015
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@[0,0,0.4,1]])` already done.

### Input
Move by 0.1 per frame, `[0.1,0,0.5,1]` → `[0.2,0,0.6,1]` → `[0.3,0,0.7,1]` → `[0.4,0,0.8,1]` → `[0.5,0,0.9,1]`, calling `update` each time (the IoU between adjacent frames is 0.6, and the end point has 0 overlap with the first position)

### Expected results
Every `update` returns `[]` and `size === 1` (compared with the latest bbox, not the first).

## UT-TRK-016 New dets are returned in input order

- **ID**: UT-TRK-016
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
`update([cat@[0,0,0.1,0.1], dog@[0.5,0.5,0.6,0.6], bird@[0.8,0.8,0.9,0.9]])`

### Expected results
The labels of the return value are in the order `['cat', 'dog', 'bird']`.

## UT-TRK-017 Does not modify the input

- **ID**: UT-TRK-017
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
Pass a det array frozen with `Object.freeze` (each det also frozen) to `update`.

### Expected results
No exception occurs. The length and contents of the input array are the same before and after the call.

## UT-TRK-018 Defaults

- **ID**: UT-TRK-018
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`new Tracker()`, and `new Tracker({})` with `opts` as `{}`

### Expected results
Both behave as in UT-TRK-005/006 (0.3) and UT-TRK-008/009 (15) (`TRACK_IOU_THRESHOLD`/`TRACK_MAX_MISSED` are used as defaults).

## UT-TRK-019 When maxMissed is set

- **ID**: UT-TRK-019
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`new Tracker({ maxMissed: 3 })`. `update([person@A])` already done.

### Input
`update([])` twice → check `size` → once more → check `size`

### Expected results
`size === 1` after 2 calls, `size === 0` after 3.

## UT-TRK-020 Only tracks of non-target classes disappear

- **ID**: UT-TRK-020
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@[0,0,0.2,0.2], dog@[0.5,0.5,0.7,0.7]])` already done (`size === 2`).

### Input
`prune(new Set(['person']))`

### Expected results
`size === 1`. A following `update([person@[0,0,0.2,0.2]])` returns `[]` (person remains).

## UT-TRK-021 prune with an empty set

- **ID**: UT-TRK-021
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`prune(new Set())` with 2 tracks present

### Expected results
`size === 0`.

## UT-TRK-022 prune with a set containing everything

- **ID**: UT-TRK-022
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`prune(new Set(['person', 'dog', 'cat']))` with person / dog tracks present

### Expected results
`size` does not change (2).

## UT-TRK-023 A pruned class is new when it reappears

- **ID**: UT-TRK-023
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([dog@A])` already done → `prune(new Set(['person']))` (the dog track disappears).

### Input
`update([dog@A])`

### Expected results
The return value is the 1 input item (new).

## UT-TRK-024 reset

- **ID**: UT-TRK-024
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Preconditions
`update([person@A])` already done.

### Input
`reset()` → `update([person@A])`

### Expected results
`size === 0` right after `reset()`. The following `update` returns the 1 input item (new).

## UT-TRK-025 reset / prune with no tracks

- **ID**: UT-TRK-025
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`reset()` and `prune(new Set(['person']))` on an empty Tracker

### Expected results
No exception occurs and `size === 0`.

## UT-TRK-026 size reflects the number of tracks

- **ID**: UT-TRK-026
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
Initial → add 3 with `update` → 1 is missed 15 times and deleted → `reset`

### Expected results
`size` goes 0 → 3 → 2 → 0.
