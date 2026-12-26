import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDetectorWorker } from './hooks/useDetectorWorker';
import type { Detection, ModelId } from './types';
import { MESSAGES } from './messages';

interface Props {
  model: ModelId;
  onInferenceTime?: (ms: number) => void;
  onDetections: (detections: Detection[]) => void;
  onImageLoaded: (image: HTMLImageElement | null) => void;
  /** Drawn on top of the image, sized to exactly match it. */
  children?: React.ReactNode;
}

const ImageDetector: React.FC<Props> = ({ model, onInferenceTime, onDetections, onImageLoaded, children }) => {
  const { status, detect, handlersRef } = useDetectorWorker({
    model,
    // One failing image says nothing about the model: only report it (MSG-E07).
    errorLimit: Infinity,
    onInferenceTime,
  });
  const ready = status === 'ready';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Read when an image finishes loading, which may be after a model switch.
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  /** Last image that finished loading. */
  const imageRef = useRef<HTMLImageElement | null>(null);
  /** Last image that was selected, loaded or not. */
  const latestImageRef = useRef<HTMLImageElement | null>(null);
  /** Id of the only request whose response is still wanted. */
  const requestIdRef = useRef(0);

  // Assigned during render so the handlers always see the current props.
  handlersRef.current = {
    onDetections: (frameId, detections) => {
      if (frameId !== requestIdRef.current) return; // the image has been replaced
      setBusy(false);
      setError(null);
      onDetections(detections);
    },
    onDetectError: frameId => {
      if (frameId !== requestIdRef.current) return;
      setBusy(false);
      setError(MESSAGES.E07);
    },
  };

  const runDetection = useCallback(
    (image: HTMLImageElement) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      setBusy(true);
      detect({
        type: 'detect',
        frameId: ++requestIdRef.current,
        imageData: new Uint8Array(imageData.data.buffer),
        width: canvas.width,
        height: canvas.height,
      });
    },
    [detect]
  );

  // A new model replaces the worker: forget the old run, then re-detect the
  // current image once the new model is ready.
  useEffect(() => {
    setBusy(false);
    setError(null);
    if (ready && imageRef.current) runDetection(imageRef.current);
  }, [ready, runDetection]);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      // Forget the previous image and its pending result now: the new one may fail to decode.
      requestIdRef.current += 1;
      setBusy(false);
      setError(null);
      imageRef.current = null;
      onImageLoaded(null);
      onDetections([]);

      const url = URL.createObjectURL(file);
      setImageUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });

      const image = new Image();
      latestImageRef.current = image;
      image.onload = () => {
        if (latestImageRef.current !== image) return;
        imageRef.current = image;
        onImageLoaded(image);
        if (readyRef.current) runDetection(image);
      };
      image.onerror = () => {
        if (latestImageRef.current === image) setError(MESSAGES.E07);
      };
      image.src = url;
    },
    [runDetection, onImageLoaded, onDetections]
  );

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  return (
    <div className="image-detector">
      <input type="file" accept="image/*" onChange={handleFileChange} disabled={!ready} />
      {status === 'error' && <p className="error-text">{MESSAGES.E01}</p>}
      {error && <p className="error-text">{error}</p>}
      {status === 'loading' && <p>{MESSAGES.I02}</p>}
      {busy && <p>Detecting…</p>}
      {imageUrl && (
        <div className="image-frame">
          <img src={imageUrl} alt="selected" />
          {children}
        </div>
      )}
      {/* Hidden canvas used only for pixel extraction */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </div>
  );
};

export default ImageDetector;
