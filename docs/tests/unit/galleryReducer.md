# Unit test specification: galleryReducer (`web/src/hooks/useGallery.ts`)

- Target: `galleryReducer(state, action)` (`add` / `remove` / `clear`)
- Input: `docs/specs/detailed-design.md` 2-4 "hooks/useGallery.ts", 4-2 invariants (`items.length ≤ GALLERY_LIMIT`, `id` is unique), 5-1 (`GALLERY_LIMIT` = 200)
- Runner: vitest (jsdom)

## 1. Test policy

- Only the pure function `galleryReducer` is covered. The React hook `useGallery` (releasing Object URLs, rejecting `add` after unmount, synchronous `count()`) has side effects and is out of scope here (verified in the integration tests with `CropGallery` / `CameraMode` + gallery).
- The limit is checked only in the reducer (design document 2-4), so the boundary values 199/200 are checked directly on the reducer.
- "The state does not change at the limit" is checked with `toBe(state)` (same reference), because `useGallery.add` detects rejection by reference equality (`next === state`).
- The input state is frozen with `Object.freeze` to check that it is not modified (immutability).
- Test names include the ID (for example `UT-GAL-001`).

## 2. Test data policy

- `GalleryItem` is created with the factory `item(id)` (`blob: new Blob()`, `objectUrl: 'blob:test/' + id`, `label: 'person'`, `confidence: 0.9`, `capturedAt: 0`, `fileName: id + '.jpg'`, `width: 10`, `height: 10`).
- A state with N items is `Array.from({ length: N }, (_, i) => item('i' + i))`.
- The state is recreated for each case. Idempotent.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-GAL-001 | add | Normal value | Adding to an empty state gives 1 item |
| UT-GAL-002 | add | Output correctness | Added at the front (newest first) |
| UT-GAL-003 | add | Boundary value | With 199 items and limit 200, an item can be added, giving 200 |
| UT-GAL-004 | add | Boundary value | With 200 items and limit 200, the state does not change (same reference) |
| UT-GAL-005 | add | Boundary value | It does not change either when the count is over the limit (201) |
| UT-GAL-006 | add | Boundary value | Behavior with small limits (1 and 0) |
| UT-GAL-007 | add | State transition | After reaching the limit, remove makes add possible again |
| UT-GAL-008 | add | Output correctness | Does not modify the input state |
| UT-GAL-009 | add | Output correctness | The default limit GALLERY_LIMIT is 200 |
| UT-GAL-010 | remove | Normal value | Removes 1 item by id |
| UT-GAL-011 | remove | Output correctness | The order of the rest is kept |
| UT-GAL-012 | remove | Boundary value | Removing the first, last and only element |
| UT-GAL-013 | remove | Abnormal value | A nonexistent id does not change the contents |
| UT-GAL-014 | remove | Iteration | remove on an empty state |
| UT-GAL-015 | remove | Idempotency | Removing the same id twice gives the same result |
| UT-GAL-016 | remove | Output correctness | Does not modify the input state |
| UT-GAL-017 | clear | Normal value | All items disappear |
| UT-GAL-018 | clear | Boundary value | An empty state and a state with 200 items |
| UT-GAL-019 | clear | Idempotency | Repeated clear stays empty; the input state is not modified |
| UT-GAL-020 | Overall | State transition | Invariants hold through a sequence of add → remove → clear |

## UT-GAL-001 Add to an empty state

- **ID**: UT-GAL-001
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`galleryReducer([], { type: 'add', item: item('a'), limit: 200 })`

### Expected results
An array of length 1 whose element is `item('a')` (same reference).

## UT-GAL-002 Added at the front

- **ID**: UT-GAL-002
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
Add `c` to the state `[b, a]` (limit 200)

### Expected results
The ids are in the order `['c', 'b', 'a']` (added at the front, not the end).

## UT-GAL-003 Can add with 199 items and limit 200 (boundary)

- **ID**: UT-GAL-003
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`add` to a state with 199 items (limit 200)

### Expected results
The result has length 200. The first item is the one added, followed by the original 199 in order.

## UT-GAL-004 Not added with 200 items and limit 200 (boundary)

- **ID**: UT-GAL-004
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`add` to a state with 200 items (limit 200)

### Expected results
The return value is the same reference as the input state (`toBe(state)`). The length stays 200. The item that was to be added is not included.

## UT-GAL-005 State over the limit (201 items)

- **ID**: UT-GAL-005
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`add` to a state with 201 items (limit 200)

### Expected results
The same reference is returned (`state.length >= limit`). The count stays 201 (the reducer does not shrink it).

## UT-GAL-006 Small limits

- **ID**: UT-GAL-006
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| Items in state | limit | Expected |
| --- | --- | --- |
| 0 | 1 | Added (1 item) |
| 1 | 1 | Same reference, unchanged |
| 0 | 0 | Same reference, unchanged (the empty state is returned as it is) |

### Expected results
As in the table above.

## UT-GAL-007 After reaching the limit, remove makes adding possible again

- **ID**: UT-GAL-007
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Input
200 items → `remove` (any 1 item) → `add` (limit 200)

### Expected results
199 items after remove, 200 after add. The added item is first.

## UT-GAL-008 add does not modify the input state

- **ID**: UT-GAL-008
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
`add` to a state of 3 items frozen with `Object.freeze`

### Expected results
No exception occurs. The return value is a different array (`not.toBe(state)`). The original state still has the same 3 items.

## UT-GAL-009 GALLERY_LIMIT is 200

- **ID**: UT-GAL-009
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
`import { GALLERY_LIMIT } from '../constants'`

### Expected results
`GALLERY_LIMIT === 200` (matches design document 5-1; the 199/200 in UT-GAL-003/004 are written using GALLERY_LIMIT so that the boundary does not shift if the constant changes).

## UT-GAL-010 Removes 1 item by id

- **ID**: UT-GAL-010
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`{ type: 'remove', id: 'b' }` on `[c, b, a]`

### Expected results
Length 2, without `b`.

## UT-GAL-011 The order of the rest is kept

- **ID**: UT-GAL-011
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
remove `c` from `[e, d, c, b, a]`

### Expected results
The ids are in the order `['e', 'd', 'b', 'a']`.

## UT-GAL-012 First, last and only element

- **ID**: UT-GAL-012
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| state | remove id | Expected |
| --- | --- | --- |
| `[c, b, a]` | `c` (first) | `[b, a]` |
| `[c, b, a]` | `a` (last) | `[c, b]` |
| `[a]` | `a` | `[]` |

### Expected results
As in the table above.

## UT-GAL-013 Nonexistent id

- **ID**: UT-GAL-013
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input
`{ type: 'remove', id: 'zzz' }` and `id: ''` on `[b, a]`

### Expected results
No exception. The contents stay `[b, a]` (`toEqual`).

## UT-GAL-014 remove on an empty state

- **ID**: UT-GAL-014
- **Aspect**: Iteration
- **Runner**: vitest
- **Reason**: -

### Input
`galleryReducer([], { type: 'remove', id: 'a' })`

### Expected results
`[]`

## UT-GAL-015 Remove the same id twice

- **ID**: UT-GAL-015
- **Aspect**: Idempotency
- **Runner**: vitest
- **Reason**: -

### Input
Apply `remove b` to `[c, b, a]` twice in a row

### Expected results
The 1st and 2nd results have equal contents, `[c, a]`.

## UT-GAL-016 remove does not modify the input state

- **ID**: UT-GAL-016
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
`remove b` on `[c, b, a]` frozen with `Object.freeze`

### Expected results
No exception. The original state still has 3 items.

## UT-GAL-017 clear

- **ID**: UT-GAL-017
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`{ type: 'clear' }` on a state with 3 items

### Expected results
`[]`. The original state still has 3 items.

## UT-GAL-018 clear on empty and 200 items

- **ID**: UT-GAL-018
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`clear` on an empty state and on a state with 200 items

### Expected results
Both `[]` (length 0).

## UT-GAL-019 Idempotency of clear

- **ID**: UT-GAL-019
- **Aspect**: Idempotency
- **Runner**: vitest
- **Reason**: -

### Input
Apply `clear` twice in a row to a state of 3 items frozen with `Object.freeze`

### Expected results
No exception. The result is always `[]`. The original state is not modified.

## UT-GAL-020 Invariants hold through a sequence of transitions

- **ID**: UT-GAL-020
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Input
Empty → `add` 205 times (unique ids, limit 200) → `remove` 5 items → `add` 3 items → `clear` → `add` 1 item

### Expected results
The counts at each stage are 200 (stops at 200 through the 205th) → 195 → 198 → 0 → 1. The count never exceeds 200 and ids are never duplicated. Of the 205 adds, only the first 200 take effect; items 201 to 205 are not included.
