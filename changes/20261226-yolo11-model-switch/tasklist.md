# タスクリスト: YOLO11n の追加とモデル切り替え

作成日: 2026-12-26  
ステータス: 完了

## 機能概要

YOLOv8n に加えて YOLO11n を Rust/WASM に実装し、画面のドロップダウンで切り替えられるようにする。推論時間も表示し、利用者の端末で両モデルを比較できるようにする。実装の前に、両モデルで共有する処理を整理する。

## 受け入れ条件

- YOLOv8n の検出結果が変更前と変わらない（例外: SPPF のプーリング境界の不具合を修正し、Ultralytics の出力に一致させた）
- YOLO11n の出力が Ultralytics の出力と一致する（許容誤差内）
- Live Camera / Upload Image の両方でモデルを切り替えられる。既定は YOLO11n
- 切り替え後に、前のモデルの検出枠・追跡が残らない
- `cargo test`、`npm run build`、`npm test` が通る

## タスク

### グループ1: Rust の整理
- [x] T1: `yolo.rs` を `yolo/`（blocks / head / image_ops / v8）に分割し、BN の畳み込みへの統合と後処理の効率化を行う

### グループ2: YOLO11n（T1 完了後）
- [x] T2: `scripts/convert_yolo11.py` と `web/public/yolo11n.safetensors`
- [x] T3: `yolo/v11.rs`、深さ方向畳み込み、`Model` による切り替え、`init(modelPath, modelType)`

### グループ3: Web（T3 完了後）
- [x] T4: `MODELS` / `ModelId`、Worker、`useDetectorWorker` の対応
- [x] T5: `ModelSelector`、推論時間の表示、`ImageDetector` の Worker 処理の共通化

### グループ4: 確認
- [x] T6: 自動テストの追加と実行
- [x] T7: 実ブラウザでの動作確認と速度比較
- [x] T8: README・CLAUDE.md の更新
- [x] T9: 設計書（`docs/specs/`）・テスト仕様書（`docs/tests/`）の更新
- [x] T10: 初期モデルを YOLO11n に変更
- [x] T11: Upload Image の検出枠の位置ずれを修正
- [x] T12: 4観点のコードレビュー（致命的・高・中・低の指摘に対応）
