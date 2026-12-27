# Unit test specification: cameraError (`web/src/lib/cameraError.ts`)

- Target: `classifyCameraError(e)` (and the helper `isCameraSupported()`, which comes from the implementation)
- Input: `docs/specs/detailed-design.md` 2-4 "lib/cameraError.ts", 5-2 CameraErrorCode
- Runner: vitest (jsdom)

## 1. Test policy

- `classifyCameraError` is a pure function that looks only at the `name` of the exception object. `getUserMedia` itself is not called. No mocks needed.
- Inputs take 3 forms: a literal `{ name: '...' }`, `new DOMException(msg, name)` (available in jsdom), and an `Error` with `name` assigned. All are checked to give the same classification.
- `isCameraSupported` is not in the design document's function list (the design says the caller decides), but it exists in the implementation and is used to decide CAMERA_UNSUPPORTED, so it is verified as an additional case with `vi.stubGlobal('navigator', ...)`.
- Test names include the ID (for example `UT-CAM-001`).

## 2. Test data policy

- Exception objects are literals in the tests. Messages are fixed dummy strings. Idempotent. `vi.stubGlobal` is undone with `vi.unstubAllGlobals()` in `afterEach`.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-CAM-001 | classifyCameraError | Normal value | NotAllowedError / SecurityError give CAMERA_DENIED |
| UT-CAM-002 | classifyCameraError | Normal value | NotFoundError / OverconstrainedError give CAMERA_NOT_FOUND |
| UT-CAM-003 | classifyCameraError | Normal value | NotReadableError / AbortError give CAMERA_IN_USE |
| UT-CAM-004 | classifyCameraError | Conditional branch | Any other name gives CAMERA_UNKNOWN |
| UT-CAM-005 | classifyCameraError | Combination | Same result for every input form (DOMException, Error, literal) |
| UT-CAM-006 | classifyCameraError | NULL/None handling | null / undefined give CAMERA_UNKNOWN |
| UT-CAM-007 | classifyCameraError | Abnormal value | Non-objects (string, number, boolean) give CAMERA_UNKNOWN |
| UT-CAM-008 | classifyCameraError | Abnormal value | Objects with no name or a non-string name |
| UT-CAM-009 | classifyCameraError | Boundary value | name is case-sensitive |
| UT-CAM-010 | isCameraSupported | Conditional branch | The result depends on whether mediaDevices / getUserMedia exist |

## UT-CAM-001 Permission denied

- **ID**: UT-CAM-001
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`{ name: 'NotAllowedError' }`, `{ name: 'SecurityError' }`

### Expected results
Both `'CAMERA_DENIED'`.

## UT-CAM-002 No camera / constraints not met

- **ID**: UT-CAM-002
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`{ name: 'NotFoundError' }`, `{ name: 'OverconstrainedError' }`

### Expected results
Both `'CAMERA_NOT_FOUND'`.

## UT-CAM-003 In use / aborted

- **ID**: UT-CAM-003
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`{ name: 'NotReadableError' }`, `{ name: 'AbortError' }`

### Expected results
Both `'CAMERA_IN_USE'`.

## UT-CAM-004 Others give CAMERA_UNKNOWN

- **ID**: UT-CAM-004
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`{ name: 'TypeError' }`, `{ name: 'NotSupportedError' }`, `{ name: 'InvalidStateError' }`, `{ name: '' }`, `new Error('x')` (name is `'Error'`)

### Expected results
All `'CAMERA_UNKNOWN'`.

## UT-CAM-005 Same classification for every input form

- **ID**: UT-CAM-005
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input
For each of `NotAllowedError` / `NotFoundError` / `NotReadableError`: (a) `new DOMException('m', name)`, (b) `Object.assign(new Error('m'), { name })`, (c) `{ name }`

### Expected results
(a), (b) and (c) give the same result: DENIED / NOT_FOUND / IN_USE respectively.

## UT-CAM-006 null / undefined

- **ID**: UT-CAM-006
- **Aspect**: NULL/None handling
- **Runner**: vitest
- **Reason**: -

### Input
`classifyCameraError(null)`, `classifyCameraError(undefined)`

### Expected results
Both `'CAMERA_UNKNOWN'`. No exception is thrown.

## UT-CAM-007 Non-objects

- **ID**: UT-CAM-007
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
4 kinds: `'NotAllowedError'` (a string), `42`, `true`, `NaN` (each passed separately)

### Expected results
All `'CAMERA_UNKNOWN'` (a string itself is not treated as a name).

## UT-CAM-008 No name / non-string name

- **ID**: UT-CAM-008
- **Aspect**: Abnormal value
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`{}`, `{ message: 'x' }`, `{ name: 123 }`, `{ name: null }`, `{ name: undefined }`, `[]`

### Expected results
All `'CAMERA_UNKNOWN'`. No exception is thrown.

## UT-CAM-009 name is case-sensitive

- **ID**: UT-CAM-009
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
`{ name: 'notallowederror' }`, `{ name: 'NOTALLOWEDERROR' }`, `{ name: ' NotAllowedError' }` (leading space)

### Expected results
All `'CAMERA_UNKNOWN'` (exact match only).

## UT-CAM-010 isCameraSupported (additional, from the implementation)

- **ID**: UT-CAM-010
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Preconditions
Replaced in each case with `vi.stubGlobal('navigator', ...)`.

### Input (it.each)
| navigator | Expected |
| --- | --- |
| `{}` (no mediaDevices; equivalent to a non-secure context) | `false` |
| `{ mediaDevices: {} }` | `false` |
| `{ mediaDevices: { getUserMedia: 'x' } }` (not a function) | `false` |
| `{ mediaDevices: { getUserMedia: () => {} } }` | `true` |

### Expected results
As in the table above. `false` corresponds to the condition for CAMERA_UNSUPPORTED in design document 5-2.
