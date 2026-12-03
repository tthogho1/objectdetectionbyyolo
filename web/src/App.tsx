import { useCallback, useState } from 'react';
import Camera from './Camera';
import ImageDetector from './ImageDetector';
import DetectionCrops from './DetectionCrops';
import './App.css';
import { Detection } from './types';

type Mode = 'camera' | 'image';

function BoundingBoxOverlay({ detections }: { detections: Detection[] }) {
  return (
    <div
      className="overlay"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    >
      {detections.map((d, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: `${d.bbox[0] * 100}%`,
            top: `${d.bbox[1] * 100}%`,
            width: `${(d.bbox[2] - d.bbox[0]) * 100}%`,
            height: `${(d.bbox[3] - d.bbox[1]) * 100}%`,
            border: '2px solid #00ff00',
            backgroundColor: 'rgba(0, 255, 0, 0.1)',
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: -20,
              left: 0,
              backgroundColor: '#00ff00',
              color: 'black',
              padding: '2px 4px',
              fontSize: '12px',
              fontWeight: 'bold',
            }}
          >
            {d.label} {Math.round(d.confidence * 100)}%
          </span>
        </div>
      ))}
    </div>
  );
}

function App() {
  const [mode, setMode] = useState<Mode>('image');
  const [detections, setDetections] = useState<Detection[]>([]);
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  const handleModeChange = useCallback((next: Mode) => {
    setMode(next);
    setDetections([]);
    setImage(null);
  }, []);

  return (
    <div className="App">
      <h1>YOLOv8 WASM Object Detection</h1>

      <div className="mode-toggle">
        <button disabled={mode === 'camera'} onClick={() => handleModeChange('camera')}>
          Live Camera
        </button>
        <button disabled={mode === 'image'} onClick={() => handleModeChange('image')}>
          Upload Image
        </button>
      </div>

      <div className="content">
        {mode === 'camera' ? (
          <div className="camera-wrapper" style={{ position: 'relative' }}>
            <Camera onDetections={setDetections} />
            <BoundingBoxOverlay detections={detections} />
          </div>
        ) : (
          <div className="image-wrapper" style={{ position: 'relative' }}>
            <ImageDetector onDetections={setDetections} onImageLoaded={setImage} />
            {image && <BoundingBoxOverlay detections={detections} />}
          </div>
        )}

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

      {mode === 'image' && <DetectionCrops image={image} detections={detections} />}
    </div>
  );
}

export default App;
