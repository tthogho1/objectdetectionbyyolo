import initWasm, { init as initYolo, detect } from '../pkg/yolo_wasm';
import type { Detection, WorkerRequest, WorkerResponse } from './types';

let wasmReady = false;

function reply(msg: WorkerResponse) {
  self.postMessage(msg);
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;

  if (msg.type === 'init') {
    try {
      await initWasm();
      await initYolo(msg.modelPath, msg.modelType);
      wasmReady = true;
      reply({ type: 'ready' });
    } catch (error) {
      console.error('WASM init failed:', error);
      reply({ type: 'error', phase: 'init', message: toMessage(error) });
    }
    return;
  }

  if (msg.type === 'detect') {
    const { frameId, imageData, width, height } = msg;
    if (!wasmReady) {
      reply({ type: 'error', phase: 'detect', message: 'Model not initialized', frameId });
      return;
    }
    try {
      const start = performance.now();
      const detections = detect(imageData, width, height) as Detection[];
      reply({ type: 'detections', frameId, detections, inferenceMs: performance.now() - start });
    } catch (error) {
      reply({ type: 'error', phase: 'detect', message: toMessage(error), frameId });
    }
  }
};
