# タスクリスト: カメラ検出オブジェクトの自動クロップ機能

作成日: 2026-12-05  
ステータス: 完了

## 機能概要

Live Camera モードで、利用者が選んだ COCO クラス（複数可）の物体が**新しく現れるたびに**、元解像度のフレームから自動で切り抜いてギャラリーに集める。ギャラリーでは削除・個別ダウンロード・ZIP 一括ダウンロードができる。あわせて、信頼度しきい値の調整、前面/背面カメラの切り替え、離脱警告、上限管理、FPS 表示、プライバシー表示、本番のセキュリティヘッダーを実装する。Rust/WASM は変更しない。

範囲: 要件 F-01〜F-11 と O-06（設計どおり全部）

## 受け入れ条件

- `npm run build`（tsc の型検査 + vite build）が通る
- `npm test`（vitest）の単体テストが通る
- ローカル（`npm run dev`）で、カメラ → クラス選択 → 自動クロップ開始 → 新しく現れた物体がギャラリーに追加 → 個別DL / ZIP DL / 削除、の一連が動く
- 既存の Upload Image モードが今までどおり動く
- HF Space 上・実機スマホでの確認は別工程とする

## タスク

### グループ1: 土台（並行実行可能）
- [x] T1: 依存とスクリプトの追加（`web/package.json`: fflate、vitest、jsdom、Testing Library、@playwright/test、`test` / `test:e2e` スクリプト）、`vitest.config.ts` の作成
- [x] T2: `web/public/serve.json` の追加（FILE-04 のヘッダー）
- [x] T3: `web/src/types.ts` の拡張（Bbox、WorkerRequest / WorkerResponse、GalleryItem、PendingFrame、各種ステータス型）
- [x] T4: `web/src/constants.ts`（5-1）と `web/src/messages.ts`（5-3）の作成
- [x] T5: `web/src/lib/cocoClasses.ts`（`yolo.rs` と同じ順序・表記）と `web/src/lib/logger.ts` の作成

### グループ2: Worker（T3 完了後）
- [x] T6: `web/src/worker.ts` の変更（frameId の受け渡し、`error` 応答、未初期化時の応答）
- [x] T7: `web/src/ImageDetector.tsx` の軽微な変更（`error` 受信で busy 解除・エラー表示）

### グループ3: 純粋関数（T3, T4 完了後・並行実行可能）
- [x] T8: `web/src/lib/detection.ts`（clampBbox / iou / filterTargets / toPixelRect / inferenceSize）
- [x] T9: `web/src/lib/tracker.ts`（Tracker: update / prune / reset）（T8 完了後）
- [x] T10: `web/src/lib/fileName.ts`（formatTimestamp / buildFileName / buildZipName / dedupeFileNames）
- [x] T11: `web/src/lib/zip.ts`（buildZip）（T10 完了後）
- [x] T12: `web/src/lib/crop.ts`、`web/src/lib/download.ts`、`web/src/lib/cameraError.ts`

### グループ4: フック（T6, T8 完了後）
- [x] T13: `web/src/hooks/useDetectorWorker.ts`
- [x] T14: `web/src/hooks/useCameraStream.ts`
- [x] T15: `web/src/hooks/useFrameLoop.ts`（T13 完了後）
- [x] T16: `web/src/hooks/useGallery.ts`（galleryReducer を含む）と `web/src/hooks/useBeforeUnload.ts`

### グループ5: 画面部品（T13〜T16 完了後）
- [x] T17: `components/BoundingBoxOverlay.tsx`（App.tsx から移動・強調表示）、`components/StatusBanner.tsx`、`components/CameraView.tsx`
- [x] T18: `components/ClassSelector.tsx`、`components/AutoCropPanel.tsx`
- [x] T19: `components/GalleryCard.tsx`、`components/CropGallery.tsx`
- [x] T20: `components/CameraMode.tsx`（フックの組み合わせ・handleResult・canStart・上限処理）

### グループ6: 統合（T20 完了後）
- [x] T21: `web/src/App.tsx` の変更（CameraMode への差し替え、プライバシー表示、DLG-03）と `web/src/Camera.tsx` の削除
- [x] T22: `web/src/App.css` のレイアウト追加（camera-layout、縦横比、ギャラリー、パネル、バナー）

### グループ7: 確認（T21, T22 完了後）
- [x] T23: lib と galleryReducer の最低限の単体テスト（vitest）を書いて実行する（正式なテスト仕様書はフェーズ6で作る）
- [x] T24: `npm run build` と `npm test` を通し、ローカルで動作確認する（カメラ実機の確認は利用者に依頼）

## 実施結果

- `npm run build` 成功、`npm test` 42 件成功
- Chromium の偽カメラで確認済み：検出 → 元解像度の切り抜き → ギャラリー → 個別DL / ZIP DL → 削除 → DLG-03
- コードレビュー（4観点並列）：1周目で承認（致命的・高 0 件）。中・低のうち軽微な6件を修正済み
- テスト仕様書：単体 137 件・結合 54 件・総合 62 件（`docs/tests/`）
- vitest（単体 + 結合の vitest ケース）：282 テストすべて成功（2周目）。1周目で実装バグ 3 件（`useCameraStream`：取得待ち中の切替、非対応時のログ、アンマウント時の srcObject 解除）を検出し、仕様に合わせて修正。ZIP テストのデータ不備 9 件は仕様書のサンプル値とテストを修正

## 残課題

- [ ] 実カメラ・実物でのローカル確認（利用者）
- [ ] HF Space 上の確認（iframe 内のカメラ権限と `Permissions-Policy` / COEP の影響、詳細設計 4-1）、実機スマホ（iOS Safari / Android Chrome）
- [ ] `npm audit` の警告への対応（既存の vite・vite-plugin-top-level-await・開発用依存。リリース前）
- [ ] CSP ヘッダーの追加（`'wasm-unsafe-eval'`・`blob:` が必要。HF Space で動作確認しながら行う）
- [ ] `CameraMode.handleResult` の分割（`useAutoCrop` など。結合テストは作成済み）
- [ ] playwright のテスト 59 件（結合 9・総合 50）：テスト用の偽カメラ動画（y4m）の用意と `npx playwright install chromium` の後に実行
- [ ] 手動テスト 14 件（実機スマホ・iOS Safari・HF Space・性能実測など）
- [ ] 静止画モードの Worker 処理を `useDetectorWorker` に共通化する
- [ ] ZIP 作成の非同期化（実測で UI の停止が問題になった場合）
- [ ] favicon がない（コンソールに 404 が出る。既存）

## 参照ドキュメント
- 要件定義: `docs/specs/requirements-definition.md`
- 基本設計: `docs/specs/basic-design.md`
- 詳細設計: `docs/specs/detailed-design.md`
