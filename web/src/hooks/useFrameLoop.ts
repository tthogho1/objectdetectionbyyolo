import { useEffect, useRef, useState } from 'react';
import { FPS_WINDOW_MS } from '../constants';
import { inferenceSize } from '../lib/detection';
import { logger } from '../lib/logger';
import type { Detection, PendingFrame } from '../types';
import type { DetectorWorker } from './useDetectorWorker';

interface FrameLoopParams {
  videoRef: React.RefObject<HTMLVideoElement>;
  canvasRef: React.RefObject<HTMLCanvasElement>;
  worker: DetectorWorker;
  /** Latest "auto-crop ON" flag: when true, a full-resolution ImageBitmap is kept per frame. */
  captureBitmapRef: React.MutableRefObject<boolean>;
  /** Receives ownership of `frame.bitmap` (must close it). */
  onResult: (detections: Detection[], frame: PendingFrame) => void;
}

/**
 * One-frame-in-flight detection loop (detailed design SEQ-02 / SEQ-03).
 * When a bitmap is captured, the inference image is drawn from that same bitmap,
 * so crops always come from the frame the detections belong to.
 */
export function useFrameLoop({ videoRef, canvasRef, worker, captureBitmapRef, onResult }: FrameLoopParams) {
  const [fps, setFps] = useState(0);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  // Survives effect re-runs so stale responses can never match a new frame.
  const nextFrameIdRef = useRef(1);
  const { status, detect, handlersRef } = worker;

  useEffect(() => {
    if (status !== 'ready') return;

    let disposed = false;
    let rafId = 0;
    let capturing = false;
    let inFlight: PendingFrame | null = null;
    let frameCount = 0;
    let windowStart = performance.now();

    const schedule = () => {
      if (!disposed) rafId = requestAnimationFrame(() => void sendFrame());
    };

    const sendFrame = async () => {
      if (disposed || capturing || inFlight) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < video.HAVE_ENOUGH_DATA || video.videoWidth === 0) {
        schedule();
        return;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        schedule();
        return;
      }
      const { width, height } = inferenceSize(video.videoWidth, video.videoHeight);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;

      const frameId = nextFrameIdRef.current++;
      const capturedAt = Date.now();
      let bitmap: ImageBitmap | null = null;
      capturing = true;
      try {
        if (captureBitmapRef.current) {
          bitmap = await createImageBitmap(video);
          if (disposed) {
            bitmap.close();
            return;
          }
          ctx.drawImage(bitmap, 0, 0, width, height);
        } else {
          ctx.drawImage(video, 0, 0, width, height);
        }
        const imageData = ctx.getImageData(0, 0, width, height);
        inFlight = { frameId, capturedAt, bitmap };
        detect({ type: 'detect', frameId, imageData: new Uint8Array(imageData.data.buffer), width, height });
      } catch (e) {
        logger.warn('Frame capture failed', { frameId, error: e });
        bitmap?.close();
        inFlight = null;
        schedule();
      } finally {
        capturing = false;
      }
    };

    const countFrame = () => {
      frameCount += 1;
      const now = performance.now();
      if (now - windowStart >= FPS_WINDOW_MS) {
        setFps((frameCount * 1000) / (now - windowStart));
        frameCount = 0;
        windowStart = now;
      }
    };

    /** Take the in-flight frame if the response belongs to it; ignore stale responses. */
    const takeFrame = (frameId: number | undefined): PendingFrame | null => {
      if (!inFlight || inFlight.frameId !== frameId) {
        logger.warn('Ignoring response for an unknown frame', { frameId });
        return null;
      }
      const frame = inFlight;
      inFlight = null;
      return frame;
    };

    handlersRef.current = {
      onDetections: (frameId, detections) => {
        const frame = takeFrame(frameId);
        if (!frame) return;
        countFrame();
        try {
          onResultRef.current(detections, frame);
        } catch (e) {
          logger.error('Result handling failed', { frameId, error: e });
          frame.bitmap?.close();
        }
        schedule();
      },
      onDetectError: (frameId, message) => {
        const frame = takeFrame(frameId);
        if (!frame) return;
        logger.warn(`Detection failed: ${message}`, { frameId });
        frame.bitmap?.close();
        schedule();
      },
    };

    schedule();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      inFlight?.bitmap?.close();
      inFlight = null;
      handlersRef.current = {};
    };
  }, [status, detect, handlersRef, videoRef, canvasRef, captureBitmapRef]);

  return { fps };
}
