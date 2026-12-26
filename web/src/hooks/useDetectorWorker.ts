import { useCallback, useEffect, useRef, useState } from 'react';
import { DETECT_ERROR_LIMIT, MODELS } from '../constants';
import { logger } from '../lib/logger';
import type { DetectRequest, Detection, ModelId, WorkerRequest, WorkerResponse, WorkerStatus } from '../types';

export interface DetectorHandlers {
  onDetections?: (frameId: number | undefined, detections: Detection[]) => void;
  onDetectError?: (frameId: number | undefined, message: string) => void;
}

export interface DetectorOptions {
  model: ModelId;
  /** Consecutive detection failures after which the status becomes 'error'. */
  errorLimit?: number;
  /** Time spent inside the WASM `detect()` call, reported for every frame. */
  onInferenceTime?: (ms: number) => void;
}

export interface DetectorWorker {
  status: WorkerStatus;
  /** Sends one frame; the pixel buffer is transferred, not copied. */
  detect: (req: DetectRequest) => void;
  /** Handlers are kept in a ref so changing them never recreates the worker. */
  handlersRef: React.MutableRefObject<DetectorHandlers>;
}

/**
 * Owns one detector worker. Changing `model` replaces the worker, which frees
 * the previous model's WASM memory and drops any response still in flight.
 */
export function useDetectorWorker({
  model,
  errorLimit = DETECT_ERROR_LIMIT,
  onInferenceTime,
}: DetectorOptions): DetectorWorker {
  const workerRef = useRef<Worker | null>(null);
  const handlersRef = useRef<DetectorHandlers>({});
  const onInferenceTimeRef = useRef(onInferenceTime);
  onInferenceTimeRef.current = onInferenceTime;
  // Tagged with its model, so a switch reads as 'loading' in the same render.
  const [state, setState] = useState<{ model: ModelId; status: WorkerStatus }>({ model, status: 'loading' });
  const status = state.model === model ? state.status : 'loading';

  useEffect(() => {
    const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    const setStatus = (next: WorkerStatus) => setState({ model, status: next });
    setStatus('loading');
    let consecutiveErrors = 0;

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      switch (msg.type) {
        case 'ready':
          logger.info(`Model ready: ${model}`);
          setStatus('ready');
          break;
        case 'detections':
          consecutiveErrors = 0;
          if (msg.inferenceMs !== undefined) onInferenceTimeRef.current?.(msg.inferenceMs);
          handlersRef.current.onDetections?.(msg.frameId, msg.detections);
          break;
        case 'error':
          if (msg.phase === 'init') {
            logger.error(`Model init failed: ${msg.message}`);
            setStatus('error');
            return;
          }
          consecutiveErrors += 1;
          if (consecutiveErrors >= errorLimit) {
            logger.error(`Detection failed ${consecutiveErrors} times in a row`, { frameId: msg.frameId });
            setStatus('error');
          }
          handlersRef.current.onDetectError?.(msg.frameId, msg.message);
          break;
      }
    };
    worker.onerror = e => {
      logger.error(`Worker error: ${e.message}`);
      setStatus('error');
    };

    const init: WorkerRequest = { type: 'init', modelPath: MODELS[model].path, modelType: model };
    worker.postMessage(init);

    return () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      workerRef.current = null;
    };
  }, [model, errorLimit]);

  const detect = useCallback((req: DetectRequest) => {
    workerRef.current?.postMessage(req, [req.imageData.buffer]);
  }, []);

  return { status, detect, handlersRef };
}
