# Unit test specification: zip (`web/src/lib/zip.ts`)

- Target: `buildZip(items)`
- Input: `docs/specs/detailed-design.md` 2-4 "lib/zip.ts", 7 Test policy
- Runner: vitest (**node environment**; `// @vitest-environment node` at the top of the test file)

## 1. Test policy

- Runs in the node environment because jsdom's `Blob` has no `arrayBuffer()` (design document 7).
- No mocks of external dependencies are used. The contents of the returned Blob (file names, bytes, order) are checked with `unzipSync` from `fflate`. The real `dedupeFileNames` is used (verified in another specification).
- `GalleryItem` is created with the factory `item(id, fileName, bytes, capturedAt)`. `objectUrl` is not used, so it is a dummy string, and `blob` is `new Blob([bytes])`.
- `capturedAt` uses a realistic time (epoch ms, for example `1_700_000_000_000` = 2023-11-14). ZIP modification times can only represent the years 1980 to 2099 (a limit of fflate), and `buildZip` throws an exception outside that range. In the real app `capturedAt` is `Date.now()`, so it is never out of range.
- The absence of compression (store) is checked by confirming that highly compressible data (bytes filled with 0) does not shrink.
- The modification time (mtime) of ZIP entries cannot be obtained from `unzipSync`, so UT-ZIP-012 checks it by reading the local file header directly.
- Test names include the ID (for example `UT-ZIP-001`).

## 2. Test data policy

- Bytes are short literals such as `new Uint8Array([1,2,3,...])`, or `new Uint8Array(n).fill(0)`. No real images are used.
- items are recreated for each case. Idempotent.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-ZIP-001 | buildZip | Normal value | Creates a ZIP of 1 item with matching contents |
| UT-ZIP-002 | buildZip | Normal value | File names and bytes match for several items |
| UT-ZIP-003 | buildZip | Output correctness | The order is the gallery (input) order |
| UT-ZIP-004 | buildZip | Output correctness | The MIME type of the returned Blob is `application/zip` |
| UT-ZIP-005 | buildZip | Boundary value | Duplicate names get `_2` and all items are stored |
| UT-ZIP-006 | buildZip | Output correctness | Not compressed (store) |
| UT-ZIP-007 | buildZip | Exception | Error when items is empty |
| UT-ZIP-008 | buildZip | Boundary value | Includes a 0-byte Blob |
| UT-ZIP-009 | buildZip | Iteration | 200 items, equal to the limit |
| UT-ZIP-010 | buildZip | Asynchronous processing | A rejection propagates when reading a Blob fails |
| UT-ZIP-011 | buildZip | Output correctness | Does not modify the input items |
| UT-ZIP-012 | buildZip | Output correctness | The modification time is stored in local time |

## UT-ZIP-001 ZIP of 1 item

- **ID**: UT-ZIP-001
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
`buildZip([item('1', 'a.jpg', [1,2,3,4], 1_700_000_000_000)])`

### Expected results
The keys of `unzipSync(new Uint8Array(await blob.arrayBuffer()))` are `['a.jpg']` and the contents are `[1,2,3,4]`.

## UT-ZIP-002 File names and bytes of several items

- **ID**: UT-ZIP-002
- **Aspect**: Normal value
- **Runner**: vitest
- **Reason**: -

### Input
3 items: `('a.jpg', [1])`, `('b.jpg', [2,2])`, `('c.jpg', [3,3,3])`

### Expected results
The set of keys after unpacking is `{a.jpg, b.jpg, c.jpg}`. The bytes of each file match the input exactly (length and values).

## UT-ZIP-003 Order

- **ID**: UT-ZIP-003
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
items in the order `[c.jpg, a.jpg, b.jpg]` (different from alphabetical order)

### Expected results
`Object.keys(unzipSync(...))` is `['c.jpg', 'a.jpg', 'b.jpg']` (keeps the gallery display order).

## UT-ZIP-004 MIME type

- **ID**: UT-ZIP-004
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
items with 1 item

### Expected results
`blob.type === 'application/zip'`, `blob.size > 0`. The first 4 bytes are the ZIP local header signature `50 4B 03 04`.

## UT-ZIP-005 Duplicate names

- **ID**: UT-ZIP-005
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
3 items whose fileName is `a.jpg` (bytes `[1]`, `[2]`, `[3]`)

### Expected results
The keys after unpacking are `['a.jpg', 'a_2.jpg', 'a_3.jpg']`. The contents are `[1]`, `[2]`, `[3]` in the order of the original items (nothing is lost by overwriting).

## UT-ZIP-006 Not compressed (store)

- **ID**: UT-ZIP-006
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
1 item of `new Uint8Array(10_000)` (all 0; normal compression would shrink it greatly)

### Expected results
`blob.size >= 10_000` (larger only by the headers; not compressed). The unpacked result matches at 10,000 bytes.

## UT-ZIP-007 items is empty

- **ID**: UT-ZIP-007
- **Aspect**: Exception
- **Runner**: vitest
- **Reason**: -

### Input
`buildZip([])`

### Expected results
Rejects with an `Error` (message `No images to zip`) (`rejects.toThrow`).

## UT-ZIP-008 Includes a 0-byte Blob

- **ID**: UT-ZIP-008
- **Aspect**: Boundary value
- **Runner**: vitest
- **Reason**: -

### Input
2 items: `('empty.jpg', [])` and `('a.jpg', [1])`

### Expected results
Completes without an exception, and the unpacked result contains `empty.jpg` (length 0) and `a.jpg`.

## UT-ZIP-009 200 items, equal to the limit

- **ID**: UT-ZIP-009
- **Aspect**: Iteration
- **Runner**: vitest
- **Reason**: -

### Input
`GALLERY_LIMIT` (200) items. All fileNames are different (`img-000.jpg` to `img-199.jpg`), 16 bytes each.

### Expected results
The unpacked result has 200 entries. The keys are in input order. The contents of each file match.

## UT-ZIP-010 Failure to read a Blob

- **ID**: UT-ZIP-010
- **Aspect**: Asynchronous processing
- **Runner**: vitest
- **Reason**: -

### Preconditions
Of 2 items, one has a Blob stub whose `blob.arrayBuffer` rejects (an item with `{ arrayBuffer: () => Promise.reject(new Error('boom')) }`).

### Input
`buildZip(items)`

### Expected results
Rejects with `'boom'` (propagated to the caller, not swallowed; the UI is expected to show MSG-E06).

## UT-ZIP-011 Does not modify the input items

- **ID**: UT-ZIP-011
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Input
items with duplicate fileNames (an array frozen with `Object.freeze`)

### Expected results
Completes without an exception. After the call, each item's `fileName` is unchanged (the `_2` that avoids duplicates applies only to names inside the ZIP, and gallery names do not change).

## UT-ZIP-012 The modification time is stored in local time

- **ID**: UT-ZIP-012
- **Aspect**: Output correctness
- **Runner**: vitest
- **Reason**: -

### Preconditions
The time zone is `Asia/Tokyo`.

### Input
1 item with `capturedAt` 2026-12-26 21:30:12 UTC (= 2026-12-27 06:30:12 JST)

### Expected results
The modification time of the ZIP entry is 2026-12-27 06:30:12.
