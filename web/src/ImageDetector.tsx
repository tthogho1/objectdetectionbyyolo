import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Detection, WorkerResponse } from './types';
import { MODEL_PATH } from './constants';
import { MESSAGES } from './messages';

interface Props {
  onDetections: (detections: Detection[]) => void;
  onImageLoaded: (image: HTMLImageElement | null) => void;
}

const ImageDetector: React.FC<{ } & Props> = ({ onDetections, onImageLoaded }) => {
  const workerRef = useRef<Worker | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    workerRef.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

    workerRef.current.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'ready') {
        setReady(true);
      } else if (msg.type === 'detections') {
        setBusy(false);
        setError(null);
        onDetections(msg.detections);
      } else if (msg.type === 'error') {
        setBusy(false);
        setError(msg.phase === 'init' ? MESSAGES.E01 : MESSAGES.E07);
      }
    };

    workerRef.current.postMessage({ type: 'init', modelPath: MODEL_PATH });

    return () => {
      workerRef.current?.terminate();
    };
  }, [onDetections]);

  const runDetection = useCallback(
    (image: HTMLImageElement) => {
      const canvas = canvasRef.current;
      const worker = workerRef.current;
      if (!canvas || !worker) return;

      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const buffer = imageData.data.buffer;

      setBusy(true);
      worker.postMessage(
        {
          type: 'detect',
          imageData: new Uint8Array(buffer),
          width: canvas.width,
          height: canvas.height,
        },
        [buffer]
      );
    },
    []
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setError(null);

      const url = URL.createObjectURL(file);
      setImageUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });

      const image = new Image();
      image.onload = () => {
        imageRef.current = image;
        onImageLoaded(image);
        onDetections([]);
        if (ready) {
          runDetection(image);
        }
      };
      image.src = url;
    },
    [ready, runDetection, onImageLoaded, onDetections]
  );

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  return (
    <div className="image-detector">
      <input type="file" accept="image/*" onChange={handleFileChange} disabled={!ready} />
      {error && <p className="error-text">{error}</p>}
      {!ready && !error && <p>{MESSAGES.I02}</p>}
      {busy && <p>Detecting…</p>}
      {imageUrl && (
        <img
          src={imageUrl}
          alt="selected"
          style={{ maxWidth: '100%', display: 'block' }}
        />
      )}
      {/* Hidden canvas used only for pixel extraction */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </div>
  );
};

export default ImageDetector;
