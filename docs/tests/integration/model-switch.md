# 結合テスト仕様書: モデル切り替え

- 対象: `App` × `ModelSelector` × `useDetectorWorker` × `CameraMode` / `ImageDetector`
- インプット: `docs/specs/basic-design.md` 2-3・3-1、`docs/specs/detailed-design.md` SEQ-01、`docs/specs/requirements-definition.md` F-12・4-3 (5)
- 実行手段: vitest（`web/tests/integration/modelSwitch.test.tsx`）

## 1. テスト方針

- Worker はフェイクに差し替え、送信メッセージと画面表示で確認する。推論そのものは `docs/tests/unit/yolo.md` で確認する。
- 画像と検出枠の画素単位の位置合わせは jsdom では測れないため、枠が画像と同じ要素の中にあることだけを確認する。

## 2. テストデータ方針

- 検出結果は `tests/integration/helpers.tsx` のファクトリで作る。

## 3. テストケース一覧

| ID | 対象 | 観点 | 概要 |
| --- | --- | --- | --- |
| IT-MODEL-001 | App、ModelSelector | 初期状態 | 初期値は YOLO11n で、両モデルを選べる |
| IT-MODEL-002 | useDetectorWorker、useFrameLoop | 状態遷移 | カメラ: Worker が作り直され、準備前に検出を送らない |
| IT-MODEL-003 | CameraMode、Tracker | 複数機能連携 | カメラ: 追跡だけがリセットされる |
| IT-MODEL-004 | App、ModelSelector | 表示 | 推論時間を表示し、切り替えで消す |
| IT-MODEL-005 | ImageDetector | 非同期 | 画像: 切り替え後に同じ画像を1回だけ再検出する |
| IT-MODEL-006 | useDetectorWorker | 障害時の挙動 | 読み込みに失敗しても、別のモデルで復帰する |
| IT-MODEL-007 | ImageDetector | 非同期 | 画像: モデル読み込み中に画像の準備ができたら、ready の後に1回だけ検出する |
| IT-MODEL-008 | ImageDetector、App | 障害時の挙動 | 画像: 開けない画像を選ぶと前の結果を消し、切り替えても再検出しない |
| IT-MODEL-009 | ImageDetector、useDetectorWorker | 障害時の挙動 | 画像: 検出失敗が続いても、モデルの読み込み失敗とは扱わない |
| IT-MODEL-010 | ImageDetector | 非同期 | 画像: 検出中に別の画像を選ぶと、前の画像の結果とエラーを無視する |

## 4. テストケース詳細

### IT-MODEL-001: 初期値は YOLO11n で、両モデルを選べる

- 対象: App、ModelSelector
- 観点: 初期状態
- 前提: なし
- 手順: App を表示する
- 期待結果:
  - YOLO11n が選択され、選択肢は YOLOv8n と YOLO11n
  - Worker に YOLO11n のパスと種類が送られる

### IT-MODEL-002: カメラ: Worker が作り直され、準備前に検出を送らない

- 対象: useDetectorWorker、useFrameLoop
- 観点: 状態遷移
- 前提: カメラモードで検出中
- 手順: モデルを切り替え、`ready` の前後でフレームを進める
- 期待結果:
  - 前の Worker が終了する
  - 新しい Worker に `init` だけが送られ、`ready` の後に `detect` が送られる

### IT-MODEL-003: カメラ: 追跡だけがリセットされる

- 対象: CameraMode、Tracker
- 観点: 複数機能連携
- 前提: 自動クロップ ON、ギャラリー 1 件
- 手順: モデルを切り替え、同じ物体を検出する
- 期待結果:
  - 切り替え直後もギャラリーは 1 件のまま
  - 自動クロップが続き、2 件になる

### IT-MODEL-004: 推論時間を表示し、切り替えで消す

- 対象: App、ModelSelector
- 観点: 表示
- 前提: カメラモード
- 手順: 推論時間 123.4 ms の応答を返し、モデルを切り替える
- 期待結果:
  - 「Inference: 123 ms」と表示される
  - 切り替え後は「Inference: –」になる

### IT-MODEL-005: 画像: 切り替え後に同じ画像を1回だけ再検出する

- 対象: ImageDetector
- 観点: 非同期
- 前提: 画像を検出済み
- 手順: モデルを切り替え、`ready` を返す
- 期待結果:
  - 検出枠が画像と同じ要素の中に描かれる
  - 切り替え直後に前の結果が消える
  - `ready` の後に `detect` が1回だけ送られ、結果が更新される

### IT-MODEL-006: 読み込みに失敗しても、別のモデルで復帰する

- 対象: useDetectorWorker
- 観点: 障害時の挙動
- 前提: 画像モード
- 手順: 初期化エラーを返し、別のモデルを選んで `ready` を返す
- 期待結果:
  - エラー（MSG-E01）が表示される
  - 切り替えるとエラーが消え、ファイルを選べる

### IT-MODEL-007: 画像: モデル読み込み中に画像の準備ができたら、ready の後に1回だけ検出する

- 対象: ImageDetector
- 観点: 非同期
- 前提: 画像モード
- 手順: ファイルを選び、モデルを切り替え、画像の読み込み完了、`ready` の順に起こす
- 期待結果:
  - `ready` までは `detect` が送られない
  - `ready` の後に1回だけ送られる

### IT-MODEL-008: 画像: 開けない画像を選ぶと前の結果を消し、切り替えても再検出しない

- 対象: ImageDetector、App
- 観点: 障害時の挙動
- 前提: 画像を検出済み
- 手順: 開けない画像を選び、モデルを切り替える
- 期待結果:
  - MSG-E07 が表示され、前の結果が消える
  - 切り替え後も `detect` が送られない

### IT-MODEL-009: 画像: 検出失敗が続いても、モデルの読み込み失敗とは扱わない

- 対象: ImageDetector、useDetectorWorker
- 観点: 障害時の挙動
- 前提: 画像モード
- 手順: 画像を選び直しながら、検出エラーを `DETECT_ERROR_LIMIT` + 1 回返す
- 期待結果:
  - MSG-E07 だけが表示され、MSG-E01 は出ない
  - ファイルを選べる

### IT-MODEL-010: 画像: 検出中に別の画像を選ぶと、前の画像の結果とエラーを無視する

- 対象: ImageDetector
- 観点: 非同期
- 前提: 画像 A の検出中
- 手順: 画像 B を選び、A の結果、A のエラー、B の結果の順に返す
- 期待結果:
  - A の結果とエラーは表示されず、「Detecting…」のまま
  - B の結果だけが表示される
