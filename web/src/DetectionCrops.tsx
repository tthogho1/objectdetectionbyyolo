import React, { useEffect, useRef } from 'react';
import type { Detection } from './types';

interface Props {
  image: HTMLImageElement | null;
  detections: Detection[];
}

const CropCanvas: React.FC<{ image: HTMLImageElement; detection: Detection }> = ({
  image,
  detection,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const [x1, y1, x2, y2] = detection.bbox;
    const sx = x1 * image.naturalWidth;
    const sy = y1 * image.naturalHeight;
    const sw = (x2 - x1) * image.naturalWidth;
    const sh = (y2 - y1) * image.naturalHeight;

    canvas.width = Math.max(1, Math.round(sw));
    canvas.height = Math.max(1, Math.round(sh));

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }, [image, detection]);

  return (
    <div className="crop-item">
      <canvas ref={canvasRef} />
      <div className="crop-label">
        {detection.label} {Math.round(detection.confidence * 100)}%
      </div>
    </div>
  );
};

const DetectionCrops: React.FC<Props> = ({ image, detections }) => {
  if (!image || detections.length === 0) return null;

  return (
    <div className="detection-crops">
      <h3>Cropped Detections:</h3>
      <div className="crop-grid">
        {detections.map((d, i) => (
          <CropCanvas key={i} image={image} detection={d} />
        ))}
      </div>
    </div>
  );
};

export default DetectionCrops;
