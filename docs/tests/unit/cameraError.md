# 単体テスト仕様書: cameraError（`web/src/lib/cameraError.ts`）

- 対象: `classifyCameraError(e)`（および実装由来の補助関数 `isCameraSupported()`）
- インプット: `docs/specs/detailed-design.md` 2-4「lib/cameraError.ts」、5-2 CameraErrorCode
- 実行手段: vitest（jsdom）

## 1. テスト方針

- `classifyCameraError` は例外オブジェクトの `name` だけを見る純粋関数。`getUserMedia` 自体は呼ばない。モック不要。
- 入力は `{ name: '...' }` のリテラル、`new DOMException(msg, name)`（jsdom で利用可）、`Error` に `name` を代入したものの 3 通りで、いずれも同じ分類になることを確認する。
- `isCameraSupported` は設計書の関数一覧にないが（設計書では呼び出し側で判定すると記載）、実装に存在し CAMERA_UNSUPPORTED の判定に使うため、補足ケースとして `vi.stubGlobal('navigator', ...)` で検証する。
- テスト名に ID（例: `UT-CAM-001`）を含める。

## 2. テストデータ方針

- 例外オブジェクトはテスト内のリテラル。メッセージは固定のダミー文字列。冪等。`vi.stubGlobal` は `afterEach` で `vi.unstubAllGlobals()` する。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| UT-CAM-001 | classifyCameraError | 正常値 | NotAllowedError / SecurityError は CAMERA_DENIED |
| UT-CAM-002 | classifyCameraError | 正常値 | NotFoundError / OverconstrainedError は CAMERA_NOT_FOUND |
| UT-CAM-003 | classifyCameraError | 正常値 | NotReadableError / AbortError は CAMERA_IN_USE |
| UT-CAM-004 | classifyCameraError | 条件分岐 | その他の name は CAMERA_UNKNOWN |
| UT-CAM-005 | classifyCameraError | 組み合わせ | 入力形式（DOMException・Error・リテラル）によらず同じ |
| UT-CAM-006 | classifyCameraError | NULL/None処理 | null / undefined は CAMERA_UNKNOWN |
| UT-CAM-007 | classifyCameraError | 異常値 | オブジェクト以外（文字列・数値・真偽値）は CAMERA_UNKNOWN |
| UT-CAM-008 | classifyCameraError | 異常値 | name がない・文字列でないオブジェクト |
| UT-CAM-009 | classifyCameraError | 境界値 | name は大文字小文字を区別する |
| UT-CAM-010 | isCameraSupported | 条件分岐 | mediaDevices / getUserMedia の有無で真偽が変わる |

## UT-CAM-001 権限拒否

- **ID**: UT-CAM-001
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`{ name: 'NotAllowedError' }`、`{ name: 'SecurityError' }`

### 期待結果
どちらも `'CAMERA_DENIED'`。

## UT-CAM-002 カメラなし・条件不一致

- **ID**: UT-CAM-002
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`{ name: 'NotFoundError' }`、`{ name: 'OverconstrainedError' }`

### 期待結果
どちらも `'CAMERA_NOT_FOUND'`。

## UT-CAM-003 使用中・中断

- **ID**: UT-CAM-003
- **観点**: 正常値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`{ name: 'NotReadableError' }`、`{ name: 'AbortError' }`

### 期待結果
どちらも `'CAMERA_IN_USE'`。

## UT-CAM-004 その他は CAMERA_UNKNOWN

- **ID**: UT-CAM-004
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`{ name: 'TypeError' }`、`{ name: 'NotSupportedError' }`、`{ name: 'InvalidStateError' }`、`{ name: '' }`、`new Error('x')`（name は `'Error'`）

### 期待結果
すべて `'CAMERA_UNKNOWN'`。

## UT-CAM-005 入力形式によらず同じ分類

- **ID**: UT-CAM-005
- **観点**: 組み合わせ
- **実行手段**: vitest
- **理由**: -

### 入力
`NotAllowedError` / `NotFoundError` / `NotReadableError` のそれぞれについて、(a) `new DOMException('m', name)`、(b) `Object.assign(new Error('m'), { name })`、(c) `{ name }`

### 期待結果
(a)(b)(c) の結果が同じで、それぞれ DENIED / NOT_FOUND / IN_USE。

## UT-CAM-006 null / undefined

- **ID**: UT-CAM-006
- **観点**: NULL/None処理
- **実行手段**: vitest
- **理由**: -

### 入力
`classifyCameraError(null)`、`classifyCameraError(undefined)`

### 期待結果
どちらも `'CAMERA_UNKNOWN'`。例外を投げない。

## UT-CAM-007 オブジェクト以外

- **ID**: UT-CAM-007
- **観点**: 異常値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`'NotAllowedError'`（文字列）、`42`、`true`、`NaN` の4種類（それぞれ別に入力する）

### 期待結果
すべて `'CAMERA_UNKNOWN'`（文字列そのものは name として扱わない）。

## UT-CAM-008 name がない・文字列でない

- **ID**: UT-CAM-008
- **観点**: 異常値
- **実行手段**: vitest
- **理由**: -

### 入力（it.each）
`{}`、`{ message: 'x' }`、`{ name: 123 }`、`{ name: null }`、`{ name: undefined }`、`[]`

### 期待結果
すべて `'CAMERA_UNKNOWN'`。例外を投げない。

## UT-CAM-009 name は大文字小文字を区別する

- **ID**: UT-CAM-009
- **観点**: 境界値
- **実行手段**: vitest
- **理由**: -

### 入力
`{ name: 'notallowederror' }`、`{ name: 'NOTALLOWEDERROR' }`、`{ name: ' NotAllowedError' }`（前に空白）

### 期待結果
すべて `'CAMERA_UNKNOWN'`（完全一致のみ）。

## UT-CAM-010 isCameraSupported（補足・実装由来）

- **ID**: UT-CAM-010
- **観点**: 条件分岐
- **実行手段**: vitest
- **理由**: -

### 前提条件
`vi.stubGlobal('navigator', ...)` でそれぞれ差し替える。

### 入力（it.each）
| navigator | 期待 |
| --- | --- |
| `{}`（mediaDevices なし。非セキュアコンテキスト相当） | `false` |
| `{ mediaDevices: {} }` | `false` |
| `{ mediaDevices: { getUserMedia: 'x' } }`（関数でない） | `false` |
| `{ mediaDevices: { getUserMedia: () => {} } }` | `true` |

### 期待結果
上表のとおり。`false` の場合が設計書 5-2 の CAMERA_UNSUPPORTED の判定条件に当たる。
