import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Detection } from './types';

interface Props {
  image: HTMLImageElement | null;
  detections: Detection[];
}

/** Draws `detection`'s bbox region of `image` onto `canvas`, sized to fit within `maxSide` (or native size if omitted). */
function drawCrop(canvas: HTMLCanvasElement, image: HTMLImageElement, detection: Detection, maxSide?: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const [x1, y1, x2, y2] = detection.bbox;
  const sx = x1 * image.naturalWidth;
  const sy = y1 * image.naturalHeight;
  const sw = (x2 - x1) * image.naturalWidth;
  const sh = (y2 - y1) * image.naturalHeight;

  let dw = sw;
  let dh = sh;
  if (maxSide && Math.max(sw, sh) > maxSide) {
    const scale = maxSide / Math.max(sw, sh);
    dw = sw * scale;
    dh = sh * scale;
  }

  canvas.width = Math.max(1, Math.round(dw));
  canvas.height = Math.max(1, Math.round(dh));

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}

const CropCanvas: React.FC<{ image: HTMLImageElement; detection: Detection; onZoom: () => void }> = ({
  image,
  detection,
  onZoom,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawCrop(canvas, image, detection);
  }, [image, detection]);

  return (
    <div className="crop-item">
      <button
        type="button"
        className="crop-zoom-trigger"
        onClick={onZoom}
        aria-label={`Zoom ${detection.label} crop`}
      >
        <canvas ref={canvasRef} />
      </button>
      <div className="crop-label">
        {detection.label} {Math.round(detection.confidence * 100)}%
      </div>
    </div>
  );
};

const CropLightbox: React.FC<{ image: HTMLImageElement; detection: Detection; onClose: () => void }> = ({
  image,
  detection,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const maxSide = Math.min(window.innerWidth, window.innerHeight) * 0.85;
    drawCrop(canvas, image, detection, maxSide);
  }, [image, detection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="crop-lightbox-backdrop" onClick={onClose}>
      <div className="crop-lightbox-content" onClick={e => e.stopPropagation()}>
        <button type="button" className="crop-lightbox-close" onClick={onClose} aria-label="Close zoomed view">
          ✕
        </button>
        <canvas ref={canvasRef} />
        <div className="crop-label">
          {detection.label} {Math.round(detection.confidence * 100)}%
        </div>
      </div>
    </div>
  );
};

const DetectionCrops: React.FC<Props> = ({ image, detections }) => {
  const [zoomedIndex, setZoomedIndex] = useState<number | null>(null);

  const closeZoom = useCallback(() => setZoomedIndex(null), []);

  // Reset/close the lightbox if the underlying image or detections change.
  useEffect(() => {
    setZoomedIndex(null);
  }, [image, detections]);

  if (!image || detections.length === 0) return null;

  const zoomedDetection = zoomedIndex !== null ? detections[zoomedIndex] : null;

  return (
    <div className="detection-crops">
      <h3>Cropped Detections:</h3>
      <div className="crop-grid">
        {detections.map((d, i) => (
          <CropCanvas key={i} image={image} detection={d} onZoom={() => setZoomedIndex(i)} />
        ))}
      </div>
      {zoomedDetection && <CropLightbox image={image} detection={zoomedDetection} onClose={closeZoom} />}
    </div>
  );
};

export default DetectionCrops;

