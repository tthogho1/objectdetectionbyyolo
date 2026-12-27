// Integration test: model switching (IT-MODEL-001 to 010)
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import { DETECT_ERROR_LIMIT, MODELS } from '../../src/constants';
import { MESSAGES } from '../../src/messages';
import {
  CUP,
  FakeWorker,
  cycle,
  flush,
  galleryHeading,
  installEnv,
  lastDetect,
  ready,
  respond,
  startAutoCrop,
  tick,
  uninstallEnv,
} from './helpers';

vi.mock('../../src/lib/crop', () => ({ cropToJpeg: vi.fn() }));

const selector = () => screen.getByRole<HTMLSelectElement>('combobox', { name: /Model/ });
const boxes = () => document.querySelectorAll('.results li').length;
const switchTo = async (id: string) => {
  await act(async () => {
    fireEvent.change(selector(), { target: { value: id } });
    await flush();
  });
};
const mountCamera = async () => {
  render(<App />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Live Camera' }));
    await flush();
  });
  await ready();
};

type FakeImage = { onload: () => void; onerror: () => void };
let lastImage: FakeImage;
const stubImage = () =>
  vi.stubGlobal('Image', function () {
    const img = document.createElement('img');
    Object.defineProperty(img, 'naturalWidth', { value: 64 });
    Object.defineProperty(img, 'naturalHeight', { value: 48 });
    lastImage = img as unknown as FakeImage;
    return img;
  });
const selectFile = () =>
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
  });
const fireImage = (event: keyof FakeImage) =>
  act(async () => {
    lastImage[event]();
    await flush();
  });

beforeEach(() => void installEnv());
afterEach(() => uninstallEnv());

describe('Model switching', () => {
  it('IT-MODEL-001 the default is YOLO11n and both models can be selected', () => {
    render(<App />);
    expect(selector().value).toBe('11n');
    expect([...selector().options].map(o => o.text)).toEqual(['YOLOv8n', 'YOLO11n']);
    expect(FakeWorker.last.posted[0].msg).toEqual({ type: 'init', modelPath: MODELS['11n'].path, modelType: '11n' });
  });

  it('IT-MODEL-002 camera: switching recreates the Worker, and no detect is sent before ready', async () => {
    await mountCamera();
    await cycle([CUP()]);
    const old = FakeWorker.last;
    await switchTo('v8n');
    const next = FakeWorker.last;
    expect(next).not.toBe(old);
    expect(old.terminate).toHaveBeenCalledTimes(1);
    expect(next.posted.map(p => p.msg)).toEqual([{ type: 'init', modelPath: MODELS.v8n.path, modelType: 'v8n' }]);
    await tick();
    expect(next.detects).toHaveLength(0);
    await ready();
    await tick();
    expect(next.detects).toHaveLength(1);
  });

  it('IT-MODEL-003 camera: tracking is reset, and the gallery and auto-crop are kept', async () => {
    await mountCamera();
    startAutoCrop('cup');
    await cycle([CUP()]);
    await cycle([CUP()]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    await switchTo('v8n');
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    await ready();
    await cycle([CUP()]);
    expect(galleryHeading()).toBe('Gallery 2 / 200');
  });

  it('IT-MODEL-004 shows the inference time and clears it on a switch', async () => {
    await mountCamera();
    await tick();
    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [], inferenceMs: 123.4 });
    expect(screen.getByText('Inference: 123 ms')).toBeInTheDocument();
    await switchTo('v8n');
    expect(screen.getByText('Inference: –')).toBeInTheDocument();
  });

  it('IT-MODEL-005 image: re-detects the same image exactly once after a switch', async () => {
    stubImage();
    render(<App />);
    await ready();
    selectFile();
    await fireImage('onload');
    expect(FakeWorker.last.detects).toHaveLength(1);
    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [CUP()], inferenceMs: 10 });
    expect(boxes()).toBe(1);
    // Boxes are drawn inside an element the same size as the image (excluding the file button and margins)
    const frame = document.querySelector('.overlay')!.parentElement!;
    expect(frame).toHaveClass('image-frame');
    expect([...frame.children].map(e => e.tagName)).toEqual(['IMG', 'DIV']);

    await switchTo('v8n');
    expect(boxes()).toBe(0);
    expect(FakeWorker.last.detects).toHaveLength(0);
    await ready();
    expect(FakeWorker.last.detects).toHaveLength(1);
    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [CUP(), CUP()], inferenceMs: 10 });
    expect(boxes()).toBe(2);
  });

  it('IT-MODEL-006 after a load failure, selecting another model recovers', async () => {
    render(<App />);
    await switchTo('v8n');
    await respond({ type: 'error', phase: 'init', message: 'HTTP 404' });
    expect(screen.getByText(MESSAGES.E01)).toBeInTheDocument();
    await switchTo('11n');
    expect(screen.queryByText(MESSAGES.E01)).toBeNull();
    await ready();
    expect(document.querySelector<HTMLInputElement>('input[type=file]')!.disabled).toBe(false);
  });

  it('IT-MODEL-007 image: if the image becomes ready while the model is loading, detects exactly once after ready', async () => {
    stubImage();
    render(<App />);
    await ready();
    selectFile();
    await switchTo('v8n');
    await fireImage('onload');
    expect(FakeWorker.last.detects).toHaveLength(0);
    await ready();
    expect(FakeWorker.last.detects).toHaveLength(1);
  });

  it('IT-MODEL-008 image: selecting an image that cannot be opened clears the previous result, and switching does not re-detect', async () => {
    stubImage();
    render(<App />);
    await ready();
    selectFile();
    await fireImage('onload');
    await respond({ type: 'detections', frameId: lastDetect().frameId, detections: [CUP()] });
    expect(boxes()).toBe(1);
    selectFile();
    await fireImage('onerror');
    expect(screen.getByText(MESSAGES.E07)).toBeInTheDocument();
    expect(boxes()).toBe(0);
    await switchTo('v8n');
    await ready();
    expect(FakeWorker.last.detects).toHaveLength(0);
  });

  it('IT-MODEL-009 image: repeated detection failures are not treated as a model load failure', async () => {
    stubImage();
    render(<App />);
    await ready();
    for (let i = 0; i < DETECT_ERROR_LIMIT + 1; i++) {
      selectFile();
      await fireImage('onload');
      await respond({ type: 'error', phase: 'detect', frameId: lastDetect().frameId, message: 'boom' });
    }
    expect(screen.getByText(MESSAGES.E07)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.E01)).toBeNull();
    expect(document.querySelector<HTMLInputElement>('input[type=file]')!.disabled).toBe(false);
  });

  it('IT-MODEL-010 image: when another image is selected during detection, ignores the previous results and errors', async () => {
    stubImage();
    render(<App />);
    await ready();
    selectFile();
    await fireImage('onload');
    const first = lastDetect().frameId;
    selectFile();
    expect(screen.queryByText('Detecting…')).toBeNull();
    await fireImage('onload');
    const second = lastDetect().frameId;
    expect(second).not.toBe(first);

    await respond({ type: 'detections', frameId: first, detections: [CUP()] });
    await respond({ type: 'error', phase: 'detect', frameId: first, message: 'boom' });
    expect(boxes()).toBe(0);
    expect(screen.queryByText(MESSAGES.E07)).toBeNull();
    expect(screen.getByText('Detecting…')).toBeInTheDocument();

    await respond({ type: 'detections', frameId: second, detections: [CUP(), CUP()] });
    expect(boxes()).toBe(2);
    expect(screen.queryByText('Detecting…')).toBeNull();
  });
});
