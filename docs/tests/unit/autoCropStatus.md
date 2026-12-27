# Unit test specification: autoCropStatus (`web/src/lib/autoCropStatus.ts`)

- Target: `deriveAutoCropStatus({ workerStatus, cameraFailed, limitReached, enabled })`
- Input: `docs/specs/detailed-design.md` 5-2 "AutoCropStatus" (evaluated from top to bottom: error > loading > limit > running > stopped), 2-4 CameraMode
- Runner: vitest (jsdom)

## 1. Test policy

- A pure function of 4 inputs (workerStatus has 3 values, the other 3 are booleans). No mocks needed.
- Priority is the core of the design, so it is checked in 3 layers: (1) the minimal case that reaches each state, (2) cases where a higher state overrides lower ones, (3) an exhaustive table of all 24 combinations.
- Test names include the ID (for example `UT-AST-001`).

## 2. Test data policy

- Inputs are literal objects in the tests. Idempotent.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-AST-001 | deriveAutoCropStatus | Conditional branch | workerStatus=error gives error |
| UT-AST-002 | deriveAutoCropStatus | Conditional branch | cameraFailed=true gives error |
| UT-AST-003 | deriveAutoCropStatus | Conditional branch | workerStatus=loading gives loading |
| UT-AST-004 | deriveAutoCropStatus | Conditional branch | limitReached=true gives limit |
| UT-AST-005 | deriveAutoCropStatus | Conditional branch | enabled=true gives running |
| UT-AST-006 | deriveAutoCropStatus | Conditional branch | All false (ready, stopped) gives stopped |
| UT-AST-007 | deriveAutoCropStatus | Combination | error takes priority over loading / limit / running |
| UT-AST-008 | deriveAutoCropStatus | Combination | loading takes priority over limit / running |
| UT-AST-009 | deriveAutoCropStatus | Combination | limit takes priority over running |
| UT-AST-010 | deriveAutoCropStatus | Combination | All 24 combinations |
| UT-AST-011 | deriveAutoCropStatus | State transition | A camera failure together with the limit still gives error (not limit) |

## UT-AST-001 A Worker error gives error

- **ID**: UT-AST-001
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'error', cameraFailed: false, limitReached: false, enabled: false }`

### Expected results
`'error'`

## UT-AST-002 A camera failure gives error

- **ID**: UT-AST-002
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'ready', cameraFailed: true, limitReached: false, enabled: false }`

### Expected results
`'error'`

## UT-AST-003 Loading the model gives loading

- **ID**: UT-AST-003
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'loading', cameraFailed: false, limitReached: false, enabled: false }`

### Expected results
`'loading'`

## UT-AST-004 Reaching the limit gives limit

- **ID**: UT-AST-004
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'ready', cameraFailed: false, limitReached: true, enabled: false }`

### Expected results
`'limit'`

## UT-AST-005 Collecting gives running

- **ID**: UT-AST-005
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'ready', cameraFailed: false, limitReached: false, enabled: true }`

### Expected results
`'running'`

## UT-AST-006 Stopped gives stopped

- **ID**: UT-AST-006
- **Aspect**: Conditional branch
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'ready', cameraFailed: false, limitReached: false, enabled: false }`

### Expected results
`'stopped'`

## UT-AST-007 Priority of error

- **ID**: UT-AST-007
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
| workerStatus | cameraFailed | limitReached | enabled |
| --- | --- | --- | --- |
| error | true | true | true |
| error | false | true | true |
| error | false | false | true |
| loading | true | true | true |
| ready | true | true | true |
| ready | true | false | true |

### Expected results
All `'error'`.

## UT-AST-008 Priority of loading

- **ID**: UT-AST-008
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input (it.each)
`workerStatus: 'loading'`, `cameraFailed: false` with `(limitReached, enabled)` = `(true, true)` / `(true, false)` / `(false, true)`

### Expected results
All `'loading'`.

## UT-AST-009 Priority of limit

- **ID**: UT-AST-009
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input
`{ workerStatus: 'ready', cameraFailed: false, limitReached: true, enabled: true }`

### Expected results
`'limit'` (not running even when `enabled` is true).

## UT-AST-010 All 24 combinations

- **ID**: UT-AST-010
- **Aspect**: Combination
- **Runner**: vitest
- **Reason**: -

### Input
Compares all 24 combinations of `workerStatus ∈ {loading, ready, error}` × `cameraFailed ∈ {false, true}` × `limitReached ∈ {false, true}` × `enabled ∈ {false, true}` with an expected-value function written independently in the test (written directly from the table in 5-2, not copied from the implementation).

### Expected results
| Condition (evaluated from top to bottom) | Result | Count |
| --- | --- | --- |
| workerStatus=error, or cameraFailed=true | error | 16 (8 with workerStatus=error + 8 with loading/ready and cameraFailed=true) |
| Otherwise, workerStatus=loading | loading | 4 |
| Otherwise, limitReached=true (ready only) | limit | 2 (enabled true or false) |
| Otherwise, enabled=true | running | 1 |
| Otherwise | stopped | 1 |

24 in total. Also checks that each of the 5 results occurs at least once.

## UT-AST-011 Camera failure and limit at the same time

- **ID**: UT-AST-011
- **Aspect**: State transition
- **Runner**: vitest
- **Reason**: -

### Summary
Checks the displayed state when the camera is lost after the limit is reached (a camera failure occurs while `limitNotice` is still true).

### Input
`{ workerStatus: 'ready', cameraFailed: true, limitReached: true, enabled: false }`

### Expected results
`'error'` (error takes priority over limit). Setting `cameraFailed` back to false in the same input gives `'limit'`.
