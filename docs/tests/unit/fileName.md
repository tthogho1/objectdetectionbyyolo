# 単体テスト仕様書: fileName と time（`web/src/lib/fileName.ts` / `web/src/lib/time.ts`）

- 対象: `formatTimestamp` / `buildFileName` / `buildZipName` / `dedupeFileNames`（fileName）、`pad` / `formatClock`（time）
- インプット: `docs/specs/detailed-design.md` 2-4「lib/fileName.ts」、2-2 の time 行
- 実行手段: vitest（jsdom）

## 1. テスト方針

- 純粋関数。モック不要。
- 日時は「ローカル時刻」で整形される。実行環境のタイムゾーンに依存しないよう、`new Date(年, 月-1, 日, 時, 分, 秒, ミリ秒)`（ローカル成分で構築）で入力を作る。`Date.now` や `toISOString` に依存した期待値は使わない。
- 境界値: ゼロ埋め（月日時分秒の 1 桁、ミリ秒の 1〜2 桁と 0）、空白入りラベル（連続・前後・タブ）、名前の重複（2 件・3 件・採番済み名との衝突）、年末の日時。
- テスト名に ID（例: `UT-FNM-001`）を含める。

## 2. テストデータ方針

- 固定日時: `D1 = new Date(2026, 11, 4, 15, 30, 12, 123)`（`20261204-153012-123`）、`D2 = new Date(2026, 0, 2, 3, 4, 5, 6)`（すべて 1 桁）。
- 個人情報・外部ファイルは使わない。冪等。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| UT-FNM-001 | formatTimestamp | 正常値 | ミリ秒あり |
| UT-FNM-002 | formatTimestamp | 正常値 | ミリ秒なし |
| UT-FNM-003 | formatTimestamp | 境界値 | 月日時分秒がすべて 1 桁でゼロ埋め |
| UT-FNM-004 | formatTimestamp | 境界値 | ミリ秒のゼロ埋め（0 / 5 / 45 / 999） |
| UT-FNM-005 | formatTimestamp | 日時・タイムゾーン | 年末 23:59:59.999 と年始 00:00:00.000 |
| UT-FNM-006 | buildFileName | 正常値 | 基本形式（空白を含むラベル） |
| UT-FNM-007 | buildFileName | 境界値 | 空白なしラベルはそのまま |
| UT-FNM-008 | buildFileName | 境界値 | 連続空白・前後空白・タブ・改行 |
| UT-FNM-009 | buildFileName | 境界値 | confidence の百分率丸め（0 / 0.874 / 0.875 / 0.996 / 1） |
| UT-FNM-010 | buildFileName | 組み合わせ | COCO の空白入りラベルを全般に変換 |
| UT-FNM-011 | buildZipName | 正常値 | `crops_YYYYMMDD-HHmmss.zip` |
| UT-FNM-012 | buildZipName | 境界値 | ミリ秒は名前に含まれない・ゼロ埋め |
| UT-FNM-013 | dedupeFileNames | 正常値 | 重複なしはそのまま |
| UT-FNM-014 | dedupeFileNames | 境界値 | 2 件重複で 2 件目に `_2` |
| UT-FNM-015 | dedupeFileNames | 繰り返し処理 | 3 件以上の重複で `_2`, `_3` |
| UT-FNM-016 | dedupeFileNames | 境界値 | 採番後の名前が既存名と衝突（後続に `a_2.jpg` がある） |
| UT-FNM-017 | dedupeFileNames | 境界値 | 採番後の名前が既存名と衝突（先行に `a_2.jpg` がある） |
| UT-FNM-018 | dedupeFileNames | 境界値 | 拡張子なしの名前 |
| UT-FNM-019 | dedupeFileNames | 組み合わせ | 拡張子違い・大文字小文字違いは別名 |
| UT-FNM-020 | dedupeFileNames | 繰り返し処理 | 空配列 |
| UT-FNM-021 | dedupeFileNames | 出力の正確性 | 結果は全件一意で入力と同じ長さ・順序、入力を変更しない |
| UT-FNM-022 | pad | 境界値 | ゼロ埋め（桁数ちょうど・不足・超過） |
| UT-FNM-023 | formatClock | 正常値 | HH:mm:ss（ゼロ埋め・午前 0 時・23:59:59） |

## UT-FNM-001 ミリ秒ありの日時文字列

- **ID**: UT-FNM-001
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`formatTimestamp(D1, true)`

### 期待結果
`'20261204-153012-123'`

## UT-FNM-002 ミリ秒なしの日時文字列

- **ID**: UT-FNM-002
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`formatTimestamp(D1, false)`

### 期待結果
`'20261204-153012'`

## UT-FNM-003 すべて 1 桁でゼロ埋め

- **ID**: UT-FNM-003
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`formatTimestamp(D2, true)`、`formatTimestamp(D2, false)`（2026-01-02 03:04:05.006）

### 期待結果
`'20260102-030405-006'`、`'20260102-030405'`。月・日・時・分・秒が 2 桁、ミリ秒が 3 桁。

## UT-FNM-004 ミリ秒のゼロ埋め

- **ID**: UT-FNM-004
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
2026-12-04 15:30:12 のミリ秒を 0 / 5 / 45 / 999 にした日時で `formatTimestamp(d, true)`

### 期待結果
末尾がそれぞれ `-000` / `-005` / `-045` / `-999`。

## UT-FNM-005 年末・年始

- **ID**: UT-FNM-005
- **観点**: 日時・タイムゾーン
- **実行手段**: vitest
- **理由**: -

### 入力
`new Date(2026, 11, 31, 23, 59, 59, 999)`、`new Date(2027, 0, 1, 0, 0, 0, 0)`

### 期待結果
`'20261231-235959-999'`、`'20270101-000000-000'`（実行環境のタイムゾーンによらず、ローカル成分どおり）。

## UT-FNM-006 基本形式（空白を含むラベル）

- **ID**: UT-FNM-006
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`buildFileName('cell phone', D1, 0.87)`

### 期待結果
`'cell-phone_20261204-153012-123_87.jpg'`

## UT-FNM-007 空白なしラベルはそのまま

- **ID**: UT-FNM-007
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`buildFileName('person', D1, 0.5)`

### 期待結果
`'person_20261204-153012-123_50.jpg'`

## UT-FNM-008 連続空白・前後空白・タブ・改行

- **ID**: UT-FNM-008
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
| label | 期待ラベル部 |
| --- | --- |
| `'traffic   light'`（空白 3 つ） | `traffic-light` |
| `'  cell phone  '`（前後空白） | `cell-phone` |
| `'hair\tdrier'`（タブ） | `hair-drier` |
| `'sports\nball'`（改行） | `sports-ball` |
| `'teddy bear'` | `teddy-bear` |

### 期待結果
ファイル名の先頭が期待ラベル部 + `_` で始まる。前後の空白は trim され、先頭・末尾にハイフンが付かない。連続空白は 1 つの `-` にまとまる。

## UT-FNM-009 confidence の百分率丸め

- **ID**: UT-FNM-009
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
| confidence | 期待の末尾 |
| --- | --- |
| 0 | `_0.jpg` |
| 0.25 | `_25.jpg` |
| 0.874 | `_87.jpg` |
| 0.875 | `_88.jpg`（87.5 は繰り上げ） |
| 0.996 | `_100.jpg` |
| 1 | `_100.jpg` |

### 期待結果
上表のとおり。`Math.round(confidence * 100)` の整数で、小数点を含まない。

## UT-FNM-010 空白入りの COCO ラベルをすべて変換する

- **ID**: UT-FNM-010
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力
`COCO_CLASSES` のうち空白を含む全ラベル（例: `traffic light`, `fire hydrant`, `stop sign`, `parking meter`, `sports ball`, `baseball bat`, `cell phone`, `hair drier`, `teddy bear` ほか）を `buildFileName(label, D1, 0.5)` に渡す。

### 期待結果
どのファイル名にも空白文字が含まれない（`/\s/` に一致しない）。ファイル名全体が `^[a-z-]+_\d{8}-\d{6}-\d{3}_\d+\.jpg$` に一致する。

## UT-FNM-011 ZIP 名

- **ID**: UT-FNM-011
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`buildZipName(D1)`

### 期待結果
`'crops_20261204-153012.zip'`

## UT-FNM-012 ZIP 名にミリ秒は含まれない・ゼロ埋め

- **ID**: UT-FNM-012
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`buildZipName(D2)`、および D1 とミリ秒だけが異なる 2 つの日時

### 期待結果
`'crops_20260102-030405.zip'`。ミリ秒だけが違う 2 つの日時から同じ名前が得られる。

## UT-FNM-013 重複なしはそのまま

- **ID**: UT-FNM-013
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a.jpg', 'b.jpg', 'c.jpg'])`

### 期待結果
`['a.jpg', 'b.jpg', 'c.jpg']`

## UT-FNM-014 2 件重複

- **ID**: UT-FNM-014
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a.jpg', 'a.jpg'])`

### 期待結果
`['a.jpg', 'a_2.jpg']`（1 件目は変えず 2 件目に `_2`。拡張子の前に付く）。

## UT-FNM-015 3 件以上の重複

- **ID**: UT-FNM-015
- **観点**: 繰り返し処理
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a.jpg', 'a.jpg', 'a.jpg', 'a.jpg'])`

### 期待結果
`['a.jpg', 'a_2.jpg', 'a_3.jpg', 'a_4.jpg']`

## UT-FNM-016 採番後の名前が後続の既存名と衝突

- **ID**: UT-FNM-016
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a.jpg', 'a_2.jpg', 'a.jpg'])`

### 期待結果
`['a.jpg', 'a_2.jpg', 'a_3.jpg']`（3 件目は `a_2.jpg` が使用済みなので番号を進める）。全件一意。

## UT-FNM-017 採番後の名前が先行の名前と衝突

- **ID**: UT-FNM-017
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a.jpg', 'a.jpg', 'a_2.jpg'])`

### 期待結果
結果は 3 件とも一意で、先頭 2 件は `['a.jpg', 'a_2.jpg']`。3 件目の `a_2.jpg` は使用済みのため別名になる（実装では `a_2_2.jpg`）。合否の基準は「全件一意、かつ 1・2 件目が上記のとおり」。

## UT-FNM-018 拡張子なしの名前

- **ID**: UT-FNM-018
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a', 'a'])`

### 期待結果
`['a', 'a_2']`

## UT-FNM-019 拡張子違い・大文字小文字違いは別名

- **ID**: UT-FNM-019
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames(['a.jpg', 'a.png', 'A.jpg'])`

### 期待結果
そのまま `['a.jpg', 'a.png', 'A.jpg']`（完全一致で比較する）。

## UT-FNM-020 空配列

- **ID**: UT-FNM-020
- **観点**: 繰り返し処理
- **実行手段**: vitest
- **理由**: -

### 入力
`dedupeFileNames([])`

### 期待結果
`[]`

## UT-FNM-021 一意性・長さ・順序・入力不変

- **ID**: UT-FNM-021
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
同名 50 件（`'x.jpg'` × 50）と、無関係な名前が混ざった配列。

### 期待結果
戻り値の長さは入力と同じ。`new Set(result).size === result.length`。入力配列は変更されない。重複のない名前は元の位置にそのまま残る。

## UT-FNM-022 pad のゼロ埋め

- **ID**: UT-FNM-022
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
| 呼び出し | 期待 |
| --- | --- |
| `pad(0)` | `'00'` |
| `pad(5)` | `'05'` |
| `pad(12)` | `'12'`（桁数ちょうど） |
| `pad(123)` | `'123'`（超過しても切り捨てない） |
| `pad(6, 3)` | `'006'` |
| `pad(0, 3)` | `'000'` |
| `pad(999, 3)` | `'999'` |
| `pad(5, 1)` | `'5'` |

### 期待結果
上表のとおり。

## UT-FNM-023 formatClock

- **ID**: UT-FNM-023
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each、ローカル成分で構築した epoch ms）
`(3,4,5)` / `(0,0,0)` / `(23,59,59)` / `(15,30,12)`

### 期待結果
`'03:04:05'` / `'00:00:00'` / `'23:59:59'` / `'15:30:12'`。ミリ秒は表示に影響しない。
