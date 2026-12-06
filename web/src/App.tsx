import { useCallback, useState } from 'react';
import CameraMode from './components/CameraMode';
import BoundingBoxOverlay from './components/BoundingBoxOverlay';
import ImageDetector from './ImageDetector';
import DetectionCrops from './DetectionCrops';
import { MESSAGES } from './messages';
import './App.css';
import type { Detection } from './types';

type Mode = 'camera' | 'image';

function App() {
  const [mode, setMode] = useState<Mode>('image');
  const [detections, setDetections] = useState<Detection[]>([]);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [galleryCount, setGalleryCount] = useState(0);

  const handleModeChange = useCallback(
    (next: Mode) => {
      if (next === mode) return;
      // DLG-03: leaving camera mode discards the gallery.
      if (mode === 'camera' && galleryCount > 0 && !window.confirm(MESSAGES.C02(galleryCount))) return;
      setMode(next);
      setDetections([]);
      setImage(null);
      setGalleryCount(0);
    },
    [mode, galleryCount]
  );

  const handleGalleryCount = useCallback((count: number) => setGalleryCount(count), []);

  return (
    <div className="App">
      <img
        src="/qrcode_huggingface.co.png"
        alt="Hugging Face Space QR code"
        className="corner-qrcode"
      />
      <header className="app-header">
        <h1>YOLOv8 WASM Object Detection</h1>
        <p className="privacy-note">{MESSAGES.I01}</p>
        <div className="mode-toggle">
          <button disabled={mode === 'camera'} onClick={() => handleModeChange('camera')}>
            Live Camera
          </button>
          <button disabled={mode === 'image'} onClick={() => handleModeChange('image')}>
            Upload Image
          </button>
        </div>
      </header>

      {mode === 'camera' ? (
        <CameraMode onGalleryCountChange={handleGalleryCount} onSwitchToImage={() => handleModeChange('image')} />
      ) : (
        <>
          <div className="content">
            <div className="image-wrapper" style={{ position: 'relative' }}>
              <ImageDetector onDetections={setDetections} onImageLoaded={setImage} />
              {image && <BoundingBoxOverlay detections={detections} />}
            </div>

            <div className="results">
              <h3>Detections:</h3>
              <ul>
                {detections.map((d, i) => (
                  <li key={i}>
                    {d.label}: {Math.round(d.confidence * 100)}%
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <DetectionCrops image={image} detections={detections} />
        </>
      )}
    </div>
  );
}

export default App;
