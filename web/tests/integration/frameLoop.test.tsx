/* eslint-disable @typescript-eslint/no-explicit-any */
// Integration test: Flow 1 Frame loop and auto-crop (IT-LOOP-001 to 019)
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

describe('Frame loop and auto-crop', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it('IT-LOOP-001 with auto-crop ON, detections are cropped from the bitmap of the same frame', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await tick();

    expect(env.createImageBitmap).toHaveBeenCalledTimes(1);
    const bitmap = env.bitmaps[0];
    const d = lastDetect();
    expect(typeof d.frameId).toBe('number');
    // The inference canvas is drawn from the same bitmap too
    expect(env.ctx.drawImage.mock.calls[0][0]).toBe(bitmap);

    await respond({ type: 'detections', frameId: d.frameId, detections: [CUP()] });

    expect(crop).toHaveBeenCalledTimes(1);
    expect(crop).toHaveBeenCalledWith(bitmap, [0.1, 0.1, 0.4, 0.5]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    // capturedAt = frame capture time (fixed BASE_TIME = 15:30:12.123)
    expect(screen.getByRole('button', downloadName('cup_20261204-153012-123_90.jpg'))).toBeInTheDocument();
    expect(cards()[0].querySelector('.gallery-time')).toHaveTextContent('15:30:12');
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  describe.each([false, true])('IT-LOOP-002 Does not send the next detect before a response (auto-crop ON=%s)', on => {
    it(`IT-LOOP-002 one frame in progress at a time (ON=${on})`, async () => {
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

  it('IT-LOOP-003 no bitmap is created while auto-crop is OFF', async () => {
    await mountCameraMode();
    selectClass('cup');

    await cycle([CUP()]);
    await cycle([CUP()]);
    await cycle([CUP()]);
    expect(env.createImageBitmap).not.toHaveBeenCalled();
    expect(crop).not.toHaveBeenCalled();
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(document.querySelectorAll('.bbox')).toHaveLength(1); // the boxes are updated
    expect(env.ctx.drawImage.mock.calls.every(c => c[0] instanceof HTMLVideoElement)).toBe(true);

    clickStart();
    await cycle([CUP()]);
    await cycle([CUP()]);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(2);

    clickStop();
    await cycle([CUP()]);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(2);
  });

  it('IT-LOOP-004 responses with an old frameId are ignored', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;
    await tick();
    const n = lastDetect().frameId;
    const bitmap = env.bitmaps[0];

    // 1. Old frameId
    await respond({ type: 'detections', frameId: n - 1, detections: [CUP()] });
    await tick();
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(crop).not.toHaveBeenCalled();
    expect(w.detects).toHaveLength(1);
    expect(bitmap.close).not.toHaveBeenCalled();
    expect(env.log.warn).toHaveBeenCalledTimes(1);

    // 2. No frameId
    await respond({ type: 'detections', detections: [CUP()] });
    await tick();
    expect(crop).not.toHaveBeenCalled();
    expect(w.detects).toHaveLength(1);
    expect(bitmap.close).not.toHaveBeenCalled();
    expect(env.log.warn).toHaveBeenCalledTimes(2);

    // 3. Correct response
    await respond({ type: 'detections', frameId: n, detections: [CUP()] });
    expect(crop).toHaveBeenCalledTimes(1);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    await tick();
    expect(w.detects).toHaveLength(2);
    await tick();
    expect(w.detects).toHaveLength(2); // the next detect is sent exactly once
  });

  it('IT-LOOP-005 closes the bitmap after a detection error and continues with the next frame', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;

    await cycleError('boom');
    expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    expect(env.log.warn).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();

    await cycle([CUP()]); // step 2: the next detect is sent
    expect(w.detects).toHaveLength(2);
    expect(crop).toHaveBeenCalledTimes(1);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('IT-LOOP-005 an error with a mismatched frameId is ignored (in-flight kept, no next-frame request)', async () => {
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

  it('IT-LOOP-006 30 consecutive detection failures lead to the error state (29 continue)', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const w = FakeWorker.last;

    for (let i = 0; i < 29; i++) await cycleError();
    expect(screen.queryByText(MESSAGES.E01)).toBeNull();
    await tick();
    expect(w.detects).toHaveLength(30); // the next detect is sent even after the 29th

    await respond({ type: 'error', phase: 'detect', frameId: lastDetect().frameId, message: 'boom' });
    expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
    expect(statusText()).toBe('Error');
    expect(startButton()).toBeDisabled();

    const n = w.detects.length;
    await tick();
    await tick();
    expect(w.detects).toHaveLength(n);
  });

  it('IT-LOOP-007 receiving detections resets the failure counter', async () => {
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

  describe('IT-LOOP-008 The bitmap is always closed on every path', () => {
    it('IT-LOOP-008(a) nothing new (only non-target classes)', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      await cycle([PERSON()]);
      expect(env.bitmaps).toHaveLength(1);
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    });

    it('IT-LOOP-008(b) new objects: not closed until both crops finish', async () => {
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

    it('IT-LOOP-008(c) crop failure (reject)', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      crop.mockRejectedValueOnce(new Error('crop failed'));
      await cycle([CUP()]);
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
    });

    it('IT-LOOP-008(d) auto-crop is OFF by the time of the response', async () => {
      await mountCameraMode();
      startAutoCrop('cup');
      await tick();
      const { frameId } = lastDetect();
      clickStop();
      await respond({ type: 'detections', frameId, detections: [CUP()] });
      expect(env.bitmaps[0].close).toHaveBeenCalledTimes(1);
      expect(crop).not.toHaveBeenCalled();
    });

    it('IT-LOOP-008(e) 0 remaining slots', async () => {
      await mountCameraMode();
      startAutoCrop('cup', 'bottle');
      await seedGallery(199);
      const pending = holdCrops();
      await cycle([cell(199)]); // frame A: held → 0 remaining slots
      expect(pending).toHaveLength(1);
      await cycle([BOTTLE()]); // frame B: 0 remaining slots → no crop
      expect(pending).toHaveLength(1);
      const [seed, a, b] = env.bitmaps;
      expect(b.close).toHaveBeenCalledTimes(1);
      expect(a.close).not.toHaveBeenCalled();

      await settle(() => pending[0].resolve());
      [seed, a, b].forEach(bm => expect(bm.close).toHaveBeenCalledTimes(1));
    });
  });

  it('IT-LOOP-009 stops automatically at the limit and shows a notice', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await seedGallery(199);
    expect(galleryHeading()).toBe('Gallery 199 / 200');

    await cycle([cell(199)]);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(statusText()).toBe('Limit reached');
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
    expect(startButton()).toBeDisabled(); // auto-crop is OFF (shows Start, not Stop)

    const bitmaps = env.createImageBitmap.mock.calls.length;
    const crops = crop.mock.calls.length;
    await cycle([det('cup', 0.9, [0.5, 0.5, 0.55, 0.55])]);
    await cycle([det('cup', 0.9, [0.7, 0.7, 0.75, 0.75])]);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(crop).toHaveBeenCalledTimes(crops);
    expect(env.createImageBitmap).toHaveBeenCalledTimes(bitmaps);
  });

  it('IT-LOOP-010 never exceeds the limit even during parallel crops', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    await seedGallery(198);
    const pending = holdCrops();

    await cycle([cell(198), cell(199)]); // frame A (held)
    expect(pending).toHaveLength(2);
    const w = FakeWorker.last;
    const detectsBefore = w.detects.length;

    await cycle([cell(0, 'bottle'), cell(1, 'bottle')]); // frame B (while A is held)
    expect(w.detects.length).toBe(detectsBefore + 1); // the next detect is sent without waiting for the crops
    expect(pending).toHaveLength(2); // no additional cropToJpeg
    const [, , b] = env.bitmaps;
    expect(b.close).toHaveBeenCalledTimes(1);

    await settle(() => pending.forEach(p => p.resolve()));
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
  });

  it('IT-LOOP-013 the class and threshold filter agrees between crop targets and highlighted boxes', async () => {
    await mountCameraMode();
    startAutoCrop('cup'); // the threshold is the default 0.50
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

  it('IT-LOOP-013 a cup exactly at the threshold (0.50) is a target', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle([det('cup', 0.5, [0.2, 0.2, 0.5, 0.6])]);
    expect(crop).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.bbox-highlight')).toHaveLength(1);
  });

  it('IT-LOOP-014 crops in progress finish even after stopping', async () => {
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

  it('IT-LOOP-015 unmounting terminates the Worker, cancels rAF and closes the in-flight bitmap', async () => {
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
    expect(env.log.error).not.toHaveBeenCalled(); // no React warning
  });

  it('IT-LOOP-015 frameIds do not repeat under StrictMode (effects run twice)', async () => {
    await mountCameraMode({ strict: true });
    startAutoCrop('cup');
    const ids = [await cycle([]), await cycle([]), await cycle([])];
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(FakeWorker.instances.length).toBeGreaterThanOrEqual(2);
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalled();
  });

  it('IT-LOOP-016 when createImageBitmap fails, drops the frame and continues', async () => {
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
    expect(lastDetect().frameId).not.toBe(1); // not reused
    expect(screen.queryByRole('alert')).toBeNull();

    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [CUP()] });
    expect(galleryHeading()).toBe('Gallery 1 / 200');
  });

  describe('IT-LOOP-017 Cannot start when model initialization fails', () => {
    it('IT-LOOP-017 an init error shows MSG-E01, prevents starting, and no detect is sent', async () => {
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

    it('IT-LOOP-017 the Worker onerror event also gives status=error', async () => {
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
  ])('IT-LOOP-018 format of the detect message (video %ix%i → inference %ix%i)', async (vw, vh, w, h) => {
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

  it('IT-LOOP-019 WARN logs on errors include the frameId, and images and detection results are never logged', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    const { info, warn, error, debug } = env.log;
    [info, warn, error, debug].forEach(s => s.mockClear()); // exclude INFO logs from setup

    // 10 normal frames (1 of them with a successful crop)
    await cycle([cell(0)]);
    for (let i = 0; i < 9; i++) await cycle([]);
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();

    // 1 detection error
    await cycleError('boom');
    expect(warn).toHaveBeenCalledTimes(1);
    // 1 crop failure
    crop.mockRejectedValueOnce(new Error('crop failed'));
    await cycle([cell(100)]);
    expect(warn).toHaveBeenCalledTimes(2);
    // 1 old frameId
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

describe('Frame loop (with timers advancing)', () => {
  beforeEach(() => {
    installEnv({ fakeTimeouts: true });
  });
  afterEach(uninstallEnv);

  it('IT-LOOP-011 when some crops fail, shows MSG-W02, adds the successful ones and continues', async () => {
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
    await cycle([CUP(), BOTTLE()]); // the next frame is processed
    expect(w.detects.length).toBe(before + 1);
    expect(crop).toHaveBeenCalledTimes(2); // the failed object is not cropped again
    expect(galleryHeading()).toBe('Gallery 1 / 200');
  });
});

describe('IT-LOOP-012 Only new appearances are cropped (with the tracker)', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it.each([
    [15, 2],
    [14, 1],
  ])('IT-LOOP-012 cup for 3 frames → missing for %i frames → reappears, gallery has %i item(s)', async (missing, expected) => {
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
      // Newest first: the 2nd crop is at the front (15:30:22.123)
      const first = cards()[0];
      expect(
        within(first).getByRole('button', downloadName('cup_20261204-153022-123_90.jpg'))
      ).toBeInTheDocument();
    }
  });
});
