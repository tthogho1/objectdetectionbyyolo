# 基本設計書：カメラ検出オブジェクトの自動クロップ機能

- 作成日: 2026-12-04
- 対象: objectdetectionbyyolo（YOLOv8n / YOLO11n × Rust/Candle → WebAssembly × React）
- 入力資料: `docs/specs/requirements-definition.md`（承認済み）
- ステータス: 承認済み（2026-12-04）
- 更新: 2026-12-05 実装結果を反映（`changes/20261205-auto-crop/`）
- 更新: 2026-12-26 YOLO11n の追加とモデル切り替えを反映（`changes/20261226-yolo11-model-switch/`）

---

## 0. システム概要

既存の「ブラウザ内リアルタイム物体検出アプリ」の Live Camera モードに、**指定クラスの自動クロップ・ギャラリー・ダウンロード**を追加する。

- 推論は今までどおり Web Worker 上の Rust/WASM（YOLO11n / YOLOv8n）で行う。自動クロップの追加では Rust/WASM の推論処理は変更していない。モデル切り替え（F-12）で推論部を分割し、YOLO11n を追加した
- 追加する処理（対象クラスの絞り込み・しきい値判定・新規出現の判定・切り抜き・JPEG 化・ZIP 作成・ダウンロード）は、すべて**メインスレッドの TypeScript**で実装する
- サーバーは静的ファイルを配信するだけ。画像は一切サーバーへ送らない

### 0-1. 設計方針

| 方針 | 内容 | 根拠（要件） |
| --- | --- | --- |
| 自動クロップでは Rust/WASM の推論処理を変更しない | しきい値の絞り込みは TS 側で行う。Rust 側の conf 0.25 はそのまま「下限」として使う（UI のしきい値の下限も 0.25） | F-04、変更範囲の最小化 |
| 判定ロジックは純粋関数にする | トラッキング・ファイル名生成・座標変換は React に依存しない関数にし、vitest で単体テストできるようにする | テスト方針（1-5） |
| 同じフレームから切り抜く | 推論に送るフレームと同時に、元解像度の `ImageBitmap` を保持し、検出結果と `frameId` で対応付ける | 4-3 (2) |
| 画像はメモリだけに持つ | クロップ画像は `Blob`（JPEG）で持ち、ストレージには書かない | 4-4、5-3-2 |
| ライブラリは同一オリジンから配信する | fflate を npm からバンドルする。CDN は使わない | 5-3-2 |

---

## 1. アーキテクチャ設計

### 1-1. システム構成

```mermaid
graph TB
  subgraph Host[HF Space / Docker :7860（静的配信のみ）]
    Static[React ビルド成果物<br/>index.html / JS（fflate 同梱）/ CSS]
    Wasm[WASM モジュール<br/>yolo_wasm_bg.wasm]
    Model[モデル重み<br/>yolo11n.safetensors 約5.3MB（初期値）<br/>yolov8n.safetensors 約6.4MB]
  end

  subgraph Browser[利用者のブラウザ]
    subgraph MainThread[メインスレッド（React）]
      CamCtl[カメラ制御<br/>getUserMedia / 前面・背面切替]
      Loop[フレームループ<br/>推論用縮小 + 元解像度 ImageBitmap 保持]
      AutoCrop[自動クロップ<br/>クラス・しきい値フィルタ → トラッカー → 切り抜き]
      Gallery[ギャラリー<br/>Blob + Object URL]
      Zip[ZIP 作成（fflate）/ ダウンロード]
    end
    Worker[Web Worker<br/>Rust/WASM 推論]
    Cam[カメラデバイス]
  end

  Browser -->|初回のみ HTTPS GET| Host
  Cam --> CamCtl --> Loop
  Loop -->|detect（RGBA 転送, frameId）| Worker
  Worker -->|detections（frameId）| Loop
  Loop --> AutoCrop --> Gallery --> Zip
```

### 1-2. ソフトウェア構成

| コンポーネント | 製品・技術 | バージョン | 役割 | 変更 |
| --- | --- | --- | --- | --- |
| フロントエンド | React | 18.x | UI・カメラ制御・自動クロップ・ギャラリー | 変更 |
| ビルドツール | Vite（vite-plugin-wasm / vite-plugin-top-level-await） | 5.x | バンドル・開発サーバー | なし |
| ZIP 作成 | fflate | 0.8.x | ギャラリーを ZIP にまとめる（無圧縮 store） | **追加** |
| 推論エンジン | Rust + Candle | Rust stable | YOLO11n / YOLOv8n の前処理・推論・NMS | 変更（YOLO11n を追加） |
| WASM ブリッジ | wasm-bindgen / wasm-pack / serde-wasm-bindgen | — | Rust 関数の公開 | なし |
| 並列実行 | Web Worker（module worker） | — | 推論を UI から分離する | 変更（エラー通知・frameId を追加） |
| 配信 | Docker + `serve`（HF Space, Docker SDK） | — | 静的配信（7860） | 変更（`serve.json` でセキュリティヘッダーを付ける） |

### 1-3. ネットワーク構成

```mermaid
graph LR
  User[利用者のブラウザ] -->|HTTPS 443<br/>初回の HTML/JS/WASM/モデル取得のみ| HF[Hugging Face Space<br/>リバースプロキシ]
  HF -->|HTTP 7860| Container[Docker コンテナ<br/>serve（静的配信）]
  User -.->|カメラ映像・クロップ画像・ZIP は送信しない| X[外部 / サーバー]
```

- 通信は初回ロードだけ。ページを読み込んだ後は、サーバーが止まっても検出・クロップ・ダウンロードを使える（要件 5-1-2）
- 本番でも COOP / COEP ヘッダーを付ける（要件 5-3-3）。`serve` は標準では付けないため、`web/public/serve.json` に `headers` を定義する（ビルドで `dist/` にコピーされる）

### 1-4. アプリケーション機能構成

既存機能（E-xx）と、今回追加・変更する機能を示す。

| ID | 機能名 | 概要 | 実装方式 | 対応要件 |
| --- | --- | --- | --- | --- |
| E-01 | モデル初期化 | WASM とモデルを読み込む。失敗時は画面にエラーを出す（**変更**） | Worker + WASM | 5-1-2 |
| E-02 | カメラリアルタイム検出 | フレームごとに検出し、ボックスを重ねて表示する | 画面 + Worker | — |
| E-03 | 静止画検出・切り出し表示 | 既存のまま | 画面 + Worker | 4-3 (4) |
| M-01 | 対象クラス選択 | COCO 80 クラスを検索付きチェックリストで複数選ぶ。全選択・全解除 | 画面 | F-01 |
| M-02 | 自動クロップ制御 | 開始/停止の切り替えと状態表示 | 画面 | F-02 |
| M-03 | 新規出現判定 | クラス・しきい値で絞った検出を IoU トラッカーにかけ、新しい物体を見つける | TS（純粋関数） | F-03、F-04 |
| M-04 | 切り抜き・JPEG 化 | 元解像度フレームから bbox を切り抜き、JPEG Blob にする | TS（Canvas API） | F-03、4-3 (2) |
| M-05 | しきい値設定 | スライダー（0.25〜0.95）で変更し、即時反映する | 画面 | F-04 |
| M-06 | ギャラリー | 一覧表示・件数・個別削除・全削除・上限管理 | 画面 + 状態管理 | F-05、F-06、F-11 |
| M-07 | ダウンロード | 個別ダウンロード、ZIP 一括ダウンロード | TS（fflate） | F-07、F-08 |
| M-08 | カメラ切り替え | 前面/背面を切り替える。カメラが1台なら非表示 | 画面 + getUserMedia | F-09 |
| M-09 | 離脱警告 | ギャラリーが空でない間は `beforeunload` で警告する | ブラウザ API | F-10 |
| M-10 | プライバシー表示 | 「画像は端末内で処理され、送信されません」を常に表示する | 画面 | 5-3-2 |

### 1-5. 技術スタック

プロジェクト固有のツール選定の正本とする（CLAUDE.md には書かない）。

| 区分 | 採用技術 | 備考 |
| --- | --- | --- |
| 言語 | TypeScript 5 / Rust stable | |
| フロントエンド | React 18 + Vite 5 | 状態管理は React 標準（`useReducer` / `useState` / カスタムフック）。追加の状態管理ライブラリは使わない |
| 推論 | Candle（Rust）→ WebAssembly（wasm-pack `--target web`） | 出力先 `web/pkg` |
| ZIP 作成 | fflate 0.8.x | `zipSync` + `level: 0`（JPEG は圧縮済みのため store） |
| データストア | なし（メモリ上だけ） | localStorage / IndexedDB / Cookie は使わない |
| 単体テスト（推論側） | cargo-test | 既存 Rust の前処理・NMS・デコード（今回は回帰確認のみ） |
| 単体・結合テスト（画面側） | vitest 2 + React Testing Library 16 + jsdom 25 | トラッカー・ファイル名・座標変換・ギャラリー reducer・コンポーネント。jsdom の Blob は `arrayBuffer` を持たないため、ZIP のテストは Node 環境で実行する |
| 総合テスト | Playwright（`@playwright/test` 1.x） | 初回は `npx playwright install chromium` でブラウザを入れる。Chromium の偽カメラ（`--use-fake-device-for-media-stream` / `--use-file-for-fake-video-capture`）で、検出→クロップ→ダウンロードの流れを確認する |
| 型検査 / Lint / フォーマッタ | tsc（`npm run build`）/ rustfmt / `cargo check --target wasm32-unknown-unknown` | |
| 脆弱性検査 | `npm audit` / `cargo audit` | リリース前に手動で実行する。High 以上を残さない |
| CI / デプロイ | CI なし。HF Space の Docker ビルドでデプロイする | テストはローカルで実行する |

---

## 2. 画面設計

### 2-1. 画面一覧

ページは1つで、モードの切り替えで表示を変える（既存方式）。今回は SCR-01 を拡張する。

| ID | 画面名 | 概要 | 遷移元 | 遷移先 |
| --- | --- | --- | --- | --- |
| SCR-01 | カメラ検出・自動クロップ画面 | カメラ映像の検出表示に、自動クロップの操作パネルとギャラリーを追加する | SCR-02 | SCR-02 |
| SCR-02 | 画像検出画面（初期表示） | 既存のまま | — | SCR-01 |
| DLG-01 | 全削除の確認 | `window.confirm`「ギャラリーの N 枚をすべて削除しますか？」 | SCR-01 | SCR-01 |
| DLG-02 | 離脱確認 | ブラウザ標準の `beforeunload` ダイアログ | SCR-01（リロード・タブを閉じる） | — |
| DLG-03 | モード切り替えの確認 | ギャラリーが空でないときに Upload Image へ切り替えようとしたら `window.confirm`「ギャラリーの画像は削除されます。切り替えますか？」 | SCR-01 | SCR-02 |

> 初期表示は今までどおり SCR-02 とする。カメラ権限は、利用者が Live Camera を選んだときに初めて要求する（要件 5-3-1）。
> DLG-03 はレビューで追加した。モードを切り替えると SCR-01 がアンマウントされてギャラリーが消えるため、F-10 と同じ理由で確認を出す。

### 2-2. 画面遷移

```mermaid
flowchart LR
  SCR02[SCR-02 画像検出画面<br/>初期表示] -->|Live Camera ボタン| SCR01[SCR-01 カメラ検出・自動クロップ画面]
  SCR01 -->|Upload Image ボタン<br/>ギャラリーが空| SCR02
  SCR01 -->|Upload Image ボタン<br/>ギャラリーあり| DLG03{DLG-03 切り替え確認}
  DLG03 -->|OK：ギャラリー破棄| SCR02
  DLG03 -->|キャンセル| SCR01
  SCR01 -->|全削除ボタン| DLG01{DLG-01 全削除確認}
  DLG01 -->|OK / キャンセル| SCR01
  SCR01 -.->|リロード・タブを閉じる<br/>ギャラリーあり| DLG02{DLG-02 離脱確認}
  SCR01 -->|カメラエラー時の案内リンク| SCR02
```

### 2-3. 画面仕様

#### SCR-01: カメラ検出・自動クロップ画面

**レイアウト**

- PC（幅 900px 以上）: 左にカメラ映像、右に操作パネル。ギャラリーはその下に全幅で表示する
- スマホ（幅 900px 未満）: 縦に「カメラ映像 → 操作パネル → ギャラリー」の順に並べる。クラス選択は折りたたみ式にする

```
┌───────────────────────────────────────────────────────────────┐
│ YOLO WASM Object Detection      🔒 画像は端末内で処理され送信されません │
│ [Live Camera] [Upload Image]                                  │
│ Model [YOLO11n ▼]  Inference: 332 ms                          │
├──────────────────────────────┬────────────────────────────────┤
│                              │ 状態: ● 収集中（12 FPS）           │
│      カメラ映像               │ [■ 自動クロップ停止]  [⟲ カメラ切替] │
│      + 検出ボックス           │ しきい値 0.50 ──●──────          │
│                              │ 対象クラス（2）[全選択][全解除]     │
│                              │ 🔍[検索…]                         │
│                              │ ☑ cup ☑ bottle ☐ person …        │
├──────────────────────────────┴────────────────────────────────┤
│ ギャラリー 37 / 200 枚     [ZIP で一括ダウンロード] [すべて削除]    │
│ ┌────┐┌────┐┌────┐┌────┐                                       │
│ │img ││img ││img ││img │  cup 87% 15:30:12  [⬇][✕]              │
│ └────┘└────┘└────┘└────┘                                       │
└───────────────────────────────────────────────────────────────┘
```

**表示項目**

| 項目名 | 種別 | 説明 | 入力チェック・制約 |
| --- | --- | --- | --- |
| プライバシー表示 | テキスト | 「画像はすべてお使いの端末内で処理され、送信されません」。全モードのヘッダーに出す | — |
| モデル選択 | select | YOLO11n（初期値）/ YOLOv8n。全モードのヘッダーに出す（F-12） | 選択肢のみ |
| 推論時間 | テキスト | 直近の推論にかかった時間（ms）。モデル・モードの切り替え直後は「–」 | — |
| カメラ映像 | video | 選択中カメラの映像。`object-fit: contain` で表示し、コンテナの縦横比を映像に合わせる（ボックスとずれないようにするため） | — |
| 検出ボックス | オーバーレイ | 全クラスのボックスを表示する（要件 4-3 (4)）。対象クラスでしきい値以上のものは**色を変えて強調**する | — |
| 状態表示 | テキスト | `モデル読み込み中…` / `停止中` / `● 収集中` / `上限に達しました` / エラー文 | — |
| FPS 表示 | テキスト | 直近1秒の推論回数（O-06） | — |
| 自動クロップボタン | トグルボタン | 開始/停止。モデル準備前・対象クラス0件・上限到達時は**開始できない**（無効表示と理由を出す） | 対象クラス ≥ 1、件数 < 200 |
| カメラ切替ボタン | ボタン | 前面/背面を切り替える。`videoinput` が2台未満なら表示しない | — |
| しきい値スライダー | range | 0.25〜0.95、0.05刻み、初期値 0.50。値を横に表示する | 範囲外は不可（range で担保） |
| 対象クラス一覧 | チェックボックス群 | COCO 80 クラス。検索欄で部分一致の絞り込み。選択数をタイトルに表示 | — |
| 全選択 / 全解除 | ボタン | 検索で絞り込み中は、表示中のクラスだけを対象にする | — |
| ギャラリー件数 | テキスト | `N / 200 枚` | — |
| ZIP 一括ダウンロード | ボタン | 0件のときと作成中は無効。作成中は「ZIP 作成中…」と表示する | 件数 ≥ 1 |
| すべて削除 | ボタン | DLG-01 を出してから全削除する。0件のときは無効 | 件数 ≥ 1 |
| ギャラリーカード | img + テキスト + ボタン | サムネイル（Object URL）、クラス名、信頼度%、取得時刻（HH:mm:ss）、[ダウンロード] [削除]。新しい順に並べる | — |
| 上限通知 | バナー | 「上限（200枚）に達したため自動クロップを停止しました。ダウンロードまたは削除してください」 | — |
| カメラエラー | バナー | 権限拒否・カメラなし・使用中などの理由と、「画像アップロードを使う」リンク（SCR-02 へ） | — |

**処理内容**

| アクション | トリガー | 処理内容 |
| --- | --- | --- |
| 初期化 | 画面表示 | Worker を作って `init` を送る。`ready` までは「モデル読み込み中」、`error`（phase=init）なら再読み込みの案内を出す |
| カメラ起動 | 画面表示 / カメラ切替 | `getUserMedia({ video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } })`。初期の `facingMode` は `environment`。起動後に `enumerateDevices` で台数を数え、切替ボタンを出すか決める |
| フレーム送信 | `ready` 後 / 前フレームの `detections` 受信後 | ① frameId を採番する ② 自動クロップが ON なら `createImageBitmap(video)` で元解像度フレームを保持する ③ 映像を推論用キャンバス（長辺 640px、映像と同じ縦横比）に描いて RGBA を Worker に転送する。同時に処理するフレームは1枚まで |
| 検出結果の処理 | `detections` 受信 | ボックス表示を更新する。自動クロップが ON なら、M-03 で新規出現を求め、frameId が一致する保持フレームから M-04 で切り抜く。切り抜き（非同期）の完了を待たずに次のフレームを送る。使い終わった `ImageBitmap` は `close()` する |
| 自動クロップ開始 | 開始ボタン | トラッカーをリセットし、状態を「収集中」にする（要件 4-3 (1)：映っている物体は新規扱い） |
| 自動クロップ停止 | 停止ボタン / 上限到達 / カメラエラー | 状態を「停止中」にし、保持フレームを解放する |
| 対象クラス・しきい値の変更 | チェック / スライダー | すぐに反映する。トラッカーはリセットしない（ただし、選択から外したクラスの追跡は次のフレームで消える） |
| モデル切替 | モデル選択 | Worker を終了して作り直し、選んだモデルで `init` を送る。ボックスと追跡をリセットする。ギャラリー・設定・自動クロップの ON/OFF はそのまま |
| カメラ切替 | 切替ボタン | 今のストリームのトラックをすべて `stop()` → `facingMode` を反転して再取得 → トラッカーをリセットする。自動クロップの ON/OFF はそのまま |
| ギャラリー追加 | 切り抜き完了 | 新しい順の先頭に追加する。追加後に 200 枚に達したら自動クロップを停止し、上限通知を出す |
| 個別削除 | ✕ ボタン | Object URL を `revokeObjectURL` してから一覧から外す。上限通知が出ていて 200 枚未満になったら通知を消す（再開は利用者が開始ボタンで行う） |
| すべて削除 | ボタン → DLG-01 | 全 Object URL を解放して一覧を空にする |
| 個別ダウンロード | ⬇ ボタン | Object URL を `<a download="{ファイル名}">` でクリックする |
| ZIP 一括ダウンロード | ボタン | 全 Blob を `ArrayBuffer` にして fflate `zipSync(level 0)` で ZIP を作り、`crops_{YYYYMMDD-HHmmss}.zip` でダウンロードする。ダウンロード後もギャラリーは消さない |
| 離脱警告 | ギャラリー件数 ≥ 1 の間 | `beforeunload` リスナーを登録する。0件になったら解除する |
| 後片付け | 画面のアンマウント | Worker を終了、カメラのトラックを停止、保持フレームを `close()`、全 Object URL を解放する |

#### SCR-02: 画像検出画面

ヘッダーのプライバシー表示（M-10）とモデル選択（F-12）が共通で表示される。モデルを切り替えると、表示中の画像を自動で検出し直す。検出ボックスは画像と同じ大きさの要素の中に描き、画像の幅にかかわらず位置を合わせる。

---

## 3. API設計（WASM / Worker インターフェース）

サーバー API はないため、`docs/specs/api/openapi.yaml` は作らない。メインスレッドと Worker 間のメッセージ、WASM 公開関数をインターフェースとして定義する。

### 3-1. Worker メッセージ一覧

| 方向 | type | ペイロード | 概要 | 変更 |
| --- | --- | --- | --- | --- |
| Main → Worker | `init` | `{ modelPath: string, modelType: ModelId }` | WASM 初期化とモデル読み込み | **modelType を追加**（F-12） |
| Worker → Main | `ready` | — | 推論できるようになった | なし |
| Main → Worker | `detect` | `{ frameId: number, imageData: Uint8Array, width: number, height: number }`（buffer は transfer） | 1フレームの検出要求 | **frameId を追加**（省略可。SCR-02 は送らない） |
| Worker → Main | `detections` | `{ frameId?: number, detections: Detection[], inferenceMs?: number }` | 検出結果。受け取った frameId をそのまま返す | **frameId、inferenceMs（推論時間）を追加** |
| Worker → Main | `error` | `{ phase: 'init' \| 'detect', message: string, frameId?: number }` | 初期化・検出の失敗通知（今は console 出力だけなので、画面に出せるようにする） | **追加** |

- `detect` が失敗したときも `error` を返す。メインスレッドはそれを受けて次のフレームを送る（今は失敗するとループが止まるので、それを直す）

### 3-2. WASM 公開関数

| 関数 | シグネチャ | 概要 |
| --- | --- | --- |
| `init` | `init(modelPath: string, modelType: string): Promise<void>` | 重みを `fetch` してモデルを作る。`modelType` は `'v8n'` / `'11n'`。HTTP エラーや未知の種類は失敗にする |
| `detect` | `detect(imageData: Uint8Array, width: number, height: number): Detection[]` | RGBA を推論する（conf 0.25 / IoU 0.45 固定） |

**Detection 型**（Rust `lib.rs` と `web/src/types.ts` は必ず一致させる。変更なし）

| フィールド | 型 | 説明 |
| --- | --- | --- |
| bbox | `[number, number, number, number]` | `[x1, y1, x2, y2]`。入力画像のサイズで正規化した 0〜1。縦横比に関係なく、元解像度に掛け算すれば座標になる |
| label | string | COCO-80 のクラス名 |
| confidence | number | 0.0〜1.0 |

### 3-3. 画面内モジュールの主要インターフェース（TS）

詳細設計で確定させる。基本設計では責務と入出力だけを定める。

| モジュール | 入力 | 出力 | 責務 |
| --- | --- | --- | --- |
| `filterTargets` | `Detection[]`、対象クラス集合、しきい値 | `Detection[]` | 対象クラスかつ信頼度 ≥ しきい値の検出だけを残す |
| `Tracker.update` | 絞り込み済み `Detection[]` | 新規出現の `Detection[]` | 同クラス IoU ≥ 0.3 で対応付け、15 フレーム未検出の追跡を消す。対応がない検出を新規として返す |
| `Tracker.reset` | — | — | 追跡をすべて消す |
| `cropToJpeg` | `ImageBitmap`、bbox | `Promise<Blob>` | bbox を 0〜1 に収め、元解像度の座標に直して切り抜き、JPEG（0.92）にする |
| `buildFileName` | label、取得時刻、confidence | string | 命名規則 `{label}_{YYYYMMDD-HHmmss-SSS}_{conf%}.jpg` |
| `buildZip` | `GalleryItem[]` | `Promise<Blob>` | 全画像を ZIP（store）にする。ファイル名が重なったら `_2`, `_3` を付ける |

---

## 4. バッチ処理設計

### 4-1. バッチ処理一覧

該当なし（サーバー側の定期・非同期処理はない）。

---

## 5. 帳票・ファイル設計

### 5-1. 帳票・ファイル一覧

| ID | 名称 | 出力トリガー | フォーマット | 概要 |
| --- | --- | --- | --- | --- |
| FILE-01 | モデル重み（入力） | 初期化時に読み込む | safetensors | `web/public/yolo11n.safetensors`、`web/public/yolov8n.safetensors`（Git LFS） |
| FILE-02 | クロップ画像 | 個別ダウンロード（F-07） | JPEG（品質 0.92） | 1物体の切り抜き画像 |
| FILE-03 | クロップ画像 ZIP | ZIP 一括ダウンロード（F-08） | ZIP（無圧縮 store） | ギャラリーの全画像 |
| FILE-04 | 配信ヘッダー設定（内部） | デプロイ時 | JSON（`serve.json`） | 本番の COOP/COEP などのヘッダー |

### 5-2. 帳票・ファイル仕様

#### FILE-01: モデル重み

既存のまま（`net` / `fpn` / `head` プレフィックス、`Multiples::n()` 固定）。

#### FILE-02: クロップ画像

- ファイル名: `{label}_{YYYYMMDD-HHmmss-SSS}_{conf%}.jpg`（例: `cell-phone_20261204-153012-123_87.jpg`）
  - `label` の空白は `-` にする。`conf%` は信頼度×100 の四捨五入した整数
  - 時刻は**切り抜いたフレームの取得時刻**（端末のローカル時刻）
- 画素: カメラの元解像度のフレームから bbox の範囲を切り抜く（余白なし。O-03 は今回対象外）
- サイズ: 幅・高さとも最小 1px。bbox が画面外にはみ出た部分は画面の端で切る

#### FILE-03: クロップ画像 ZIP

- ファイル名: `crops_{YYYYMMDD-HHmmss}.zip`（作成時刻）
- 構成: ルート直下に FILE-02 の画像を並べる（フォルダなし）。同じ名前がある場合は拡張子の前に `_2`, `_3`… を付ける
- 圧縮: なし（store）。JPEG は圧縮済みのため、処理時間を優先する

#### FILE-04: 配信ヘッダー設定

`web/public/serve.json` に次を定義する（`serve` が `dist/serve.json` を読む）。

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(self)`

---

## 6. ストレージ設計

### 6-1. 使用ストレージ

| ストレージ種別 | 製品・技術 | 用途 | 選定理由 |
| --- | --- | --- | --- |
| 静的ファイル | コンテナ内ファイル / ブラウザ HTTP キャッシュ | HTML・JS・WASM・モデル重み | 既存のまま |
| JS ヒープ（メモリ） | `Blob` / Object URL / React state | ギャラリー・設定・追跡状態 | 要件でリロード時に消えてよい（4-4）。ストレージに書かないことが要件（5-3-2） |
| WASM リニアメモリ | Rust | 推論中のモデル・テンソル | 既存のまま |

- **使わないもの**: localStorage、sessionStorage、IndexedDB、Cookie、Cache API
- **メモリの見積もり**: クロップ1枚は JPEG で 10〜300KB 程度（元解像度 1280×720 で全画面に近い物体が最大）。上限 200 枚で最大約 60MB と見込む。ZIP 作成時は一時的にその倍程度を使う

### 6-2. データモデル

永続データはない。メモリ上の主要なデータ構造を示す。

```mermaid
erDiagram
  AUTO_CROP_SETTINGS ||--o{ GALLERY_ITEM : "条件に合った物体を追加"
  TRACKER ||--o{ TRACK : "追跡中の物体"
  FRAME ||--o{ DETECTION : "detect() の結果"
  DETECTION ||--o| GALLERY_ITEM : "新規出現なら切り抜き"

  AUTO_CROP_SETTINGS {
    boolean enabled "自動クロップ ON/OFF"
    stringSet targetClasses "対象クラス名（COCO-80 の部分集合）"
    number threshold "0.25-0.95, 初期 0.50"
    string facingMode "environment / user"
  }
  FRAME {
    number frameId PK "連番"
    ImageBitmap bitmap "元解像度（自動クロップ ON 時のみ）"
    number capturedAt "取得時刻 epoch ms"
  }
  DETECTION {
    numberArray bbox "x1,y1,x2,y2 正規化 0-1"
    string label "COCO-80 クラス名"
    number confidence "0.0-1.0"
  }
  TRACKER {
    number nextTrackId "追跡 ID の採番"
  }
  TRACK {
    number trackId PK "連番"
    string label "クラス名"
    numberArray bbox "最後に対応した bbox"
    number missedFrames "連続未検出フレーム数（15 で削除）"
  }
  GALLERY_ITEM {
    string id PK "crypto.randomUUID()"
    Blob blob "JPEG"
    string objectUrl "サムネイル・個別DL用"
    string label "クラス名"
    number confidence "0.0-1.0"
    number capturedAt "取得時刻 epoch ms"
    string fileName "FILE-02 の命名規則"
    number width "px"
    number height "px"
  }
```

### 6-3. 主要データ構造の定義

**GalleryItem**（ギャラリー1件）

| 項目 | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| id | string | 必須・一意 | `crypto.randomUUID()` |
| blob | Blob | 必須、`image/jpeg` | 切り抜き画像 |
| objectUrl | string | 必須 | `URL.createObjectURL(blob)`。削除時に解放する |
| label | string | 必須、COCO-80 | クラス名 |
| confidence | number | 0.25〜1.0 | クロップ時の信頼度 |
| capturedAt | number | 必須 | フレームの取得時刻（epoch ms） |
| fileName | string | 必須 | FILE-02 の命名規則 |
| width / height | number | ≥ 1 | 切り抜き画像の px |

**ギャラリー全体**: `GalleryItem[]`（新しい順）、上限 200 件（定数 `GALLERY_LIMIT`）

**Track**（追跡中の物体）

| 項目 | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| trackId | number | 一意 | 連番 |
| label | string | COCO-80 | 同じクラスとだけ対応付ける |
| bbox | [number, number, number, number] | 0〜1 | 最後に対応した検出の bbox |
| missedFrames | number | 0〜15 | 15 に達したら削除（定数 `TRACK_MAX_MISSED`） |

**AutoCropSettings**

| 項目 | 型 | 初期値 | 説明 |
| --- | --- | --- | --- |
| enabled | boolean | false | 自動クロップ ON/OFF |
| targetClasses | Set\<string\> | 空 | 対象クラス |
| threshold | number | 0.50 | 0.25〜0.95、0.05刻み |
| facingMode | 'environment' \| 'user' | 'environment' | 使用中のカメラ |

- COCO-80 のクラス名一覧は、TS 側に定数 `COCO_CLASSES` として持つ（クラス選択 UI のため）。**Rust `yolo/image_ops.rs` のラベル表と同じ順序・表記にする**（例: `cell phone`、`hair drier`）

---

## 7. 非機能設計

### 7-1. 性能

| 要件（5-2-2） | 設計上の対策 |
| --- | --- |
| PC 5 FPS / スマホ 2 FPS 以上 | 推論は今までどおり Worker で、1フレームずつ処理する。推論用キャンバスは長辺 640px に縮小してから送る（元解像度は送らない） |
| 自動クロップによる FPS 低下 20% 以内 | 自動クロップが OFF のときは `ImageBitmap` を作らない。切り抜きと JPEG 化（`canvas.toBlob`）は非同期で行い、次フレームの送信を待たせない。トラッカーは O(検出数×追跡数) で十分軽い |
| 判定からギャラリー表示まで 0.5 秒以内 | 新規出現があったフレームだけ切り抜く。JPEG 化はブラウザのネイティブエンコーダを使う |
| ZIP 200 枚 10 秒以内 | 無圧縮（store）で作る。作成中はボタンを無効にして二重実行を防ぐ |
| 初回表示 10 秒以内 | 初期モデルは約 5.3MB（YOLO11n）。選んだモデルだけを取得する。準備中は「モデル読み込み中…」を出す |
| メモリ | ギャラリーの上限 200 件。削除時とアンマウント時に Object URL を解放する。使い終わった `ImageBitmap` はすぐ `close()` する。古い frameId のフレームは破棄する |

### 7-2. 可用性

| 要件（5-1） | 設計上の対策 |
| --- | --- |
| ベストエフォート運用 | HF Space 無料枠のまま。冗長化はしない |
| 読み込み後はサーバー不要 | 推論・切り抜き・ZIP 作成・ダウンロードはすべてブラウザ内で行う。読み込み後にネットワーク通信はしない |
| カメラが使えないとき | `getUserMedia` の例外名（`NotAllowedError` / `NotFoundError` / `NotReadableError` / その他）に応じた文言を出し、Upload Image への案内を出す。自動クロップは止める |
| モデル読み込みの失敗 | Worker の `error`（phase=init）を受けて、エラーと再読み込みの案内を出す |
| 検出の失敗 | `error`（phase=detect）を受けてそのフレームを捨て、次のフレームから続ける（ループを止めない） |
| データ消失の防止 | `beforeunload`（DLG-02）とモード切り替えの確認（DLG-03） |
| 復旧 | リポジトリと Dockerfile から再ビルドする（既存のまま） |

### 7-3. セキュリティ

| 要件（5-3） | 設計上の対策 |
| --- | --- |
| 認証なし・カメラ権限だけ | Live Camera を選んだときだけ `getUserMedia` を呼ぶ。`Permissions-Policy: camera=(self)` で埋め込み先からの利用を制限する |
| 通信保護 | HF Space の HTTPS。アプリから外部への通信はない（fflate はバンドルに含める） |
| 画像を送らない・保存しない | 画像は Blob / ImageBitmap としてメモリだけに持つ。`fetch` / `XMLHttpRequest` / `sendBeacon` で画像を扱うコードは書かない。ストレージ API は使わない |
| ログ | `console` に出すのはエラー内容と初期化状況だけ。画像・検出結果は出さない |
| 脆弱性対策 | 追加する依存は fflate のみ（依存ライブラリなし）。リリース前に `npm audit` / `cargo audit`。ダウンロードのファイル名はアプリで作り（クラス名は固定の COCO 一覧から来る）、利用者の入力は使わない |
| ヘッダー | FILE-04 の `serve.json` で COOP/COEP・nosniff・Referrer-Policy・Permissions-Policy を付ける |

---

## 8. 要件トレーサビリティ

| 要件 | 設計での対応箇所 |
| --- | --- |
| F-01 対象クラス選択 | M-01、SCR-01「対象クラス一覧」、6-3 `COCO_CLASSES` |
| F-02 自動クロップの開始/停止 | M-02、SCR-01「自動クロップボタン」 |
| F-03 新規出現の判定とクロップ | M-03 / M-04、3-3 `Tracker` / `cropToJpeg`、3-1 frameId |
| F-04 信頼度しきい値設定 | M-05、3-3 `filterTargets` |
| F-05 ギャラリー表示 | M-06、SCR-01「ギャラリーカード」 |
| F-06 削除・選別 | M-06、DLG-01 |
| F-07 個別ダウンロード | M-07、FILE-02 |
| F-08 ZIP 一括ダウンロード | M-07、FILE-03、3-3 `buildZip` |
| F-09 カメラ切り替え | M-08、SCR-01「カメラ切替」 |
| F-10 離脱警告 | M-09、DLG-02（＋DLG-03） |
| F-11 ギャラリー上限 | M-06、SCR-01「上限通知」 |
| O-05 取得時のフィードバック | 今回は対象外（詳細設計で余裕があれば検討する） |
| O-06 推論速度の表示 | SCR-01「FPS 表示」（今回取り込む） |
| O-01〜O-04 | 今回は対象外 |
| 5-1 可用性 | 7-2 |
| 5-2 性能 | 7-1 |
| 5-3 セキュリティ | 7-3、FILE-04 |

---

## 9. 詳細設計への申し送り

- `Camera.tsx` を分割する（カメラ制御フック / フレームループ / 表示）。`App.tsx` にあるボックス表示を独立したコンポーネントにし、強調表示に対応させる
- 推論用キャンバスのサイズを映像の縦横比に合わせると、Rust 側で 640×640 に引き伸ばす比率が変わる。検出精度への影響を実機（スマホ縦画面）で確認する
- 前面カメラのプレビューを左右反転するか（今回は**反転しない**。反転するとボックスと切り抜きの対応が分かりにくくなるため）
- Playwright で偽カメラ映像（y4m/mjpeg）を使い、指定クラスが映る動画素材を用意する
- 既存の `ImageDetector.tsx` が `onDetections` を依存に持つため、Worker が作り直されることがあった。`useDetectorWorker` への共通化で解消した（2026-12-26）
