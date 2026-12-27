# Unit test specification: fileName and time (`web/src/lib/fileName.ts` / `web/src/lib/time.ts`)

- Target: `formatTimestamp` / `buildFileName` / `buildZipName` / `dedupeFileNames` (fileName), `pad` / `formatClock` (time)
- Input: `docs/specs/detailed-design.md` 2-4 "lib/fileName.ts", the time row in 2-2
- Runner: vitest (jsdom)

## 1. Test policy

- Pure functions. No mocks needed.
- Dates and times are formatted in local time. To avoid depending on the time zone of the environment, inputs are created with `new Date(year, month-1, day, hour, minute, second, millisecond)` (built from local components). Expected values that depend on `Date.now` or `toISOString` are not used.
- Boundary values: zero padding (1-digit month, day, hour, minute and second; 1- to 2-digit and 0 milliseconds), labels with spaces (consecutive, leading/trailing, tabs), duplicate names (2, 3, collision with an already numbered name), and dates at the end of the year.
- Test names include the ID (for example `UT-FNM-001`).

## 2. Test data policy

- Fixed dates: `D1 = new Date(2026, 11, 4, 15, 30, 12, 123)` (`20261204-153012-123`), `D2 = new Date(2026, 0, 2, 3, 4, 5, 6)` (all 1 digit).
- No personal information or external files are used. Idempotent.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-FNM-001 | formatTimestamp | Normal value | With milliseconds |
| UT-FNM-002 | formatTimestamp | Normal value | Without milliseconds |
| UT-FNM-003 | formatTimestamp | Boundary value | Zero padding when month, day, hour, minute and second are all 1 digit |
| UT-FNM-004 | formatTimestamp | Boundary value | Zero padding of milliseconds (0 / 5 / 45 / 999) |
| UT-FNM-005 | formatTimestamp | Date and time / time zone | End of year 23:59:59.999 and start of year 00:00:00.000 |
| UT-FNM-006 | buildFileName | Normal value | Basic format (label with a space) |
| UT-FNM-007 | buildFileName | Boundary value | Labels without spaces are unchanged |
| UT-FNM-008 | buildFileName | Boundary value | Consecutive spaces, leading/trailing spaces, tabs, newlines |
| UT-FNM-009 | buildFileName | Boundary value | Rounding of confidence to a percentage (0 / 0.874 / 0.875 / 0.996 / 1) |
| UT-FNM-010 | buildFileName | Combination | Converts all COCO labels that contain spaces |
| UT-FNM-011 | buildZipName | Normal value | `crops_YYYYMMDD-HHmmss.zip` |
| UT-FNM-012 | buildZipName | Boundary value | Milliseconds are not in the name; zero padding |
| UT-FNM-013 | dedupeFileNames | Normal value | No duplicates: unchanged |
| UT-FNM-014 | dedupeFileNames | Boundary value | 2 duplicates: the 2nd gets `_2` |
| UT-FNM-015 | dedupeFileNames | Iteration | 3 or more duplicates get `_2`, `_3` |
| UT-FNM-016 | dedupeFileNames | Boundary value | A numbered name collides with an existing name (`a_2.jpg` comes later) |
| UT-FNM-017 | dedupeFileNames | Boundary value | A numbered name collides with an existing name (`a_2.jpg` comes earlier) |
| UT-FNM-018 | dedupeFileNames | Boundary value | Names without an extension |
| UT-FNM-019 | dedupeFileNames | Combination | Names differing in extension or case are different names |
| UT-FNM-020 | dedupeFileNames | Iteration | Empty array |
| UT-FNM-021 | dedupeFileNames | Output correctness | All results are unique, with the same length and order as the input, and the input is not modified |
| UT-FNM-022 | pad | Boundary value | Zero padding (exact, too few and too many digits) |
| UT-FNM-023 | formatClock | Normal value | HH:mm:ss (zero padding, midnight, 23:59:59) |

## UT-FNM-001 Date and time string with milliseconds

- **ID**: UT-FNM-001
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`formatTimestamp(D1, true)`

### Expected results
`'20261204-153012-123'`

## UT-FNM-002 Date and time string without milliseconds

- **ID**: UT-FNM-002
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`formatTimestamp(D1, false)`

### Expected results
`'20261204-153012'`

## UT-FNM-003 Zero padding when all are 1 digit

- **ID**: UT-FNM-003
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`formatTimestamp(D2, true)`, `formatTimestamp(D2, false)` (2026-01-02 03:04:05.006)

### Expected results
`'20260102-030405-006'`, `'20260102-030405'`. Month, day, hour, minute and second have 2 digits and milliseconds have 3.

## UT-FNM-004 Zero padding of milliseconds

- **ID**: UT-FNM-004
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`formatTimestamp(d, true)` for 2026-12-04 15:30:12 with milliseconds set to 0 / 5 / 45 / 999

### Expected results
The results end in `-000` / `-005` / `-045` / `-999` respectively.

## UT-FNM-005 End and start of the year

- **ID**: UT-FNM-005
- **Aspect**: Date and time / time zone
- **Runner**: vitest
- **Reason**: -

### Input
`new Date(2026, 11, 31, 23, 59, 59, 999)`, `new Date(2027, 0, 1, 0, 0, 0, 0)`

### Expected results
`'20261231-235959-999'`, `'20270101-000000-000'` (follows the local components in any time zone).

## UT-FNM-006 Basic format (label with a space)

- **ID**: UT-FNM-006
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`buildFileName('cell phone', D1, 0.87)`

### Expected results
`'cell-phone_20261204-153012-123_87.jpg'`

## UT-FNM-007 Labels without spaces are unchanged

- **ID**: UT-FNM-007
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`buildFileName('person', D1, 0.5)`

### Expected results
`'person_20261204-153012-123_50.jpg'`

## UT-FNM-008 Consecutive spaces, leading/trailing spaces, tabs, newlines

- **ID**: UT-FNM-008
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| label | Expected label part |
| --- | --- |
| `'traffic   light'` (3 spaces) | `traffic-light` |
| `'  cell phone  '` (leading and trailing spaces) | `cell-phone` |
| `'hair\tdrier'` (tab) | `hair-drier` |
| `'sports\nball'` (newline) | `sports-ball` |
| `'teddy bear'` | `teddy-bear` |

### Expected results
The file name starts with the expected label part + `_`. Leading and trailing spaces are trimmed, so there is no hyphen at the start or end. Consecutive spaces become a single `-`.

## UT-FNM-009 Rounding of confidence to a percentage

- **ID**: UT-FNM-009
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| confidence | Expected ending |
| --- | --- |
| 0 | `_0.jpg` |
| 0.25 | `_25.jpg` |
| 0.874 | `_87.jpg` |
| 0.875 | `_88.jpg` (87.5 is rounded up) |
| 0.996 | `_100.jpg` |
| 1 | `_100.jpg` |

### Expected results
As in the table above. It is the integer `Math.round(confidence * 100)`, with no decimal point.

## UT-FNM-010 Converts all COCO labels that contain spaces

- **ID**: UT-FNM-010
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input
Passes every label in `COCO_CLASSES` that contains a space (for example `traffic light`, `fire hydrant`, `stop sign`, `parking meter`, `sports ball`, `baseball bat`, `cell phone`, `hair drier`, `teddy bear` and others) to `buildFileName(label, D1, 0.5)`.

### Expected results
No file name contains whitespace (none matches `/\s/`). Each whole file name matches `^[a-z-]+_\d{8}-\d{6}-\d{3}_\d+\.jpg$`.

## UT-FNM-011 ZIP name

- **ID**: UT-FNM-011
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`buildZipName(D1)`

### Expected results
`'crops_20261204-153012.zip'`

## UT-FNM-012 The ZIP name has no milliseconds; zero padding

- **ID**: UT-FNM-012
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`buildZipName(D2)`, and two dates that differ from D1 only in milliseconds

### Expected results
`'crops_20260102-030405.zip'`. Two dates that differ only in milliseconds give the same name.

## UT-FNM-013 No duplicates: unchanged

- **ID**: UT-FNM-013
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a.jpg', 'b.jpg', 'c.jpg'])`

### Expected results
`['a.jpg', 'b.jpg', 'c.jpg']`

## UT-FNM-014 2 duplicates

- **ID**: UT-FNM-014
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a.jpg', 'a.jpg'])`

### Expected results
`['a.jpg', 'a_2.jpg']` (the 1st is unchanged and the 2nd gets `_2`, placed before the extension).

## UT-FNM-015 3 or more duplicates

- **ID**: UT-FNM-015
- **Aspect**: Iteration
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a.jpg', 'a.jpg', 'a.jpg', 'a.jpg'])`

### Expected results
`['a.jpg', 'a_2.jpg', 'a_3.jpg', 'a_4.jpg']`

## UT-FNM-016 A numbered name collides with a later existing name

- **ID**: UT-FNM-016
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a.jpg', 'a_2.jpg', 'a.jpg'])`

### Expected results
`['a.jpg', 'a_2.jpg', 'a_3.jpg']` (`a_2.jpg` is already used, so the 3rd moves on to the next number). All are unique.

## UT-FNM-017 A numbered name collides with an earlier name

- **ID**: UT-FNM-017
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a.jpg', 'a.jpg', 'a_2.jpg'])`

### Expected results
All 3 results are unique, and the first 2 are `['a.jpg', 'a_2.jpg']`. The 3rd, `a_2.jpg`, is already used and gets another name (`a_2_2.jpg` in the implementation). The pass criterion is "all unique, and the 1st and 2nd as above".

## UT-FNM-018 Names without an extension

- **ID**: UT-FNM-018
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a', 'a'])`

### Expected results
`['a', 'a_2']`

## UT-FNM-019 Names differing in extension or case are different names

- **ID**: UT-FNM-019
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames(['a.jpg', 'a.png', 'A.jpg'])`

### Expected results
Unchanged: `['a.jpg', 'a.png', 'A.jpg']` (compared by exact match).

## UT-FNM-020 Empty array

- **ID**: UT-FNM-020
- **Aspect**: Iteration
- **Runner**: vitest
- **Reason**: -

### Input
`dedupeFileNames([])`

### Expected results
`[]`

## UT-FNM-021 Uniqueness, length, order, input unchanged

- **ID**: UT-FNM-021
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
An array mixing 50 identical names (`'x.jpg'` × 50) with unrelated names.

### Expected results
The return value has the same length as the input. `new Set(result).size === result.length`. The input array is not modified. Names without duplicates stay unchanged in their original positions.

## UT-FNM-022 Zero padding by pad

- **ID**: UT-FNM-022
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| Call | Expected |
| --- | --- |
| `pad(0)` | `'00'` |
| `pad(5)` | `'05'` |
| `pad(12)` | `'12'` (exact number of digits) |
| `pad(123)` | `'123'` (not truncated when longer) |
| `pad(6, 3)` | `'006'` |
| `pad(0, 3)` | `'000'` |
| `pad(999, 3)` | `'999'` |
| `pad(5, 1)` | `'5'` |

### Expected results
As in the table above.

## UT-FNM-023 formatClock

- **ID**: UT-FNM-023
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each, epoch ms built from local components)
`(3,4,5)` / `(0,0,0)` / `(23,59,59)` / `(15,30,12)`

### Expected results
`'03:04:05'` / `'00:00:00'` / `'23:59:59'` / `'15:30:12'`. Milliseconds do not affect the display.
