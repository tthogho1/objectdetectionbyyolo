/* eslint-disable @typescript-eslint/no-explicit-any */
// Integration test: Flow 3 Camera and mode switching (IT-CAM-001 to 013)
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
/** Switches to Live Camera in App, makes the Worker ready and crops n cups. */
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

describe('Camera and mode switching', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it('IT-CAM-001 getUserMedia arguments on camera start and connection to the video', async () => {
    const { container } = await mountCameraMode();
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(1);
    expect(env.camera.getUserMedia.mock.calls[0][0]).toEqual({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    const video = container.querySelector('video')!;
    expect(video.srcObject).toBe(env.camera.streams[0]);

    // After the video size loads, the aspect ratio matches the video (portrait 720x1280)
    env.video.width = 720;
    env.video.height = 1280;
    act(() => {
      video.dispatchEvent(new Event('loadedmetadata'));
    });
    const wrapper = container.querySelector<HTMLElement>('.camera-wrapper')!;
    expect(parseFloat(wrapper.style.getPropertyValue('--ar'))).toBeCloseTo(720 / 1280, 4);
  });

  it('IT-CAM-002 switching cameras stops tracks → flips facingMode → tracker.reset, and ON/OFF is kept', async () => {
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

    await cycle([CUP()]); // the tracker was reset, so this counts as new
    expect(galleryHeading()).toBe('Gallery 2 / 200');

    fireEvent.click(switchButton());
    await settleAsync();
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(3);
    expect(env.camera.getUserMedia.mock.calls[2][0].video.facingMode).toEqual({ ideal: 'environment' });
  });

  describe('IT-CAM-003 Races during switching', () => {
    it('IT-CAM-003 switching while a request is pending is ignored, and the stream is connected after it resolves', async () => {
      wideCameraWithTwoInputs();
      env.camera.holding = true;
      const { container } = await mountCameraMode({ ready: false });
      expect(env.camera.pending).toHaveLength(1);

      // Request pending (press the switch button if it is shown)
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

    it('IT-CAM-003 after the camera starts, pressing switch again while the 2nd request is pending does not add getUserMedia calls', async () => {
      wideCameraWithTwoInputs();
      await mountCameraMode({ ready: false });
      env.camera.holding = true;

      fireEvent.click(switchButton());
      await settleAsync();
      expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);

      fireEvent.click(switchButton()); // switch while the request is pending
      await settleAsync();
      expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);
    });

    it('IT-CAM-003 a stream from an old request that resolves later has all tracks stopped, and only the latest request is set on the video', async () => {
      wideCameraWithTwoInputs();
      const { container } = await mountCameraMode({ ready: false });
      env.camera.holding = true;

      fireEvent.click(switchButton());
      await settleAsync();
      fireEvent.click(switchButton());
      await settleAsync();
      const requests = [...env.camera.pending];
      expect(requests.length).toBeGreaterThan(0);

      // Resolve the new request first, then the old one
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
    ['1 videoinput + 2 audioinput', ['videoinput', 'audioinput', 'audioinput'], false],
  ] as [number | string, string[], boolean][])('IT-CAM-004 When the switch button is shown', (label, devices, shown) => {
    it(`IT-CAM-004 with ${label}, switch button shown=${shown}`, async () => {
      env.camera.devices = devices;
      await mountCameraMode();
      expect(queryAllSwitch().length).toBe(shown ? 1 : 0);
    });
  });

  describe.each([
    ['(a) navigator.mediaDevices is undefined', null, MESSAGES.E02, false],
    ['(b) NotAllowedError', cameraDeniedError('NotAllowedError', 'denied'), MESSAGES.E03, true],
    ['(c) NotFoundError', cameraDeniedError('NotFoundError', 'none'), MESSAGES.E04, true],
    ['(d) NotReadableError', cameraDeniedError('NotReadableError', 'busy'), MESSAGES.E05, true],
    ['(e) unknown error', new Error('x'), MESSAGES.E05, true],
  ] as [string, Error | null, string, boolean][])('IT-CAM-005 Display for each camera error type', (label, err, message, hasDetail) => {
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

      // ERROR log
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

  it('IT-CAM-006 a camera error stops auto-crop and prevents starting it (the gallery is kept)', async () => {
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
    expect(startButton()).toBeDisabled(); // shows Start, not Stop = OFF
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(zipButton()).toBeEnabled();
    expect(deleteAll()).toBeEnabled();
    expect(within(cards()[0]).getByRole('button', { name: /^Download / })).toBeEnabled();
    expect(within(cards()[0]).getByRole('button', { name: /^Delete / })).toBeEnabled();
  });

  it('IT-CAM-007 a track ending during playback (onended) is treated as CAMERA_IN_USE (MSG-E05) and stops auto-crop', async () => {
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

  it('IT-CAM-008 display priority: E01 > camera error', async () => {
    env.camera.getUserMedia.mockRejectedValue(cameraDeniedError('NotAllowedError', 'denied'));
    await mountCameraMode({ ready: false });
    await respond({ type: 'error', phase: 'init', message: 'fetch failed' });

    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.E03)).toBeNull();
  });

  it('IT-CAM-008 display priority: camera error > W01, then W01 once the camera error clears', async () => {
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

    fireEvent.click(switchButton()); // the new request succeeds → camera error clears
    await settleAsync();
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
  });

  it('IT-CAM-009 DLG-03: confirmation when switching to Upload Image with a non-empty gallery (Cancel / OK)', async () => {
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

  it('IT-CAM-009 with 1 item, "1 image" is shown', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await appWithCrops(1);
    await clickMode('Upload Image');
    expect(confirm).toHaveBeenCalledWith('Switching modes will discard 1 image in the gallery. Continue?');
  });

  it('IT-CAM-010 with an empty gallery, switches without confirmation (also after deleting all)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await appWithCrops(1);

    fireEvent.click(deleteAll()); // DLG-01
    expect(confirm).toHaveBeenCalledTimes(1);
    await clickMode('Upload Image');
    expect(confirm).toHaveBeenCalledTimes(1); // not called for the mode switch
    expect(document.querySelector('.image-detector')).not.toBeNull();

    await clickMode('Live Camera');
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(2);
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(startButton()).toBeInTheDocument(); // shows Start, not Stop = OFF
    expect(screen.queryByRole('button', { name: /Stop auto-crop/ })).toBeNull();
  });

  it('IT-CAM-011 beforeunload is registered only while the gallery has ≥1 item (DLG-02)', async () => {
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

  describe('IT-CAM-012 Cleanup on unmount (camera)', () => {
    it('IT-CAM-012(a) unmounting after the camera has started stops all tracks and clears srcObject', async () => {
      const { container, unmount } = await mountCameraMode();
      const video = container.querySelector('video')!;
      const stream = env.camera.streams[0];
      expect(video.srcObject).toBe(stream);

      unmount();
      stream.tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
      expect(video.srcObject).toBeNull();
    });

    it('IT-CAM-012(b) a stream that resolves after unmounting during a pending request is also stopped', async () => {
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
      expect(video.srcObject ?? null).toBeNull(); // not connected to the video afterward
    });
  });

  it('IT-CAM-013 the initial view is SCR-02, and getUserMedia is called only when Live Camera is selected', async () => {
    await mountApp();
    expect(env.camera.getUserMedia).not.toHaveBeenCalled();
    expect(document.querySelector('.image-detector')).not.toBeNull();
    expect(screen.getByText(MESSAGES.I01)).toBeInTheDocument();

    await clickMode('Live Camera');
    expect(env.camera.getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByText(MESSAGES.I01)).toBeInTheDocument();
    const stream = env.camera.streams[0];

    await clickMode('Upload Image'); // empty gallery → no confirmation
    stream.tracks.forEach(t => expect(t.stop).toHaveBeenCalled());
    expect(screen.getByText(MESSAGES.I01)).toBeInTheDocument();
  });
});

describe('Camera (with timers advancing)', () => {
  beforeEach(() => {
    installEnv({ fakeTimeouts: true });
  });
  afterEach(uninstallEnv);

  it('IT-CAM-008 display priority: W01 > W02, then W02 once W01 clears', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    await seedGallery(199);

    crop.mockRejectedValueOnce(new Error('crop failed'));
    await cycle([cell(199)]); // crop fails → W02
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W02)).toBeInTheDocument();

    await cycle([det('bottle', 0.9, [0.5, 0.5, 0.6, 0.6])]); // reaches 200 items → W01 (W02 is still active)
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.W02)).toBeNull();

    fireEvent.click(within(cards()[0]).getByRole('button', { name: /^Delete / })); // clears W01
    expect(banners()).toHaveLength(1);
    expect(screen.getByText(MESSAGES.W02)).toBeInTheDocument();
  });
});
