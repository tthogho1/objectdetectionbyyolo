/* eslint-disable @typescript-eslint/no-explicit-any */
// 結合テスト共通ヘルパー（Worker / カメラ / rAF / createImageBitmap / canvas / URL / crypto / 時刻 のフェイク）。
// 注意: cropToJpeg のモジュールモックは「各テストファイル先頭の vi.mock('../../src/lib/crop', ...)」で行う。
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { vi, type Mock } from 'vitest';
import { DEFAULT_MODEL } from '../../src/constants';
import CameraMode from '../../src/components/CameraMode';
import { cropToJpeg } from '../../src/lib/crop';
import type { Detection, GalleryItem } from '../../src/types';

// ---------------------------------------------------------------- Worker フェイク
export class FakeWorker {
  static instances: FakeWorker[] = [];
  static get last(): FakeWorker {
    return FakeWorker.instances[FakeWorker.instances.length - 1];
  }
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  posted: { msg: any; transfer?: Transferable[] }[] = [];
  terminate = vi.fn();
  constructor(public url?: unknown, public opts?: unknown) {
    FakeWorker.instances.push(this);
  }
  postMessage(msg: any, transfer?: Transferable[]) {
    this.posted.push({ msg, transfer });
  }
  emit(data: unknown) {
    this.onmessage?.({ data });
  }
  get detects() {
    return this.posted.filter(p => p.msg.type === 'detect');
  }
}

// ---------------------------------------------------------------- 環境
export interface FakeBitmap {
  id: number;
  width: number;
  height: number;
  close: Mock;
}
export interface FakeTrack {
  stop: Mock;
  onended: (() => void) | null;
  getSettings: () => { width: number; height: number };
}
export interface FakeStream {
  id: number;
  tracks: FakeTrack[];
  getTracks: () => FakeTrack[];
  getVideoTracks: () => FakeTrack[];
}

export const BASE_TIME = new Date(2026, 11, 4, 15, 30, 12, 123).getTime();

interface Env {
  raf: Map<number, FrameRequestCallback>;
  cancelAnimationFrame: Mock;
  createImageBitmap: Mock;
  bitmaps: FakeBitmap[];
  ctx: { clearRect: Mock; drawImage: Mock; getImageData: Mock };
  video: { readyState: number; width: number; height: number };
  camera: {
    getUserMedia: Mock;
    enumerateDevices: Mock;
    devices: string[];
    streams: FakeStream[];
    holding: boolean;
    pending: { stream: FakeStream; resolve: () => void; reject: (e: unknown) => void }[];
  };
  createObjectURL: Mock;
  revokeObjectURL: Mock;
  log: { info: Mock; warn: Mock; error: Mock; debug: Mock };
}

export let env: Env = undefined as unknown as Env;

let restores: (() => void)[] = [];
const patch = (obj: any, key: string, desc: PropertyDescriptor) => {
  const original = Object.getOwnPropertyDescriptor(obj, key);
  Object.defineProperty(obj, key, { configurable: true, ...desc });
  restores.push(() => {
    if (original) Object.defineProperty(obj, key, original);
    else delete obj[key];
  });
};

let streamSeq = 0;
export function makeStream(): FakeStream {
  const tracks: FakeTrack[] = [{ stop: vi.fn(), onended: null, getSettings: () => ({ width: 1280, height: 720 }) }];
  return { id: ++streamSeq, tracks, getTracks: () => tracks, getVideoTracks: () => tracks };
}

export const cropResult = () => ({ blob: new Blob(['x'], { type: 'image/jpeg' }), width: 100, height: 100 });

/** @param fakeTimeouts true のとき setTimeout / clearTimeout も偽装する（TRANSIENT_MESSAGE_MS などの検証用） */
export function installEnv(opts: { fakeTimeouts?: boolean; videoInputs?: number } = {}): Env {
  restores = [];
  FakeWorker.instances = [];
  streamSeq = 0;
  vi.useFakeTimers({ toFake: opts.fakeTimeouts ? ['Date', 'setTimeout', 'clearTimeout'] : ['Date'] });
  vi.setSystemTime(BASE_TIME);

  const raf = new Map<number, FrameRequestCallback>();
  let rafSeq = 0;
  const cancelAnimationFrame = vi.fn((id: number) => void raf.delete(id));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = ++rafSeq;
    raf.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame);
  vi.stubGlobal('Worker', FakeWorker);

  const bitmaps: FakeBitmap[] = [];
  const createImageBitmap = vi.fn(async () => {
    const b: FakeBitmap = { id: bitmaps.length + 1, width: 1280, height: 720, close: vi.fn() };
    bitmaps.push(b);
    return b;
  });
  vi.stubGlobal('createImageBitmap', createImageBitmap);

  const ctx = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })),
  };
  const getContext = vi.fn(() => ctx);
  patch(HTMLCanvasElement.prototype, 'getContext', { writable: true, value: getContext });

  const video = { readyState: 4, width: 1280, height: 720 };
  patch(HTMLMediaElement.prototype, 'readyState', { get: () => video.readyState });
  patch(HTMLVideoElement.prototype, 'videoWidth', { get: () => video.width });
  patch(HTMLVideoElement.prototype, 'videoHeight', { get: () => video.height });
  if (!('srcObject' in HTMLMediaElement.prototype)) {
    const store = new WeakMap<object, unknown>();
    patch(HTMLMediaElement.prototype, 'srcObject', {
      get() {
        return store.get(this) ?? null;
      },
      set(v: unknown) {
        store.set(this, v);
      },
    });
  }

  const camera: Env['camera'] = {
    getUserMedia: vi.fn(),
    enumerateDevices: vi.fn(),
    devices: Array.from({ length: opts.videoInputs ?? 1 }, () => 'videoinput'),
    streams: [],
    holding: false,
    pending: [],
  };
  camera.getUserMedia.mockImplementation(() => {
    const s = makeStream();
    camera.streams.push(s);
    if (!camera.holding) return Promise.resolve(s);
    return new Promise((resolve, reject) => camera.pending.push({ stream: s, resolve: () => resolve(s), reject }));
  });
  camera.enumerateDevices.mockImplementation(async () => camera.devices.map(kind => ({ kind })));
  patch(navigator, 'mediaDevices', {
    writable: true,
    value: { getUserMedia: camera.getUserMedia, enumerateDevices: camera.enumerateDevices },
  });

  let urlSeq = 0;
  const createObjectURL = vi.fn(() => `blob:test-${++urlSeq}`);
  const revokeObjectURL = vi.fn();
  patch(URL, 'createObjectURL', { writable: true, value: createObjectURL });
  patch(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURL });

  let uuidSeq = 0;
  vi.stubGlobal('crypto', { randomUUID: () => `uuid-${++uuidSeq}` });

  if (vi.isMockFunction(cropToJpeg)) {
    (cropToJpeg as unknown as Mock).mockReset();
    (cropToJpeg as unknown as Mock).mockImplementation(async () => cropResult());
  }

  const log = {
    info: vi.spyOn(console, 'info').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
    debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
  } as unknown as Env['log'];

  env = { raf, cancelAnimationFrame, createImageBitmap, bitmaps, ctx, video, camera, createObjectURL, revokeObjectURL, log };
  return env;
}

export function uninstallEnv(): void {
  cleanup(); // アンマウント（後片付け処理がモックを使うため、復元より先に行う）
  restores.reverse().forEach(fn => fn());
  restores = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWorker.instances = [];
}

// ---------------------------------------------------------------- 非同期の進め方
export async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

/** rAF を1コマ進める（キュー済みコールバックをすべて実行し、Promise を解決させる）。 */
export async function tick(): Promise<void> {
  await act(async () => {
    const cbs = [...env.raf.values()];
    env.raf.clear();
    cbs.forEach(cb => cb(0));
    await flush();
  });
}

export async function respond(msg: unknown): Promise<void> {
  await act(async () => {
    FakeWorker.last.emit(msg);
    await flush();
  });
}

export const lastDetect = () => FakeWorker.last.detects.at(-1)!.msg as {
  type: 'detect';
  frameId: number;
  imageData: Uint8Array;
  width: number;
  height: number;
};

/** 1フレーム進めて、送信された detect に detections を返す。frameId を返す。 */
export async function cycle(dets: Detection[]): Promise<number> {
  const before = FakeWorker.last.detects.length;
  await tick();
  if (FakeWorker.last.detects.length !== before + 1) throw new Error('detect was not sent');
  const { frameId } = lastDetect();
  await respond({ type: 'detections', frameId, detections: dets });
  return frameId;
}

/** 1フレーム進めて、送信された detect に error(phase=detect) を返す。 */
export async function cycleError(message = 'boom'): Promise<number> {
  const before = FakeWorker.last.detects.length;
  await tick();
  if (FakeWorker.last.detects.length !== before + 1) throw new Error('detect was not sent');
  const { frameId } = lastDetect();
  await respond({ type: 'error', phase: 'detect', frameId, message });
  return frameId;
}

export const ready = () => respond({ type: 'ready' });

// ---------------------------------------------------------------- 描画
export async function mountCameraMode(opts: { strict?: boolean; ready?: boolean } = {}) {
  const onGalleryCountChange = vi.fn();
  const onSwitchToImage = vi.fn();
  const ui = <CameraMode model={DEFAULT_MODEL} onGalleryCountChange={onGalleryCountChange} onSwitchToImage={onSwitchToImage} />;
  const view = render(opts.strict ? <StrictMode>{ui}</StrictMode> : ui);
  await act(async () => {
    await flush();
  });
  if (opts.ready !== false) await ready();
  return { ...view, onGalleryCountChange, onSwitchToImage };
}

export const selectClass = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
export const clickStart = () => fireEvent.click(screen.getByRole('button', { name: /Start auto-crop/ }));
export const clickStop = () => fireEvent.click(screen.getByRole('button', { name: /Stop auto-crop/ }));
export const toggleButton = () => screen.getByRole('button', { name: /(Start|Stop) auto-crop/ });
export function startAutoCrop(...classes: string[]) {
  classes.forEach(selectClass);
  clickStart();
}
export const statusText = () => document.querySelector('.panel-status > span')?.textContent ?? '';
export const galleryHeading = () => screen.getByRole('heading', { name: /^Gallery/ }).textContent;
export const cards = () => [...document.querySelectorAll<HTMLElement>('.gallery-card')];
export const banners = () => [...document.querySelectorAll<HTMLElement>('.status-banner')];
export const setThreshold = (v: number) =>
  fireEvent.change(screen.getByRole('slider'), { target: { value: String(v) } });

// ---------------------------------------------------------------- データ
export const det = (label: string, confidence: number, bbox: Detection['bbox']): Detection => ({
  label,
  confidence,
  bbox,
});
export const CUP = (): Detection => det('cup', 0.9, [0.1, 0.1, 0.4, 0.5]);
export const BOTTLE = (): Detection => det('bottle', 0.8, [0.6, 0.2, 0.8, 0.7]);
export const PERSON = (): Detection => det('person', 0.7, [0.3, 0.1, 0.9, 0.95]);
/** 互いに重ならない 200 個のセル（IoU=0）。 */
export const cell = (i: number, label = 'cup', confidence = 0.9): Detection => {
  const x = 0.01 + (i % 15) * 0.065;
  const y = 0.01 + Math.floor(i / 15) * 0.07;
  return det(label, confidence, [x, y, x + 0.05, y + 0.05]);
};
export const cells = (from: number, to: number, label = 'cup') =>
  Array.from({ length: to - from }, (_, k) => cell(from + k, label));

/** 自動クロップ ON の状態で、n 件のクロップを1フレームで投入する。 */
export async function seedGallery(n: number, label = 'cup') {
  await cycle(cells(0, n, label));
}

/** cropToJpeg を保留にし、テストから完了/失敗させる。 */
export function holdCrops() {
  const pending: { bbox: unknown; resolve: () => void; reject: (e?: unknown) => void }[] = [];
  (cropToJpeg as unknown as Mock).mockImplementation(
    (_b: unknown, bbox: unknown) =>
      new Promise((resolve, reject) => pending.push({ bbox, resolve: () => resolve(cropResult()), reject }))
  );
  return pending;
}

export async function settle(fn: () => void | Promise<void>) {
  await act(async () => {
    await fn();
    await flush();
  });
}

export function galleryItem(n: number, over: Partial<GalleryItem> = {}): GalleryItem {
  return {
    id: `id-${n}`,
    blob: new Blob(['x'], { type: 'image/jpeg' }),
    objectUrl: `blob:test-${n}`,
    label: 'cup',
    confidence: 0.9,
    capturedAt: BASE_TIME + n * 1000,
    fileName: `cup_2026120${n}-153012-123_90.jpg`,
    width: 10,
    height: 10,
    ...over,
  };
}

export function spyAnchorClicks() {
  const clicks: { href: string | null; download: string | null; anchor: HTMLAnchorElement }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.getAttribute('href'), download: this.getAttribute('download'), anchor: this });
  });
  return clicks;
}

export const beforeUnloadCalls = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(c => c[0] === 'beforeunload');
