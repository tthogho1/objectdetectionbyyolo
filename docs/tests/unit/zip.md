# 単体テスト仕様書: zip（`web/src/lib/zip.ts`）

- 対象: `buildZip(items)`
- インプット: `docs/specs/detailed-design.md` 2-4「lib/zip.ts」、7 テスト方針
- 実行手段: vitest（**node 環境**。テストファイル先頭に `// @vitest-environment node`）

## 1. テスト方針

- jsdom の `Blob` は `arrayBuffer()` を持たないため、node 環境で実行する（設計書 7）。
- 外部依存のモックは使わない（UT-ZIP-012 の WASM 読み込みを除く）。`fflate` の `unzipSync` で戻り値の Blob の中身（ファイル名・バイト列・並び）を確認する。`dedupeFileNames` は実物を使う（別仕様で検証済み）。
- `GalleryItem` はファクトリ `item(id, fileName, bytes, capturedAt)` で作る。`objectUrl` は使われないのでダミー文字列、`blob` は `new Blob([bytes])`。
- `capturedAt` には現実の時刻（epoch ms、例: `1_700_000_000_000` = 2023-11-14）を使う。ZIP の更新時刻は 1980〜2099 年の範囲しか表せず（fflate の制約）、範囲外は `buildZip` が例外になるため。実際のアプリでは `capturedAt` は `Date.now()` なので範囲外にならない。
- 圧縮なし（store）の確認は、高圧縮可能なデータ（0 で埋めたバイト列）を入れてもサイズが縮まないことで行う。
- ZIP エントリの更新時刻（mtime）は `unzipSync` から取得できないため、UT-ZIP-012 でローカルファイルヘッダを直接読んで確認する。このケースだけは `web/tests/unit/zipWasm.test.ts` に置き、`lib/wasm.ts` を差し替えてディスク上の実 WASM を読み込む。
- テスト名に ID（例: `UT-ZIP-001`）を含める。

## 2. テストデータ方針

- バイト列は `new Uint8Array([1,2,3,...])` など短いリテラルか、`new Uint8Array(n).fill(0)`。実画像は使わない。
- 各ケースで items を作り直す。冪等。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| UT-ZIP-001 | buildZip | 正常値 | 1 件の ZIP を作り中身が一致 |
| UT-ZIP-002 | buildZip | 正常値 | 複数件でファイル名・バイト列が一致 |
| UT-ZIP-003 | buildZip | 出力の正確性 | 並び順がギャラリー（入力）順 |
| UT-ZIP-004 | buildZip | 出力の正確性 | 戻り値の Blob の MIME タイプが `application/zip` |
| UT-ZIP-005 | buildZip | 境界値 | 名前が重複する場合に `_2` が付き全件が格納される |
| UT-ZIP-006 | buildZip | 出力の正確性 | 圧縮されない（store） |
| UT-ZIP-007 | buildZip | 例外の発生 | items が空なら Error |
| UT-ZIP-008 | buildZip | 境界値 | 0 バイトの Blob を含む |
| UT-ZIP-009 | buildZip | 繰り返し処理 | 上限相当の 200 件 |
| UT-ZIP-010 | buildZip | 非同期処理 | Blob 読み込み失敗時に reject が伝播する |
| UT-ZIP-011 | buildZip | 出力の正確性 | 入力 items を変更しない |
| UT-ZIP-012 | buildZip | 出力の正確性 | 更新日時がローカル時刻で格納される（WASM 経路） |

## UT-ZIP-001 1 件の ZIP

- **ID**: UT-ZIP-001
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`buildZip([item('1', 'a.jpg', [1,2,3,4], 1_700_000_000_000)])`

### 期待結果
`unzipSync(new Uint8Array(await blob.arrayBuffer()))` のキーが `['a.jpg']`、中身が `[1,2,3,4]`。

## UT-ZIP-002 複数件のファイル名とバイト列

- **ID**: UT-ZIP-002
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
3 件: `('a.jpg', [1])`, `('b.jpg', [2,2])`, `('c.jpg', [3,3,3])`

### 期待結果
展開結果のキー集合が `{a.jpg, b.jpg, c.jpg}`。各ファイルのバイト列が入力と完全一致（長さ・値）。

## UT-ZIP-003 並び順

- **ID**: UT-ZIP-003
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`[c.jpg, a.jpg, b.jpg]` の順の items（名前の辞書順と異なる）

### 期待結果
`Object.keys(unzipSync(...))` が `['c.jpg', 'a.jpg', 'b.jpg']`（ギャラリー表示順を保つ）。

## UT-ZIP-004 MIME タイプ

- **ID**: UT-ZIP-004
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
1 件の items

### 期待結果
`blob.type === 'application/zip'`、`blob.size > 0`。先頭 4 バイトが ZIP のローカルヘッダ署名 `50 4B 03 04`。

## UT-ZIP-005 名前が重複する場合

- **ID**: UT-ZIP-005
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
fileName がすべて `a.jpg` の 3 件（バイト列は `[1]`, `[2]`, `[3]`）

### 期待結果
展開結果のキーが `['a.jpg', 'a_2.jpg', 'a_3.jpg']`。各ファイルの内容が元の items の順に `[1]`, `[2]`, `[3]`（上書きで欠落しない）。

## UT-ZIP-006 圧縮されない（store）

- **ID**: UT-ZIP-006
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`new Uint8Array(10_000)`（すべて 0。通常の圧縮なら大きく縮む）を 1 件

### 期待結果
`blob.size >= 10_000`（ヘッダ分だけ増える。圧縮されていない）。展開結果は 10,000 バイトで一致。

## UT-ZIP-007 items が空

- **ID**: UT-ZIP-007
- **観点**: 例外の発生
- **実行手段**: vitest
- **理由**: -

### 入力
`buildZip([])`

### 期待結果
`Error`（メッセージ `No images to zip`）で reject される（`rejects.toThrow`）。

## UT-ZIP-008 0 バイトの Blob を含む

- **ID**: UT-ZIP-008
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`('empty.jpg', [])` と `('a.jpg', [1])` の 2 件

### 期待結果
例外なく完了し、展開結果に `empty.jpg`（長さ 0）と `a.jpg` が含まれる。

## UT-ZIP-009 上限相当の 200 件

- **ID**: UT-ZIP-009
- **観点**: 繰り返し処理
- **実行手段**: vitest
- **理由**: -

### 入力
`GALLERY_LIMIT`（200）件。fileName はすべて異なる（`img-000.jpg`〜`img-199.jpg`）、各 16 バイト。

### 期待結果
展開結果のエントリ数が 200。キーの並びが入力順。各ファイルの内容が一致。

## UT-ZIP-010 Blob 読み込み失敗

- **ID**: UT-ZIP-010
- **観点**: 非同期処理
- **実行手段**: vitest
- **理由**: -

### 前提条件
2 件のうち 1 件の `blob.arrayBuffer` が reject する Blob スタブ（`{ arrayBuffer: () => Promise.reject(new Error('boom')) }` を持つ item）を用意する。

### 入力
`buildZip(items)`

### 期待結果
`'boom'` で reject される（握りつぶさず呼び出し側に伝播する。UI 側が MSG-E06 を表示する前提）。

## UT-ZIP-011 入力 items を変更しない

- **ID**: UT-ZIP-011
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
fileName が重複する items（`Object.freeze` した配列）

### 期待結果
例外なく完了する。呼び出し後、各 item の `fileName` は元のまま（重複回避の `_2` は ZIP 内の名前だけに適用され、ギャラリー側の名前は変わらない）。

## UT-ZIP-012 更新日時がローカル時刻で格納される（WASM 経路）

- **ID**: UT-ZIP-012
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 前提条件
ビルド済みの `web/pkg` の実 WASM を読み込む（fflate へのフォールバックではなく WASM の `build_zip` を通す）。タイムゾーンは `Asia/Tokyo`。

### 入力
`capturedAt` が 2026-12-26 21:30:12 UTC（= 2026-12-27 06:30:12 JST）の 1 件

### 期待結果
ZIP エントリの更新日時が 2026-12-27 06:30:12。フォールバックの警告ログが出ない。
