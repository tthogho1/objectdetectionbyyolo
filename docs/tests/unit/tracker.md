# 単体テスト仕様書: tracker（`web/src/lib/tracker.ts`）

- 対象: `Tracker`（`update` / `prune` / `reset` / `size`）、アクティビティ図 ACT-01
- インプット: `docs/specs/detailed-design.md` 1-2 ACT-01、2-4「lib/tracker.ts」、5-1（`TRACK_IOU_THRESHOLD` = 0.3、`TRACK_MAX_MISSED` = 15）
- 実行手段: vitest（jsdom）

## 1. テスト方針

- `Tracker` は `iou`（detection.ts）にだけ依存する。実物の `iou` を使い、モックは使わない（`iou` は別仕様で検証済みの純粋関数）。
- ACT-01 の全分岐（候補ペア生成 / IoU 降順の貪欲割り当て / 割り当て済みスキップ / missed 加算 / missed 上限での削除 / 新規 track 作成）を最低 1 回通す。
- 「IoU がしきい値ちょうど」は浮動小数の誤差を避けるため、`new Tracker({ iouThreshold })` で 2 進で正確に表せる値（0.5, 0.25）を指定して検証する。既定値 0.3 については、0.3 を挟む前後の値（0.29 / 0.31）で境界の両側を確認する（UT-TRK-005 / 006）。
- 「missed 14/15」は `update([])` を繰り返す回数で作る。14 回で生存、15 回で削除。
- 戻り値は「新規出現した det」。観測できるのは戻り値と `size` だけなので、内部状態（bbox 更新・missedFrames）は後続の `update` の挙動で間接的に検証する。
- テスト名に ID（例: `UT-TRK-001`）を含める。各ケースで `new Tracker()` を作り直し、順序依存をなくす。

## 2. テストデータ方針

- すべてテスト内のリテラル。ファクトリ `det(label, bbox, confidence = 0.9)`。
- 基準ボックス: `A = [0, 0, 1, 1]`。部分ボックス `[0, 0, w, 1]` は A との IoU が `w`（交差 w、和集合 1）になる。
- 個人情報・外部ファイルは使わない。冪等。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| UT-TRK-001 | update | 正常値 | 初回の検出はすべて新規として返る |
| UT-TRK-002 | update | 正常値 | 同じ物体が次フレームも映れば新規にならない |
| UT-TRK-003 | update | 条件分岐 | ラベルが違えば同位置でも別物体 |
| UT-TRK-004 | update | 境界値 | IoU がしきい値ちょうど（0.5 指定）は同一物体 |
| UT-TRK-005 | update | 境界値 | 既定しきい値 0.3 のわずか下（0.29）は新規 |
| UT-TRK-006 | update | 境界値 | 既定しきい値 0.3 のわずか上（0.31）は同一物体 |
| UT-TRK-007 | update | 境界値 | IoU がしきい値のわずか下（0.5 指定で 0.49）は新規 |
| UT-TRK-008 | update | 境界値 | 連続未検出 14 回では track が残る |
| UT-TRK-009 | update | 境界値 | 連続未検出 15 回で track が消え再出現は新規 |
| UT-TRK-010 | update | 状態遷移 | 再検出で missed が 0 に戻る |
| UT-TRK-011 | update | 条件分岐 | 1 つの track に割り当てられる det は 1 つだけ |
| UT-TRK-012 | update | 条件分岐 | IoU が高い方の det が優先して割り当てられる |
| UT-TRK-013 | update | 組み合わせ | 複数 track・複数 det の対応付け |
| UT-TRK-014 | update | 繰り返し処理 | 空配列の update は何も返さず missed だけ進む |
| UT-TRK-015 | update | 状態遷移 | 移動する物体は直近 bbox に追従する |
| UT-TRK-016 | update | 出力の正確性 | 新規 det は入力順で返る |
| UT-TRK-017 | update | 出力の正確性 | 入力配列と det を変更しない |
| UT-TRK-018 | constructor | 正常値 | 既定値は iou 0.3 / maxMissed 15 |
| UT-TRK-019 | constructor | 境界値 | maxMissed を指定（3）した場合の削除タイミング |
| UT-TRK-020 | prune | 正常値 | 対象外クラスの track だけ消える |
| UT-TRK-021 | prune | 境界値 | 空集合なら全 track が消える |
| UT-TRK-022 | prune | 境界値 | すべて含む集合なら何も消えない |
| UT-TRK-023 | prune | 状態遷移 | prune で消えたクラスは再出現時に新規になる |
| UT-TRK-024 | reset | 状態遷移 | reset で全 track が消え同じ物体が新規になる |
| UT-TRK-025 | reset | 境界値 | track がない状態の reset / prune は何も起こさない |
| UT-TRK-026 | size | 出力の正確性 | size が track 数を反映する |

## UT-TRK-001 初回の検出はすべて新規として返る

- **ID**: UT-TRK-001
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`new Tracker()`（空）。

### 入力
`update([person@A, dog@[0,0,0.2,0.2]])`

### 期待結果
- 戻り値は入力と同じ 2 件（同一参照の det）。
- `size === 2`。

## UT-TRK-002 同じ物体が次フレームも映れば新規にならない

- **ID**: UT-TRK-002
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@A])` 済み。

### 入力
`update([person@A])`（同一位置）

### 期待結果
戻り値 `[]`、`size === 1`。

## UT-TRK-003 ラベルが違えば別物体

- **ID**: UT-TRK-003
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@A])` 済み。

### 入力
`update([dog@A])`（bbox は同じ、ラベルのみ異なる）

### 期待結果
戻り値は `dog` の 1 件。`size === 2`（person の track は missed=1 で残る）。

## UT-TRK-004 IoU がしきい値ちょうどなら同一物体（境界）

- **ID**: UT-TRK-004
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`new Tracker({ iouThreshold: 0.5 })`。`update([person@[0,0,1,1]])` 済み。

### 入力
`update([person@[0,0,0.5,1]])`（A との IoU = 0.5/1 = 0.5 ちょうど）

### 期待結果
戻り値 `[]`（`>=` なので割り当てられる）。`size === 1`。

## UT-TRK-005 既定しきい値 0.3 のわずか下は新規（境界）

- **ID**: UT-TRK-005
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`new Tracker()`（既定）。`update([person@[0,0,1,1]])` 済み。

### 入力
`update([person@[0,0,0.29,1]])`（IoU = 0.29）

### 期待結果
戻り値は入力の 1 件（新規）。`size === 2`。

## UT-TRK-006 既定しきい値 0.3 のわずか上は同一物体（境界）

- **ID**: UT-TRK-006
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
UT-TRK-005 と同じ。

### 入力
`update([person@[0,0,0.31,1]])`（IoU = 0.31）

### 期待結果
戻り値 `[]`。`size === 1`。

## UT-TRK-007 IoU がしきい値のわずか下は新規（境界）

- **ID**: UT-TRK-007
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`new Tracker({ iouThreshold: 0.5 })`。`update([person@[0,0,1,1]])` 済み。

### 入力
`update([person@[0,0,0.49,1]])`（IoU = 0.49）

### 期待結果
戻り値は 1 件（新規）。`size === 2`。

## UT-TRK-008 連続未検出 14 回では track が残る（境界）

- **ID**: UT-TRK-008
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`new Tracker()`。`update([person@A])` 済み。

### 入力
`update([])` を 14 回、その後 `update([person@A])`

### 期待結果
- 14 回目の `update([])` 後の `size === 1`。
- 最後の `update` の戻り値は `[]`（同じ物体として扱われ、新規にならない）。

## UT-TRK-009 連続未検出 15 回で track が消える（境界）

- **ID**: UT-TRK-009
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
UT-TRK-008 と同じ。

### 入力
`update([])` を 15 回、その後 `update([person@A])`

### 期待結果
- 14 回目までは `size === 1`、15 回目の `update([])` 後に `size === 0`（`missedFrames >= TRACK_MAX_MISSED` で削除）。
- 最後の `update` の戻り値は入力の 1 件（新規として再出現）。`size === 1`。

## UT-TRK-010 再検出で missed が 0 に戻る

- **ID**: UT-TRK-010
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@A])` 済み。

### 入力
`update([])` を 10 回 → `update([person@A])`（再検出）→ `update([])` を 14 回

### 期待結果
`size === 1`（再検出で missed が 0 に戻るため、その後の 14 回では消えない。戻らなければ合計 24 回で消えているはず）。

## UT-TRK-011 1 つの track に割り当てられる det は 1 つだけ

- **ID**: UT-TRK-011
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@[0,0,1,1]])` 済み。

### 入力
`update([person@[0,0,0.9,1], person@[0,0,0.8,1]])`（どちらも IoU >= 0.3）

### 期待結果
戻り値は 1 件で、IoU が低い方 `[0,0,0.8,1]` の det。`size === 2`。

## UT-TRK-012 IoU が高い方の det が優先される

- **ID**: UT-TRK-012
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@[0,0,1,1]])` 済み。

### 入力
入力順を変えて 2 通り:
(a) `update([person@[0,0,0.5,1], person@[0,0,0.9,1]])`
(b) `update([person@[0,0,0.9,1], person@[0,0,0.5,1]])`

### 期待結果
どちらも、IoU が低い `[0,0,0.5,1]` の det だけが戻り値になる（入力順に関係なく高 IoU が割り当てられる）。

## UT-TRK-013 複数 track・複数 det の対応付け

- **ID**: UT-TRK-013
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@[0,0,0.4,1], person@[0.6,0,1,1]])` 済み（`size === 2`）。

### 入力
`update([person@[0.62,0,1,1], person@[0.01,0,0.41,1], dog@[0.4,0,0.6,1]])`

### 期待結果
戻り値は `dog` の 1 件のみ（2 人の person は入力順が逆でも位置で対応付く）。`size === 3`。

## UT-TRK-014 空配列の update

- **ID**: UT-TRK-014
- **観点**: 繰り返し処理
- **実行手段**: vitest
- **理由**: -

### 入力
(a) 空の Tracker に `update([])`、(b) track がある状態で `update([])`

### 期待結果
(a) 戻り値 `[]`、`size === 0`。(b) 戻り値 `[]`、`size` は変わらない（missed が増えるだけ）。

## UT-TRK-015 移動する物体は直近の bbox に追従する

- **ID**: UT-TRK-015
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@[0,0,0.4,1]])` 済み。

### 入力
`[0.1,0,0.5,1]` → `[0.2,0,0.6,1]` → `[0.3,0,0.7,1]` → `[0.4,0,0.8,1]` → `[0.5,0,0.9,1]` と 1 フレームごとに 0.1 ずつ移動して `update`（隣接フレーム間の IoU は 0.6、最初の位置とは終点で重なり 0）

### 期待結果
すべての `update` が `[]` を返し、`size === 1`（最初の bbox ではなく直近の bbox と比較される）。

## UT-TRK-016 新規 det は入力順で返る

- **ID**: UT-TRK-016
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`update([cat@[0,0,0.1,0.1], dog@[0.5,0.5,0.6,0.6], bird@[0.8,0.8,0.9,0.9]])`

### 期待結果
戻り値のラベル順が `['cat', 'dog', 'bird']`。

## UT-TRK-017 入力を変更しない

- **ID**: UT-TRK-017
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
`Object.freeze` した det 配列（各 det も freeze）を `update` に渡す。

### 期待結果
例外が発生しない。入力配列の長さ・中身は呼び出し前後で同じ。

## UT-TRK-018 既定値

- **ID**: UT-TRK-018
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力
`new Tracker()` と、`opts` が `{}` の `new Tracker({})`

### 期待結果
どちらも UT-TRK-005/006（0.3）と UT-TRK-008/009（15）と同じ振る舞い（`TRACK_IOU_THRESHOLD`/`TRACK_MAX_MISSED` が既定として使われる）。

## UT-TRK-019 maxMissed を指定した場合

- **ID**: UT-TRK-019
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`new Tracker({ maxMissed: 3 })`。`update([person@A])` 済み。

### 入力
`update([])` を 2 回 → `size` 確認 → さらに 1 回 → `size` 確認

### 期待結果
2 回後 `size === 1`、3 回後 `size === 0`。

## UT-TRK-020 対象外クラスの track だけ消える

- **ID**: UT-TRK-020
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@[0,0,0.2,0.2], dog@[0.5,0.5,0.7,0.7]])` 済み（`size === 2`）。

### 入力
`prune(new Set(['person']))`

### 期待結果
`size === 1`。続けて `update([person@[0,0,0.2,0.2]])` は `[]`（person は残っている）。

## UT-TRK-021 空集合の prune

- **ID**: UT-TRK-021
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
2 件の track がある状態で `prune(new Set())`

### 期待結果
`size === 0`。

## UT-TRK-022 すべて含む集合の prune

- **ID**: UT-TRK-022
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
person / dog の track がある状態で `prune(new Set(['person', 'dog', 'cat']))`

### 期待結果
`size` は変わらない（2）。

## UT-TRK-023 prune したクラスの再出現は新規になる

- **ID**: UT-TRK-023
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([dog@A])` 済み → `prune(new Set(['person']))`（dog の track が消える）。

### 入力
`update([dog@A])`

### 期待結果
戻り値は入力の 1 件（新規）。

## UT-TRK-024 reset

- **ID**: UT-TRK-024
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 前提条件
`update([person@A])` 済み。

### 入力
`reset()` → `update([person@A])`

### 期待結果
`reset()` 直後 `size === 0`。続く `update` は入力の 1 件を返す（新規）。

## UT-TRK-025 track がない状態での reset / prune

- **ID**: UT-TRK-025
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
空の Tracker に `reset()`、`prune(new Set(['person']))`

### 期待結果
例外が発生せず `size === 0`。

## UT-TRK-026 size が track 数を反映する

- **ID**: UT-TRK-026
- **観点**: 出力の正確性
- **実行手段**: vitest
- **理由**: -

### 入力
初期 → `update` で 3 件追加 → 1 件が 15 回消失して削除 → `reset`

### 期待結果
`size` が順に 0 → 3 → 2 → 0。
