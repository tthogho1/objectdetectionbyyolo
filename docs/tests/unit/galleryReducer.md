# 単体テスト仕様書: galleryReducer（`web/src/hooks/useGallery.ts`）

- 対象: `galleryReducer(state, action)`（`add` / `remove` / `clear`）
- インプット: `docs/specs/detailed-design.md` 2-4「hooks/useGallery.ts」、4-2 不変条件（`items.length ≤ GALLERY_LIMIT`、`id` は一意）、5-1（`GALLERY_LIMIT` = 200）
- 実行手段: vitest（jsdom）

## 1. テスト方針

- 対象は純粋関数 `galleryReducer` のみ。React のフック `useGallery`（Object URL の解放・アンマウント後の `add` 拒否・`count()` の同期性）は副作用を含むため、本仕様の対象外（結合テスト `CropGallery` / `CameraMode` + ギャラリーで検証）。
- 上限の判定は reducer だけで行う（設計書 2-4）ため、上限 199/200 の境界値を reducer で直接確認する。
- 「上限で state が変わらない」は、`useGallery.add` が参照の同一性（`next === state`）で拒否を判定する仕様なので、`toBe(state)`（同一参照）で確認する。
- 入力 state は `Object.freeze` し、変更されないこと（不変性）を確認する。
- テスト名に ID（例: `UT-GAL-001`）を含める。

## 2. テストデータ方針

- `GalleryItem` はファクトリ `item(id)` で作る（`blob: new Blob()`、`objectUrl: 'blob:test/' + id`、`label: 'person'`、`confidence: 0.9`、`capturedAt: 0`、`fileName: id + '.jpg'`、`width: 10`、`height: 10`）。
- N 件の state は `Array.from({ length: N }, (_, i) => item('i' + i))`。
- 各ケースで state を作り直す。冪等。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| UT-GAL-001 | add | 正常値 | 空の state に追加すると 1 件になる |
| UT-GAL-002 | add | 出力の正確性 | 先頭に追加される（新しい順） |
| UT-GAL-003 | add | 境界値 | 件数 199・上限 200 では追加できて 200 件になる |
| UT-GAL-004 | add | 境界値 | 件数 200・上限 200 では state が変わらない（同一参照） |
| UT-GAL-005 | add | 境界値 | 件数が上限を超えている場合（201）も変わらない |
| UT-GAL-006 | add | 境界値 | 小さい上限（1・0）の動作 |
| UT-GAL-007 | add | 状態遷移 | 上限到達後に remove すると再び add できる |
| UT-GAL-008 | add | 出力の正確性 | 入力 state を変更しない |
| UT-GAL-009 | add | 出力の正確性 | 既定の上限値 GALLERY_LIMIT が 200 である |
| UT-GAL-010 | remove | 正常値 | id 指定で 1 件削除 |
| UT-GAL-011 | remove | 出力の正確性 | 残りの順序が保たれる |
| UT-GAL-012 | remove | 境界値 | 先頭・末尾・唯一の要素の削除 |
| UT-GAL-013 | remove | 異常値 | 存在しない id では内容が変わらない |
| UT-GAL-014 | remove | 繰り返し処理 | 空の state に対する remove |
| UT-GAL-015 | remove | 冪等性 | 同じ id を 2 回 remove しても結果は同じ |
| UT-GAL-016 | remove | 出力の正確性 | 入力 state を変更しない |
| UT-GAL-017 | clear | 正常値 | 全件が消える |
| UT-GAL-018 | clear | 境界値 | 空の state と 200 件の state |
| UT-GAL-019 | clear | 冪等性 | clear を繰り返しても空のまま・入力 state を変更しない |
| UT-GAL-020 | 全体 | 状態遷移 | add → remove → clear の一連の遷移で不変条件が保たれる |

## UT-GAL-001 空の state に追加

- **ID**: UT-GAL-001
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`galleryReducer([], { type: 'add', item: item('a'), limit: 200 })`

### 期待結果
長さ 1 の配列で、要素が `item('a')`（同一参照）。

## UT-GAL-002 先頭に追加される

- **ID**: UT-GAL-002
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
state `[b, a]` に `c` を add（limit 200）

### 期待結果
id の並びが `['c', 'b', 'a']`（末尾ではなく先頭に追加される）。

## UT-GAL-003 件数 199・上限 200 で追加できる（境界）

- **ID**: UT-GAL-003
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
199 件の state に `add`（limit 200）

### 期待結果
結果の長さが 200。先頭が追加した item。元の 199 件がその後ろに順序どおり並ぶ。

## UT-GAL-004 件数 200・上限 200 で追加されない（境界）

- **ID**: UT-GAL-004
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
200 件の state に `add`（limit 200）

### 期待結果
戻り値が入力 state と同一参照（`toBe(state)`）。長さ 200 のまま。追加しようとした item は含まれない。

## UT-GAL-005 上限を超えた state（201 件）

- **ID**: UT-GAL-005
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
201 件の state に `add`（limit 200）

### 期待結果
同一参照で返る（`state.length >= limit`）。件数は 201 のまま（reducer は縮めない）。

## UT-GAL-006 小さい上限

- **ID**: UT-GAL-006
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
| state 件数 | limit | 期待 |
| --- | --- | --- |
| 0 | 1 | 追加される（1 件） |
| 1 | 1 | 同一参照で変更なし |
| 0 | 0 | 同一参照で変更なし（空の state がそのまま返る） |

### 期待結果
上表のとおり。

## UT-GAL-007 上限到達後でも remove で再び追加できる

- **ID**: UT-GAL-007
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 入力
200 件 → `remove`（任意の 1 件）→ `add`（limit 200）

### 期待結果
remove 後 199 件、add 後 200 件。追加した item が先頭。

## UT-GAL-008 add は入力 state を変更しない

- **ID**: UT-GAL-008
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`Object.freeze` した 3 件の state に `add`

### 期待結果
例外が発生しない。戻り値は別の配列（`not.toBe(state)`）。元の state の長さ・内容は 3 件のまま。

## UT-GAL-009 GALLERY_LIMIT が 200

- **ID**: UT-GAL-009
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`import { GALLERY_LIMIT } from '../constants'`

### 期待結果
`GALLERY_LIMIT === 200`（設計書 5-1 と一致。UT-GAL-003/004 の 199/200 は GALLERY_LIMIT を使って書き、定数が変わっても境界がずれないようにする）。

## UT-GAL-010 id 指定で 1 件削除

- **ID**: UT-GAL-010
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`[c, b, a]` に `{ type: 'remove', id: 'b' }`

### 期待結果
長さ 2、`b` が含まれない。

## UT-GAL-011 残りの順序が保たれる

- **ID**: UT-GAL-011
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`[e, d, c, b, a]` から `c` を remove

### 期待結果
id の並びが `['e', 'd', 'b', 'a']`。

## UT-GAL-012 先頭・末尾・唯一の要素

- **ID**: UT-GAL-012
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
| state | remove id | 期待 |
| --- | --- | --- |
| `[c, b, a]` | `c`（先頭） | `[b, a]` |
| `[c, b, a]` | `a`（末尾） | `[c, b]` |
| `[a]` | `a` | `[]` |

### 期待結果
上表のとおり。

## UT-GAL-013 存在しない id

- **ID**: UT-GAL-013
- **観点**: 異常値
- **実行手段**: vitest
- **理由**: -

### 入力
`[b, a]` に `{ type: 'remove', id: 'zzz' }`、`id: ''`

### 期待結果
例外なし。内容は `[b, a]` のまま（`toEqual`）。

## UT-GAL-014 空の state に remove

- **ID**: UT-GAL-014
- **観点**: 繰り返し処理
- **実行手段**: vitest
- **理由**: -

### 入力
`galleryReducer([], { type: 'remove', id: 'a' })`

### 期待結果
`[]`

## UT-GAL-015 同じ id を 2 回 remove

- **ID**: UT-GAL-015
- **観点**: 冪等性
- **実行手段**: vitest
- **理由**: -

### 入力
`[c, b, a]` に `remove b` を 2 回連続で適用

### 期待結果
1 回目と 2 回目の結果が内容として等しく `[c, a]`。

## UT-GAL-016 remove は入力 state を変更しない

- **ID**: UT-GAL-016
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`Object.freeze` した `[c, b, a]` に `remove b`

### 期待結果
例外なし。元の state は 3 件のまま。

## UT-GAL-017 clear

- **ID**: UT-GAL-017
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
3 件の state に `{ type: 'clear' }`

### 期待結果
`[]`。元の state は 3 件のまま。

## UT-GAL-018 空と 200 件の clear

- **ID**: UT-GAL-018
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
空の state、200 件の state それぞれに `clear`

### 期待結果
どちらも `[]`（長さ 0）。

## UT-GAL-019 clear の冪等性

- **ID**: UT-GAL-019
- **観点**: 冪等性
- **実行手段**: vitest
- **理由**: -

### 入力
`Object.freeze` した 3 件の state に `clear` を 2 回連続で適用

### 期待結果
例外なし。結果は常に `[]`。元の state は変更されない。

## UT-GAL-020 一連の遷移で不変条件が保たれる

- **ID**: UT-GAL-020
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 入力
空 → `add` を 205 回（id は一意、limit 200）→ `remove` を 5 件 → `add` を 3 件 → `clear` → `add` 1 件

### 期待結果
各段階の件数が 200（205 回目までで 200 で止まる）→ 195 → 198 → 0 → 1。いずれの時点でも件数が 200 を超えず、id に重複がない。205 回の add のうち 200 件目までのみ反映され、201〜205 件目の item は含まれない。
