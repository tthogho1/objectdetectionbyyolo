/* eslint-disable @typescript-eslint/no-explicit-any */
// 結合テスト: フロー1 フレームループと自動クロップ（IT-LOOP-001〜019）
import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { DEFAULT_MODEL, MODELS } from '../../src/constants';
import { cropToJpeg } from '../../src/lib/crop';
import { MESSAGES } from '../../src/messages';
import {
  BASE_TIME,
  BOTTLE,
  CUP,
  FakeWorker,
  PERSON,
  cell,
  cells,
  cards,
  clickStart,
  clickStop,
  cropResult,
  cycle,
  cycleError,
  det,
  env,
  galleryHeading,
  holdCrops,
  installEnv,
  lastDetect,
  mountCameraMode,
  respond,
  seedGallery,
  selectClass,
  setThreshold,
  settle,
  startAutoCrop,
  statusText,
  tick,
  uninstallEnv,
} from './helpers';

vi.mock('../../src/lib/crop', () => ({ cropToJpeg: vi.fn() }));

const crop = cropToJpeg as unknown as Mock;
const startButton = () => screen.getByRole('button', { name: /Start auto-crop/ });
const downloadName = (name: string) => ({ name: `Download ${name}` });

describe('フレームループと自動クロップ', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it('IT-LOOP-001 自動クロップ ON の検出が同じフレームの bitmap から切り抜かれる', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await tick();

    expect(env.createImageBitmap).toHaveBeenCalledTimes(1);
    const bitmap = env.bitmaps[0];
    const d = lastDetect();
    expect(typeof d.frameId).toBe('number');
    // 推論用キャンバスも同じ bitmap から描画される
    expect(env.ctx.drawImage.mock.calls[0][0]).toBe(bitmap);

    await respond({ type: 'detections', frameId: d.frameId, detections: [CUP()] });

    expect(crop).toHaveBeenCalledTimes(1);
    expect(crop).toHaveBeenCalledWith(bitmap, [0.1, 0.1, 0.4, 0.5]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    // capturedAt = フレーム取得時刻（固定した BASE_TIME = 15:30:12.123）
    expect(screen.getByRole('button', downloadName('cup_20261204-153012-123_90.jpg'))).toBeInTheDocument();
    expect(cards()[0].querySelector('.gallery-time')).toHaveTextContent('15:30:12');
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  describe.each([false, true])('IT-LOOP-002 応答前は次の detect を送らない (自動クロップ ON=%s)', on => {
    it(`IT-LOOP-002 同時処理は1フレーム (ON=${on})`, async () => {
      await mountCameraMode();
      if (on) startAutoCrop('cup');
      const w = FakeWorker.last;
      await tick();
      expect(w.detects).toHaveLength(1);
      const first = lastDetect();

      await tick();
      await tick();
      await tick();
      expect(w.detects).toHaveLength(1);

      await respond({ type: 'detections', frameId: first.frameId, detections: [] });
      await tick();
      expect(w.detects).toHaveLength(2);
      expect(lastDetect().frameId).toBeGreaterThan(first.frameId);
      w.detects.forEach(p => expect(p.transfer?.[0]).toBe(p.msg.imageData.buffer));
    });
  });

  it('IT-LOOP-003 自動クロップ OFF のときは bitmap を作らない', async () => {
    await mountCameraMode();
    selectClass('cup');

    await cycle([CUP()]);
    await cycle([CUP()]);
    await cycle([CUP()]);
    expect(env.createImageBitmap).not.toHaveBeenCalled();
    expect(crop).not.toHaveBeenCalled();
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(document.querySelectorAll('.bbox')).toHaveLength(1); // ボックスは更新される
    expect(env.ctx.drawImage.mock.calls.every(c => c[0] instanceof HTMLVideoElement)).toBe(true);

    clickStart();
    await cycle([CUP()]);
    await cycle([CUP()]);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(2);

    clickStop();
    await cycle([CUP()]);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(2);
  });

  it('IT-LOOP-004 古い frameId の応答は無視される', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;
    await tick();
    const n = lastDetect().frameId;
    const bitmap = env.bitmaps[0];

    // 1. 古い frameId
    await respond({ type: 'detections', frameId: n - 1, detections: [CUP()] });
    await tick();
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(crop).not.toHaveBeenCalled();
    expect(w.detects).toHaveLength(1);
    expect(bitmap.close).not.toHaveBeenCalled();
    expect(env.log.warn).toHaveBeenCalledTimes(1);

    // 2. frameId 未指定
    await respond({ type: 'detections', detections: [CUP()] });
    await tick();
    expect(crop).not.toHaveBeenCalled();
    expect(w.detects).toHaveLength(1);
    expect(bitmap.close).not.toHaveBeenCalled();
    expect(env.log.warn).toHaveBeenCalledTimes(2);

    // 3. 正しい応答
    await respond({ type: 'detections', frameId: n, detections: [CUP()] });
    expect(crop).toHaveBeenCalledTimes(1);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    await tick();
    expect(w.detects).toHaveLength(2);
    await tick();
    expect(w.detects).toHaveLength(2); // 次の detect はちょうど1回
  });

  it('IT-LOOP-005 検出エラー後も bitmap を close して次フレームから継続する', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;

    await cycleError('boom');
    expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    expect(env.log.warn).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();

    await cycle([CUP()]); // 手順2: 次の detect が送信される
    expect(w.detects).toHaveLength(2);
    expect(crop).toHaveBeenCalledTimes(1);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('IT-LOOP-005 frameId が不一致の error は無視される（in-flight 保持・次フレーム要求なし）', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;
    await tick();
    const { frameId } = lastDetect();

    await respond({ type: 'error', phase: 'detect', frameId: frameId + 100, message: 'boom' });
    await tick();
    expect(w.detects).toHaveLength(1);
    expect(env.bitmaps[0].close).not.toHaveBeenCalled();
  });

  it('IT-LOOP-006 連続30回の検出失敗でエラー状態になる（29回では継続）', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;

    for (let i = 0; i < 29; i++) await cycleError();
    expect(screen.queryByText(MESSAGES.E01)).toBeNull();
    await tick();
    expect(w.detects).toHaveLength(30); // 29回目の後も次の detect が送られる

    await respond({ type: 'error', phase: 'detect', frameId: lastDetect().frameId, message: 'boom' });
    expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
    expect(statusText()).toBe('Error');
    expect(startButton()).toBeDisabled();

    const n = w.detects.length;
    await tick();
    await tick();
    expect(w.detects).toHaveLength(n);
  });

  it('IT-LOOP-007 detections 受信で失敗カウンタが戻る', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;

    for (let i = 0; i < 29; i++) await cycleError();
    await cycle([]);
    for (let i = 0; i < 29; i++) await cycleError();

    expect(screen.queryByText(MESSAGES.E01)).toBeNull();
    const n = w.detects.length;
    await tick();
    expect(w.detects).toHaveLength(n + 1);
  });

  describe('IT-LOOP-008 bitmap は全経路で必ず close される', () => {
    it('IT-LOOP-008(a) 新規なし（対象外クラスのみ）', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      await cycle([PERSON()]);
      expect(env.bitmaps).toHaveLength(1);
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    });

    it('IT-LOOP-008(b) 新規あり: クロップ2件の完了まで close されない', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      const pending = holdCrops();
      await cycle(cells(0, 2));
      expect(pending).toHaveLength(2);
      expect(env.bitmaps[0].close).not.toHaveBeenCalled();

      await settle(() => pending[0].resolve());
      expect(env.bitmaps[0].close).not.toHaveBeenCalled();
      await settle(() => pending[1].resolve());
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
      expect(galleryHeading()).toBe('Gallery 2 / 200');
    });

    it('IT-LOOP-008(c) クロップ失敗（reject）', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      crop.mockRejectedValueOnce(new Error('crop failed'));
      await cycle([CUP()]);
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    });

    it('IT-LOOP-008(d) 応答時に自動クロップが OFF になっている', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      await tick();
      const { frameId } = lastDetect();
      clickStop();
      await respond({ type: 'detections', frameId, detections: [CUP()] });
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
      expect(crop).not.toHaveBeenCalled();
    });

    it('IT-LOOP-008(e) 残り枠が 0', async () => {
      await mountCameraMode();
      startAutoCrop('cup', 'bottle');
      await seedGallery(199);
      const pending = holdCrops();
      await cycle([cell(199)]); // フレームA: 保留中 → 残り枠 0
      expect(pending).toHaveLength(1);
      await cycle([BOTTLE()]); // フレームB: 残り枠 0 → クロップなし
      expect(pending).toHaveLength(1);
      const [seed, a, b] = env.bitmaps;
      expect(b.close).toHaveBeenCalledTimes(1);
      expect(a.close).not.toHaveBeenCalled();

      await settle(() => pending[0].resolve());
      [seed, a, b].forEach(bm => expect(bm.close).toHaveBeenCalledTimes(1));
    });
  });

  it('IT-LOOP-009 上限到達で自動停止し通知を出す', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await seedGallery(199);
    expect(galleryHeading()).toBe('Gallery 199 / 200');

    await cycle([cell(199)]);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(statusText()).toBe('Limit reached');
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
    expect(startButton()).toBeDisabled(); // 自動クロップは OFF（Stop ではなく Start 表示）

    const bitmaps = env.createImageBitmap.mock.calls.length;
    const crops = crop.mock.calls.length;
    await cycle([det('cup', 0.9, [0.5, 0.5, 0.55, 0.55])]);
    await cycle([det('cup', 0.9, [0.7, 0.7, 0.75, 0.75])]);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(crop).toHaveBeenCalledTimes(crops);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(bitmaps);
  });

  it('IT-LOOP-010 並行クロップ中も上限を超えない', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    await seedGallery(198);
    const pending = holdCrops();

    await cycle([cell(198), cell(199)]); // フレームA（保留）
    expect(pending).toHaveLength(2);
    const w = FakeWorker.last;
    const detectsBefore = w.detects.length;

    await cycle([cell(0, 'bottle'), cell(1, 'bottle')]); // フレームB（A の保留中）
    expect(w.detects.length).toBe(detectsBefore + 1); // クロップ完了を待たず次の detect が送信される
    expect(pending).toHaveLength(2); // 追加の cropToJpeg なし
    const [, , b] = env.bitmaps;
    expect(b.close).toHaveBeenCalledTimes(1);

    await settle(() => pending.forEach(p => p.resolve()));
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
  });

  it('IT-LOOP-013 クラス・しきい値フィルタがクロップ対象とボックス強調に一致する', async () => {
    await mountCameraMode();
    startAutoCrop('cup'); // しきい値は既定 0.50
    const lowCup = det('cup', 0.3, [0.5, 0.6, 0.7, 0.9]);
    await cycle([CUP(), lowCup, PERSON()]);

    expect(crop).toHaveBeenCalledTimes(1);
    expect(crop.mock.calls[0][1]).toEqual([0.1, 0.1, 0.4, 0.5]);
    expect(document.querySelectorAll('.bbox')).toHaveLength(3);
    const highlighted = document.querySelectorAll('.bbox-highlight');
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]).toHaveTextContent('cup 90%');

    setThreshold(0.95);
    await cycle([det('cup', 0.9, [0.6, 0.1, 0.8, 0.3])]);
    expect(crop).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.bbox-highlight')).toHaveLength(0);
  });

  it('IT-LOOP-013 しきい値ちょうど（0.50）の cup は対象になる', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle([det('cup', 0.5, [0.2, 0.2, 0.5, 0.6])]);
    expect(crop).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.bbox-highlight')).toHaveLength(1);
  });

  it('IT-LOOP-014 停止してもクロップ中の処理は完了する', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const pending = holdCrops();
    await cycle([CUP()]);
    expect(pending).toHaveLength(1);

    clickStop();
    await settle(() => pending[0].resolve());
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('Stopped');

    const bitmaps = env.createImageBitmap.mock.calls.length;
    await cycle([CUP(), cell(50)]);
    expect(pending).toHaveLength(1);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(bitmaps);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
  });

  it('IT-LOOP-015 アンマウントで Worker 終了・rAF 解除・in-flight bitmap close', async () => {
    const { unmount } = await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;
    await tick();
    const { frameId } = lastDetect();
    const bitmap = env.bitmaps[0];

    unmount();
    expect(w.terminate).toHaveBeenCalledTimes(1);
    expect(env.cancelAnimationFrame).toHaveBeenCalled();
    expect(bitmap.close).toHaveBeenCalledTimes(1);

    env.log.error.mockClear();
    await respond({ type: 'detections', frameId, detections: [CUP()] });
    await tick();
    expect(w.detects).toHaveLength(1);
    expect(env.raf.size).toBe(0);
    expect(crop).not.toHaveBeenCalled();
    expect(env.log.error).not.toHaveBeenCalled(); // React の警告なし
  });

  it('IT-LOOP-015 StrictMode（effect 二重実行）でも frameId が重複しない', async () => {
    await mountCameraMode({ strict: true });
    startAutoCrop('cup');
    const ids = [await cycle([]), await cycle([]), await cycle([])];
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(FakeWorker.instances.length).toBeGreaterThanOrEqual(2);
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalled();
  });

  it('IT-LOOP-016 createImageBitmap 失敗でフレームを捨てて継続する', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;
    env.createImageBitmap.mockRejectedValueOnce(new Error('bitmap failed'));

    await tick();
    expect(w.detects).toHaveLength(0);
    expect(env.log.warn).toHaveBeenCalledTimes(1);
    expect(String(env.log.warn.mock.calls[0][0])).toContain('Frame capture failed');
    expect(String(env.log.warn.mock.calls[0][0])).toContain('frame=1');

    await tick();
    expect(w.detects).toHaveLength(1);
    expect(lastDetect().frameId).not.toBe(1); // 再利用されない
    expect(screen.queryByRole('alert')).toBeNull();

    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [CUP()] });
    expect(galleryHeading()).toBe('Gallery 1 / 200');
  });

  describe('IT-LOOP-017 モデル初期化失敗で開始できない', () => {
    it('IT-LOOP-017 init エラーで MSG-E01、開始不可、detect が送信されない', async () => {
      await mountCameraMode({ ready: false });
      const w = FakeWorker.last;
      expect(screen.getAllByText(MESSAGES.I02).length).toBeGreaterThan(0);
      expect(startButton()).toBeDisabled();
      expect(w.posted[0].msg.type).toBe('init');
      expect(w.posted[0].msg.modelPath).toBe(MODELS[DEFAULT_MODEL].path);
      expect(w.posted[0].msg.modelType).toBe(DEFAULT_MODEL);

      await respond({ type: 'error', phase: 'init', message: 'fetch failed' });
      expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
      expect(statusText()).toBe('Error');

      selectClass('cup');
      expect(startButton()).toBeDisabled();
      await tick();
      await tick();
      expect(w.detects).toHaveLength(0);
      expect(env.log.error.mock.calls.some(c => /ERROR/.test(String(c[0])))).toBe(true);
    });

    it('IT-LOOP-017 Worker の onerror でも status=error になる', async () => {
      await mountCameraMode({ ready: false });
      await act(async () => {
        FakeWorker.last.onerror!({ message: 'worker crashed' });
      });
      expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
      expect(statusText()).toBe('Error');
    });
  });

  it.each([
    [1280, 720, 640, 360],
    [720, 1280, 360, 640],
  ])('IT-LOOP-018 detect メッセージの形式 (映像 %ix%i → 推論 %ix%i)', async (vw, vh, w, h) => {
    env.video.width = vw;
    env.video.height = vh;
    await mountCameraMode();
    await tick();
    const p = FakeWorker.last.detects[0];
    expect(p.msg.type).toBe('detect');
    expect(typeof p.msg.frameId).toBe('number');
    expect(p.msg.imageData).toBeInstanceOf(Uint8Array);
    expect(p.msg.width).toBe(w);
    expect(p.msg.height).toBe(h);
    expect(p.msg.imageData.length).toBe(w * h * 4);
    expect(p.transfer).toHaveLength(1);
    expect(p.transfer![0]).toBe(p.msg.imageData.buffer);
  });

  it('IT-LOOP-019 異常時の WARN ログに frameId が付き、画像・検出結果を出さない', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const { info, warn, error, debug } = env.log;
    [info, warn, error, debug].forEach(s => s.mockClear()); // セットアップ時の INFO を除外

    // 正常フレーム10回（うち1回はクロップ成功）
    await cycle([cell(0)]);
    for (let i = 0; i < 9; i++) await cycle([]);
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();

    // 検出エラー1回
    await cycleError('boom');
    expect(warn).toHaveBeenCalledTimes(1);
    // クロップ失敗1回
    crop.mockRejectedValueOnce(new Error('crop failed'));
    await cycle([cell(100)]);
    expect(warn).toHaveBeenCalledTimes(2);
    // 古い frameId 1回
    await tick();
    await respond({ type: 'detections', frameId: 9999, detections: [CUP()] });
    expect(warn).toHaveBeenCalledTimes(3);
    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [] });

    expect(error).not.toHaveBeenCalled();
    for (const call of warn.mock.calls) {
      expect(String(call[0])).toMatch(/^\[yolo-app\] \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z WARN frame=\d+ /);
    }
    expect(String(warn.mock.calls[2][0])).toContain('frame=9999');

    for (const spy of [info, warn, error, debug]) {
      for (const call of spy.mock.calls) {
        for (const arg of call) {
          expect(arg).not.toBeInstanceOf(Blob);
          expect(Array.isArray(arg)).toBe(false);
          if (typeof arg === 'string') expect(arg).not.toContain('blob:');
        }
      }
    }
  });
});

describe('フレームループ（タイマー進行あり）', () => {
  beforeEach(() => {
    installEnv({ fakeTimeouts: true });
  });
  afterEach(uninstallEnv);

  it('IT-LOOP-011 一部のクロップ失敗で MSG-W02 を出し、成功分を追加して継続する', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    crop.mockReset();
    crop.mockResolvedValueOnce(cropResult()).mockRejectedValueOnce(new Error('crop failed'));

    const frameId = await cycle([CUP(), BOTTLE()]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(screen.getByText(MESSAGES.W02)).toBeInTheDocument();
    expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    expect(env.log.warn.mock.calls.some(c => String(c[0]).includes(`frame=${frameId}`))).toBe(true);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText(MESSAGES.W02)).toBeNull();

    const w = FakeWorker.last;
    const before = w.detects.length;
    await cycle([CUP(), BOTTLE()]); // 次フレームが処理される
    expect(w.detects.length).toBe(before + 1);
    expect(crop).toHaveBeenCalledTimes(2); // 失敗した物体は再クロップされない
    expect(galleryHeading()).toBe('Gallery 1 / 200');
  });
});

describe('IT-LOOP-012 新規出現のみクロップされる（トラッカー連携）', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it.each([
    [15, 2],
    [14, 1],
  ])('IT-LOOP-012 cup を3フレーム → 未検出 %i フレーム → 再出現でギャラリー %i 件', async (missing, expected) => {
    await mountCameraMode();
    startAutoCrop('cup');

    for (let i = 0; i < 3; i++) await cycle([CUP()]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');

    for (let i = 0; i < missing; i++) await cycle([]);
    vi.setSystemTime(BASE_TIME + 10_000);
    await cycle([CUP()]);

    expect(galleryHeading()).toBe(`Gallery ${expected} / 200`);
    expect(crop).toHaveBeenCalledTimes(expected);
    if (expected === 2) {
      // 新しい順: 先頭が2回目（15:30:22.123）
      const first = cards()[0];
      expect(
        within(first).getByRole('button', downloadName('cup_20261204-153022-123_90.jpg'))
      ).toBeInTheDocument();
    }
  });
});
