import { useCallback, useEffect, useRef, useState } from 'react';
import { DETECT_ERROR_LIMIT, MODEL_PATH } from '../constants';
import { logger } from '../lib/logger';
import type { DetectRequest, Detection, WorkerRequest, WorkerResponse, WorkerStatus } from '../types';

export interface DetectorHandlers {
  onDetections?: (frameId: number | undefined, detections: Detection[]) => void;
  onDetectError?: (frameId: number | undefined, message: string) => void;
}

export interface DetectorWorker {
  status: WorkerStatus;
  /** Sends one frame; the pixel buffer is transferred, not copied. */
  detect: (req: DetectRequest) => void;
  /** Handlers are kept in a ref so changing them never recreates the worker. */
  handlersRef: React.MutableRefObject<DetectorHandlers>;
}

export function useDetectorWorker(): DetectorWorker {
  const workerRef = useRef<Worker | null>(null);
  const handlersRef = useRef<DetectorHandlers>({});
  const [status, setStatus] = useState<WorkerStatus>('loading');

  useEffect(() => {
    const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    let consecutiveErrors = 0;

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      switch (msg.type) {
        case 'ready':
          logger.info('Model ready');
          setStatus('ready');
          break;
        case 'detections':
          consecutiveErrors = 0;
          handlersRef.current.onDetections?.(msg.frameId, msg.detections);
          break;
        case 'error':
          if (msg.phase === 'init') {
            logger.error(`Model init failed: ${msg.message}`);
            setStatus('error');
            return;
          }
          consecutiveErrors += 1;
          if (consecutiveErrors >= DETECT_ERROR_LIMIT) {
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

    const init: WorkerRequest = { type: 'init', modelPath: MODEL_PATH };
    worker.postMessage(init);

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const detect = useCallback((req: DetectRequest) => {
    workerRef.current?.postMessage(req, [req.imageData.buffer]);
  }, []);

  return { status, detect, handlersRef };
}
