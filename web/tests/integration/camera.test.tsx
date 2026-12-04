/* eslint-disable @typescript-eslint/no-explicit-any */
// 結合テスト: フロー3 カメラとモード切替（IT-CAM-001〜013）
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import App from '../../src/App';
import { cropToJpeg } from '../../src/lib/crop';
import { MESSAGES } from '../../src/messages';
import {
  CUP,
  FakeWorker,
  banners,
  cards,
  cell,
  cells,
  cycle,
  det,
  env,
  flush,
  galleryHeading,
  installEnv,
  mountCameraMode,
  ready,
  respond,
  seedGallery,
  startAutoCrop,
  statusText,
  uninstallEnv,
} from './helpers';

vi.mock('../../src/lib/crop', () => ({ cropToJpeg: vi.fn() }));

const crop = cropToJpeg as unknown as Mock;
const startButton = () => screen.getByRole('button', { name: /Start auto-crop/ });
const switchButton = () => screen.getByRole('button', { name: /Switch camera/ });
const queryAllSwitch = () => screen.queryAllByRole('button', { name: /Switch camera/ });
const deleteAll = () => screen.getByRole('button', { name: 'Delete all' });
const zipButton = () => screen.getByRole('button', { name: 'Download all (ZIP)' });
const modeButton = (name: 'Live Camera' | 'Upload Image') => screen.getByRole('button', { name });
const settleAsync = () =>
  act(async () => {
    await flush();
  });

async function mountApp() {
  const view = render(<App />);
  await settleAsync();
  return view;
}
async function clickMode(name: 'Live Camera' | 'Upload Image') {
  fireEvent.click(modeButton(name));
  await settleAsync();
}
/** App で Live Camera に切り替え、Worker を ready にして、cup を n 件クロップする。 */
async function appWithCrops(n: number) {
  await mountApp();
  await clickMode('Live Camera');
  await ready();
  startAutoCrop('cup');
  if (n > 0) await cycle(cells(0, n));
}
const cameraDeniedError = (name: string, message = name) => new DOMException(message, name);

const wideCameraWithTwoInputs = () => {
  env.camera.devices = ['videoinput', 'videoinput'];
};

describe('カメラとモード切替', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it('IT-CAM-001 カメラ起動の getUserMedia 引数と video への接続', async () => {
    const { container } = await mountCameraMode();
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(1);
    expect(env.camera.getUserMedia.mock.calls[0][0]).toEqual({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    const video = container.querySelector('video')!;
    expect(video.srcObject).toBe(env.camera.streams[0]);

    // 映像サイズ読み込み後に縦横比が映像に合う（縦画面 720x1280）
    env.video.width = 720;
    env.video.height = 1280;
    act(() => {
      video.dispatchEvent(new Event('loadedmetadata'));
    });
    const wrapper = container.querySelector<HTMLElement>('.camera-wrapper')!;
    expect(parseFloat(wrapper.style.getPropertyValue('--ar'))).toBeCloseTo(720 / 1280, 4);
  });

  it('IT-CAM-002 カメラ切替でトラック stop → facingMode 反転 → tracker.reset、ON/OFF は維持', async () => {
    wideCameraWithTwoInputs();
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle([CUP()]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    const [first] = env.camera.streams;

    fireEvent.click(switchButton());
    await settleAsync();
    first.tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);
    expect(env.camera.getUserMedia.mock.calls[1][0].video.facingMode).toEqual({ ideal: 'user' });
    expect(statusText()).toBe('● Collecting');

    await cycle([CUP()]); // トラッカーがリセットされ、新規扱い
    expect(galleryHeading()).toBe('Gallery 2 / 200');

    fireEvent.click(switchButton());
    await settleAsync();
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(3);
    expect(env.camera.getUserMedia.mock.calls[2][0].video.facingMode).toEqual({ ideal: 'environment' });
  });

  describe('IT-CAM-003 切替の競合', () => {
    it('IT-CAM-003 取得待ち中の切替は無視され、解決後にストリームが接続される', async () => {
      wideCameraWithTwoInputs();
      env.camera.holding = true;
      const { container } = await mountCameraMode({ ready: false });
      expect(env.camera.pending).toHaveLength(1);

      // 取得待ち中（切替ボタンが出ていれば押す）
      queryAllSwitch().forEach(b => fireEvent.click(b));
      expect(env.camera.getUserMedia).toHaveBeenCalledTimes(1);

      env.camera.holding = false;
      await act(async () => {
        env.camera.pending[0].resolve();
        await flush();
      });
      expect(container.querySelector('video')!.srcObject).toBe(env.camera.streams[0]);
      expect(switchButton()).toBeEnabled();
    });

    it('IT-CAM-003 カメラ起動後、2回目の取得待ち中にさらに切替を押しても getUserMedia は増えない', async () => {
      wideCameraWithTwoInputs();
      await mountCameraMode({ ready: false });
      env.camera.holding = true;

      fireEvent.click(switchButton());
      await settleAsync();
      expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);

      fireEvent.click(switchButton()); // 取得待ち中の切替
      await settleAsync();
      expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);
    });

    it('IT-CAM-003 古い要求のストリームが後から解決しても全トラック stop され、video には最新の要求のみ設定される', async () => {
      wideCameraWithTwoInputs();
      const { container } = await mountCameraMode({ ready: false });
      env.camera.holding = true;

      fireEvent.click(switchButton());
      await settleAsync();
      fireEvent.click(switchButton());
      await settleAsync();
      const requests = [...env.camera.pending];
      expect(requests.length).toBeGreaterThan(0);

      // 新しい要求から先に解決し、古い要求を後から解決する
      for (const p of [...requests].reverse()) {
        await act(async () => {
          p.resolve();
          await flush();
        });
      }
      const latest = requests.at(-1)!.stream;
      expect(container.querySelector('video')!.srcObject).toBe(latest);
      requests.slice(0, -1).forEach(p => p.stream.tracks.forEach(t => expect(t.stop).toHaveBeenCalled()));
      expect(latest.tracks.every(t => t.stop.mock.calls.length === 0)).toBe(true);
    });
  });

  describe.each([
    [1, ['videoinput'], false],
    [2, ['videoinput', 'videoinput'], true],
    [0, [], false],
    ['videoinput 1台 + audioinput 2台', ['videoinput', 'audioinput', 'audioinput'], false],
  ] as [number | string, string[], boolean][])('IT-CAM-004 切替ボタンの表示条件', (label, devices, shown) => {
    it(`IT-CAM-004 ${label} のとき切替ボタン表示=${shown}`, async () => {
      env.camera.devices = devices;
      await mountCameraMode();
      expect(queryAllSwitch().length).toBe(shown ? 1 : 0);
    });
  });

  describe.each([
    ['(a) navigator.mediaDevices が未定義', null, MESSAGES.E02, false],
    ['(b) NotAllowedError', cameraDeniedError('NotAllowedError', 'denied'), MESSAGES.E03, true],
    ['(c) NotFoundError', cameraDeniedError('NotFoundError', 'none'), MESSAGES.E04, true],
    ['(d) NotReadableError', cameraDeniedError('NotReadableError', 'busy'), MESSAGES.E05, true],
    ['(e) 未知のエラー', new Error('x'), MESSAGES.E05, true],
  ] as [string, Error | null, string, boolean][])('IT-CAM-005 カメラエラー種別ごとの表示', (label, err, message, hasDetail) => {
    it(`IT-CAM-005 ${label}`, async () => {
      const confirm = vi.spyOn(window, 'confirm');
      if (err === null) {
        Object.defineProperty(navigator, 'mediaDevices', { configurable: true, writable: true, value: undefined });
      } else {
        env.camera.getUserMedia.mockRejectedValue(err);
      }
      await mountApp();
      await clickMode('Live Camera');

      expect(screen.getByText(message)).toBeInTheDocument();
      const useUpload = screen.getByRole('button', { name: 'Use Upload Image' });

      // ERROR ログ
      expect(env.log.error.mock.calls.some(c => /ERROR/.test(String(c[0])))).toBe(true);
      if (hasDetail) {
        const text = env.log.error.mock.calls.map(c => c.join(' ')).join('\n');
        expect(text).toContain(err!.name);
        expect(text).toContain(err!.message);
      }

      fireEvent.click(useUpload);
      await settleAsync();
      expect(document.querySelector('.image-detector')).not.toBeNull(); // SCR-02
      expect(document.querySelector('.camera-mode')).toBeNull();
      expect(confirm).not.toHaveBeenCalled();
    });
  });

  it('IT-CAM-006 カメラエラーで自動クロップが停止し、開始不可になる（ギャラリーは保持）', async () => {
    wideCameraWithTwoInputs();
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle([CUP()]);
    expect(statusText()).toBe('● Collecting');

    env.camera.getUserMedia.mockRejectedValueOnce(cameraDeniedError('NotReadableError', 'busy'));
    fireEvent.click(switchButton());
    await settleAsync();

    expect(screen.getByText(MESSAGES.E05)).toBeInTheDocument();
    expect(statusText()).toBe('Error');
    expect(startButton()).toBeDisabled(); // Stop ではなく Start 表示 = OFF
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(zipButton()).toBeEnabled();
    expect(deleteAll()).toBeEnabled();
    expect(within(cards()[0]).getByRole('button', { name: /^Download / })).toBeEnabled();
    expect(within(cards()[0]).getByRole('button', { name: /^Delete / })).toBeEnabled();
  });

  it('IT-CAM-007 再生中にトラックが終了（onended）したら CAMERA_IN_USE 扱い（MSG-E05）で自動クロップ停止', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    expect(statusText()).toBe('● Collecting');

    act(() => {
      env.camera.streams[0].tracks[0].onended!();
    });
    expect(screen.getByText(MESSAGES.E05)).toBeInTheDocument();
    expect(statusText()).toBe('Error');
    expect(startButton()).toBeDisabled();
  });

  it('IT-CAM-008 表示優先順位: E01 > カメラエラー', async () => {
    env.camera.getUserMedia.mockRejectedValue(cameraDeniedError('NotAllowedError', 'denied'));
    await mountCameraMode({ ready: false });
    await respond({ type: 'error', phase: 'init', message: 'fetch failed' });

    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.E03)).toBeNull();
  });

  it('IT-CAM-008 表示優先順位: カメラエラー > W01、カメラエラー解消後に W01', async () => {
    wideCameraWithTwoInputs();
    await mountCameraMode();
    startAutoCrop('cup');
    await seedGallery(200);
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();

    env.camera.getUserMedia.mockRejectedValueOnce(cameraDeniedError('NotReadableError', 'busy'));
    fireEvent.click(switchButton());
    await settleAsync();
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.E05)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.W01)).toBeNull();

    fireEvent.click(switchButton()); // 再取得に成功 → カメラエラー解消
    await settleAsync();
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
  });

  it('IT-CAM-009 DLG-03: ギャラリーありで Upload Image に切り替える際の確認（キャンセル / OK）', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await appWithCrops(2);
    const cameraWorker = FakeWorker.last;
    const stream = env.camera.streams[0];
    const urls = cards().map(c => c.querySelector('img')!.getAttribute('src')!);
    expect(galleryHeading()).toBe('Gallery 2 / 200');

    await clickMode('Upload Image');
    expect(confirm).toHaveBeenCalledWith('Switching modes will discard 2 images in the gallery. Continue?');
    expect(document.querySelector('.camera-mode')).not.toBeNull();
    expect(modeButton('Live Camera')).toBeDisabled();
    expect(galleryHeading()).toBe('Gallery 2 / 200');
    expect(env.revokeObjectURL).not.toHaveBeenCalled();
    stream.tracks.forEach(t => expect(t.stop).not.toHaveBeenCalled());
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(1);

    confirm.mockReturnValue(true);
    await clickMode('Upload Image');
    expect(document.querySelector('.image-detector')).not.toBeNull();
    expect(document.querySelector('.camera-mode')).toBeNull();
    stream.tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
    expect(cameraWorker.terminate).toHaveBeenCalled();
    urls.forEach(u => expect(env.revokeObjectURL).toHaveBeenCalledWith(u));
  });

  it('IT-CAM-009 1件のときは "1 image" と表示される', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await appWithCrops(1);
    await clickMode('Upload Image');
    expect(confirm).toHaveBeenCalledWith('Switching modes will discard 1 image in the gallery. Continue?');
  });

  it('IT-CAM-010 ギャラリーが空のときは確認なしで切り替わる（全削除後も同様）', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await appWithCrops(1);

    fireEvent.click(deleteAll()); // DLG-01
    expect(confirm).toHaveBeenCalledTimes(1);
    await clickMode('Upload Image');
    expect(confirm).toHaveBeenCalledTimes(1); // モード切替では呼ばれない
    expect(document.querySelector('.image-detector')).not.toBeNull();

    await clickMode('Live Camera');
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(startButton()).toBeInTheDocument(); // Stop ではなく Start 表示 = OFF
    expect(screen.queryByRole('button', { name: /Stop auto-crop/ })).toBeNull();
  });

  it('IT-CAM-011 beforeunload はギャラリー ≥1 の間だけ登録される（DLG-02）', async () => {
    const fireUnload = () => {
      const ev = new Event('beforeunload', { cancelable: true });
      Object.defineProperty(ev, 'returnValue', { writable: true, value: undefined });
      window.dispatchEvent(ev);
      return ev;
    };
    const { unmount } = await mountCameraMode();
    startAutoCrop('cup');

    expect(fireUnload().defaultPrevented).toBe(false);

    await cycle([CUP()]);
    const ev = fireUnload();
    expect(ev.defaultPrevented).toBe(true);
    expect((ev as any).returnValue).toBe('');

    fireEvent.click(within(cards()[0]).getByRole('button', { name: /^Delete / }));
    expect(fireUnload().defaultPrevented).toBe(false);

    await cycle([cell(50)]);
    expect(fireUnload().defaultPrevented).toBe(true);
    unmount();
    expect(fireUnload().defaultPrevented).toBe(false);
  });

  describe('IT-CAM-012 アンマウントの後片付け（カメラ）', () => {
    it('IT-CAM-012(a) 起動済みでアンマウントすると全トラック stop・srcObject 解除', async () => {
      const { container, unmount } = await mountCameraMode();
      const video = container.querySelector('video')!;
      const stream = env.camera.streams[0];
      expect(video.srcObject).toBe(stream);

      unmount();
      stream.tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
      expect(video.srcObject).toBeNull();
    });

    it('IT-CAM-012(b) 取得待ち中にアンマウントし後から解決したストリームも停止される', async () => {
      env.camera.holding = true;
      const { container, unmount } = await mountCameraMode({ ready: false });
      const video = container.querySelector('video')!;
      expect(env.camera.pending).toHaveLength(1);

      unmount();
      await act(async () => {
        env.camera.pending[0].resolve();
        await flush();
      });
      env.camera.streams[0].tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
      expect(video.srcObject ?? null).toBeNull(); // 以降 video へ接続されない
    });
  });

  it('IT-CAM-013 初期表示は SCR-02 で、Live Camera 選択時にのみ getUserMedia が呼ばれる', async () => {
    await mountApp();
    expect(env.camera.getUserMedia).not.toHaveBeenCalled();
    expect(document.querySelector('.image-detector')).not.toBeNull();
    expect(screen.getByText(MESSAGES.I01)).toBeInTheDocument();

    await clickMode('Live Camera');
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByText(MESSAGES.I01)).toBeInTheDocument();
    const stream = env.camera.streams[0];

    await clickMode('Upload Image'); // ギャラリー空 → 確認なし
    stream.tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
    expect(screen.getByText(MESSAGES.I01)).toBeInTheDocument();
  });
});

describe('カメラ（タイマー進行あり）', () => {
  beforeEach(() => {
    installEnv({ fakeTimeouts: true });
  });
  afterEach(uninstallEnv);

  it('IT-CAM-008 表示優先順位: W01 > W02、W01 解消後に W02', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    await seedGallery(199);

    crop.mockRejectedValueOnce(new Error('crop failed'));
    await cycle([cell(199)]); // クロップ失敗 → W02
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W02)).toBeInTheDocument();

    await cycle([det('bottle', 0.9, [0.5, 0.5, 0.6, 0.6])]); // 200 件到達 → W01（W02 も有効なまま）
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.W02)).toBeNull();

    fireEvent.click(within(cards()[0]).getByRole('button', { name: /^Delete / })); // W01 解消
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W02)).toBeInTheDocument();
  });
});
