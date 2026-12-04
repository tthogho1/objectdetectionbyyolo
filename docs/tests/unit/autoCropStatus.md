# 単体テスト仕様書: autoCropStatus（`web/src/lib/autoCropStatus.ts`）

- 対象: `deriveAutoCropStatus({ workerStatus, cameraFailed, limitReached, enabled })`
- インプット: `docs/specs/detailed-design.md` 5-2「AutoCropStatus」（上から順に評価: error > loading > limit > running > stopped）、2-4 CameraMode
- 実行手段: vitest（jsdom）

## 1. テスト方針

- 4 入力（workerStatus: 3 値、他 3 つは真偽値）の純粋関数。モック不要。
- 優先順位が設計の核なので、(1) 各状態に到達する最小ケース、(2) 上位状態が下位状態を打ち消すケース、(3) 全 24 通りの網羅テーブルの 3 層で確認する。
- テスト名に ID（例: `UT-AST-001`）を含める。

## 2. テストデータ方針

- 入力はテスト内のリテラルオブジェクト。冪等。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| UT-AST-001 | deriveAutoCropStatus | 条件分岐 | workerStatus=error は error |
| UT-AST-002 | deriveAutoCropStatus | 条件分岐 | cameraFailed=true は error |
| UT-AST-003 | deriveAutoCropStatus | 条件分岐 | workerStatus=loading は loading |
| UT-AST-004 | deriveAutoCropStatus | 条件分岐 | limitReached=true は limit |
| UT-AST-005 | deriveAutoCropStatus | 条件分岐 | enabled=true は running |
| UT-AST-006 | deriveAutoCropStatus | 条件分岐 | すべて偽（ready・停止）は stopped |
| UT-AST-007 | deriveAutoCropStatus | 組み合わせ | error は loading / limit / running に優先 |
| UT-AST-008 | deriveAutoCropStatus | 組み合わせ | loading は limit / running に優先 |
| UT-AST-009 | deriveAutoCropStatus | 組み合わせ | limit は running に優先 |
| UT-AST-010 | deriveAutoCropStatus | 組み合わせ | 全 24 通りの網羅 |
| UT-AST-011 | deriveAutoCropStatus | 状態遷移 | カメラ障害と上限が同時でも error（limit にならない） |

## UT-AST-001 Worker エラーは error

- **ID**: UT-AST-001
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'error', cameraFailed: false, limitReached: false, enabled: false }`

### 期待結果
`'error'`

## UT-AST-002 カメラ障害は error

- **ID**: UT-AST-002
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'ready', cameraFailed: true, limitReached: false, enabled: false }`

### 期待結果
`'error'`

## UT-AST-003 モデル読み込み中は loading

- **ID**: UT-AST-003
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'loading', cameraFailed: false, limitReached: false, enabled: false }`

### 期待結果
`'loading'`

## UT-AST-004 上限到達は limit

- **ID**: UT-AST-004
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'ready', cameraFailed: false, limitReached: true, enabled: false }`

### 期待結果
`'limit'`

## UT-AST-005 収集中は running

- **ID**: UT-AST-005
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'ready', cameraFailed: false, limitReached: false, enabled: true }`

### 期待結果
`'running'`

## UT-AST-006 停止中は stopped

- **ID**: UT-AST-006
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'ready', cameraFailed: false, limitReached: false, enabled: false }`

### 期待結果
`'stopped'`

## UT-AST-007 error の優先

- **ID**: UT-AST-007
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
| workerStatus | cameraFailed | limitReached | enabled |
| --- | --- | --- | --- |
| error | true | true | true |
| error | false | true | true |
| error | false | false | true |
| loading | true | true | true |
| ready | true | true | true |
| ready | true | false | true |

### 期待結果
すべて `'error'`。

## UT-AST-008 loading の優先

- **ID**: UT-AST-008
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`workerStatus: 'loading'`, `cameraFailed: false` で `(limitReached, enabled)` = `(true, true)` / `(true, false)` / `(false, true)`

### 期待結果
すべて `'loading'`。

## UT-AST-009 limit の優先

- **ID**: UT-AST-009
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力
`{ workerStatus: 'ready', cameraFailed: false, limitReached: true, enabled: true }`

### 期待結果
`'limit'`（`enabled` が true でも running にならない）。

## UT-AST-010 全 24 通りの網羅

- **ID**: UT-AST-010
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力
`workerStatus ∈ {loading, ready, error}` × `cameraFailed ∈ {false, true}` × `limitReached ∈ {false, true}` × `enabled ∈ {false, true}` の全 24 通りを、テスト内で独立に書いた期待値関数（5-2 の表から直接書き起こす。実装のコピーにしない）と比較する。

### 期待結果
| 条件（上から順に評価） | 結果 | 該当数 |
| --- | --- | --- |
| workerStatus=error、または cameraFailed=true | error | 16 通り（workerStatus=error の 8 通り ＋ loading/ready で cameraFailed=true の 8 通り） |
| 上記以外で workerStatus=loading | loading | 4 通り |
| 上記以外で limitReached=true（ready のみ） | limit | 2 通り（enabled の真偽） |
| 上記以外で enabled=true | running | 1 通り |
| 上記以外 | stopped | 1 通り |

合計 24 通り。5 種類の結果がすべて少なくとも 1 回ずつ出現することも確認する。

## UT-AST-011 カメラ障害と上限が同時

- **ID**: UT-AST-011
- **観点**: 状態遷移
- **実行手段**: vitest
- **理由**: -

### 概要
上限到達後にカメラが切れた場合（`limitNotice` が true のままカメラ障害が発生）の表示状態を確認する。

### 入力
`{ workerStatus: 'ready', cameraFailed: true, limitReached: true, enabled: false }`

### 期待結果
`'error'`（error が limit より優先）。同じ入力から `cameraFailed` を false に戻すと `'limit'` になる。
