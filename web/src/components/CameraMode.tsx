import { useCallback, useEffect, useRef, useState } from 'react';
import { GALLERY_LIMIT, THRESHOLD_DEFAULT, TRANSIENT_MESSAGE_MS } from '../constants';
import { useBeforeUnload } from '../hooks/useBeforeUnload';
import { useCameraStream } from '../hooks/useCameraStream';
import { useDetectorWorker } from '../hooks/useDetectorWorker';
import { useFrameLoop } from '../hooks/useFrameLoop';
import { useGallery } from '../hooks/useGallery';
import { deriveAutoCropStatus } from '../lib/autoCropStatus';
import { cropToJpeg } from '../lib/crop';
import { filterTargets } from '../lib/detection';
import { buildFileName } from '../lib/fileName';
import { logger } from '../lib/logger';
import { Tracker } from '../lib/tracker';
import { CAMERA_ERROR_MESSAGES, MESSAGES } from '../messages';
import type { AutoCropSettings, Detection, ModelId, PendingFrame } from '../types';
import AutoCropPanel from './AutoCropPanel';
import BoundingBoxOverlay from './BoundingBoxOverlay';
import CameraView from './CameraView';
import CropGallery from './CropGallery';
import StatusBanner from './StatusBanner';

interface Props {
  model: ModelId;
  onInferenceTime?: (ms: number) => void;
  /** Reports the gallery size (used for the mode-switch confirmation, DLG-03). */
  onGalleryCountChange: (count: number) => void;
  /** Switch to Upload Image (offered when the camera is unavailable). */
  onSwitchToImage: () => void;
}

const INITIAL_SETTINGS: AutoCropSettings = {
  enabled: false,
  targetClasses: new Set<string>(),
  threshold: THRESHOLD_DEFAULT,
};

/** SCR-01: live camera detection with auto-crop and gallery. */
export default function CameraMode({ model, onInferenceTime, onGalleryCountChange, onSwitchToImage }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tracker] = useState(() => new Tracker());

  const [settings, setSettingsState] = useState<AutoCropSettings>(INITIAL_SETTINGS);
  // Refs read by the frame loop / async crop callbacks, updated together with the state.
  const settingsRef = useRef(settings);
  const captureBitmapRef = useRef(false);
  const pendingCropsRef = useRef(0);

  const [detections, setDetections] = useState<Detection[]>([]);
  const [limitNotice, setLimitNotice] = useState(false);
  const [cropWarning, setCropWarning] = useState(false);

  const updateSettings = useCallback((fn: (s: AutoCropSettings) => AutoCropSettings) => {
    const next = fn(settingsRef.current);
    settingsRef.current = next;
    captureBitmapRef.current = next.enabled;
    setSettingsState(next);
  }, []);

  const worker = useDetectorWorker({ model, onInferenceTime });
  const gallery = useGallery();
  const camera = useCameraStream(videoRef, () => tracker.reset());

  const stopAutoCrop = useCallback(() => updateSettings(s => ({ ...s, enabled: false })), [updateSettings]);

  // Boxes and tracks from the previous model must not carry over.
  useEffect(() => {
    tracker.reset();
    setDetections([]);
  }, [model, tracker]);

  // Transient crop-failure warning (MSG-W02).
  useEffect(() => {
    if (!cropWarning) return;
    const id = setTimeout(() => setCropWarning(false), TRANSIENT_MESSAGE_MS);
    return () => clearTimeout(id);
  }, [cropWarning]);

  const handleResult = useCallback(
    (dets: Detection[], frame: PendingFrame) => {
      // Skip the re-render when nothing was detected before or now.
      setDetections(prev => (prev.length === 0 && dets.length === 0 ? prev : dets));
      const bitmap = frame.bitmap;
      if (!bitmap) return;
      const s = settingsRef.current;
      if (!s.enabled) {
        bitmap.close();
        return;
      }

      const appeared = tracker.update(filterTargets(dets, s.targetClasses, s.threshold));
      const remaining = GALLERY_LIMIT - gallery.count() - pendingCropsRef.current;
      const toCrop = appeared.slice(0, Math.max(0, remaining));
      if (toCrop.length === 0) {
        bitmap.close();
        return;
      }

      pendingCropsRef.current += toCrop.length;
      void Promise.allSettled(toCrop.map(d => cropToJpeg(bitmap, d.bbox))).then(results => {
        bitmap.close();
        pendingCropsRef.current -= toCrop.length;
        results.forEach((r, i) => {
          if (r.status === 'rejected') {
            logger.warn('Crop failed', { frameId: frame.frameId, error: r.reason });
            setCropWarning(true);
            return;
          }
          const d = toCrop[i];
          gallery.add({
            id: crypto.randomUUID(),
            blob: r.value.blob,
            objectUrl: URL.createObjectURL(r.value.blob),
            label: d.label,
            confidence: d.confidence,
            capturedAt: frame.capturedAt,
            fileName: buildFileName(d.label, new Date(frame.capturedAt), d.confidence),
            width: r.value.width,
            height: r.value.height,
          });
        });
        logger.debug(`Cropped ${toCrop.length} new object(s)`, { frameId: frame.frameId });
        if (gallery.count() >= GALLERY_LIMIT && settingsRef.current.enabled) {
          stopAutoCrop();
          setLimitNotice(true);
        }
      });
    },
    [tracker, gallery, stopAutoCrop]
  );

  const { fps } = useFrameLoop({ videoRef, canvasRef, worker, captureBitmapRef, onResult: handleResult });

  const itemCount = gallery.items.length;
  useBeforeUnload(itemCount > 0);
  useEffect(() => onGalleryCountChange(itemCount), [itemCount, onGalleryCountChange]);
  useEffect(() => {
    if (limitNotice && itemCount < GALLERY_LIMIT) setLimitNotice(false);
  }, [limitNotice, itemCount]);

  // Stop collecting when the camera or model fails.
  const failed = worker.status === 'error' || camera.error !== null;
  useEffect(() => {
    if (failed && settingsRef.current.enabled) stopAutoCrop();
  }, [failed, stopAutoCrop]);

  const canStart =
    worker.status === 'ready' && !camera.error && settings.targetClasses.size > 0 && itemCount < GALLERY_LIMIT;
  const startBlockedReason =
    worker.status === 'ready' && !camera.error && settings.targetClasses.size === 0 ? MESSAGES.I03 : null;

  const onToggle = useCallback(() => {
    if (settingsRef.current.enabled) {
      stopAutoCrop();
      return;
    }
    if (!canStart) return;
    tracker.reset();
    setLimitNotice(false);
    updateSettings(s => ({ ...s, enabled: true }));
  }, [canStart, tracker, stopAutoCrop, updateSettings]);

  const onSelectedChange = useCallback(
    (next: Set<string>) => {
      tracker.prune(next);
      updateSettings(s => ({ ...s, targetClasses: next }));
    },
    [tracker, updateSettings]
  );

  const onThresholdChange = useCallback(
    (v: number) => updateSettings(s => ({ ...s, threshold: v })),
    [updateSettings]
  );

  const status = deriveAutoCropStatus({
    workerStatus: worker.status,
    cameraFailed: camera.error !== null,
    limitReached: limitNotice,
    enabled: settings.enabled,
  });

  const isHighlighted = useCallback(
    (d: Detection) => settings.targetClasses.has(d.label) && d.confidence >= settings.threshold,
    [settings.targetClasses, settings.threshold]
  );

  // One banner, by priority: E01 > camera errors > W01 > W02 (detailed design 3-2).
  let banner: JSX.Element | null = null;
  if (worker.status === 'error') {
    banner = <StatusBanner kind="error" message={MESSAGES.E01} />;
  } else if (camera.error) {
    banner = (
      <StatusBanner
        kind="error"
        message={CAMERA_ERROR_MESSAGES[camera.error]}
        action={
          <button type="button" onClick={onSwitchToImage}>
            Use Upload Image
          </button>
        }
      />
    );
  } else if (limitNotice) {
    banner = <StatusBanner kind="warning" message={MESSAGES.W01} />;
  } else if (cropWarning) {
    banner = <StatusBanner kind="warning" message={MESSAGES.W02} />;
  } else if (worker.status === 'loading') {
    banner = <StatusBanner kind="info" message={MESSAGES.I02} />;
  }

  const aspect = camera.videoSize ? camera.videoSize.width / camera.videoSize.height : 4 / 3;

  return (
    <div className="camera-mode">
      {banner}
      <div className="camera-layout">
        <div className="camera-wrapper" style={{ '--ar': aspect } as React.CSSProperties}>
          <CameraView videoRef={videoRef} canvasRef={canvasRef} />
          <BoundingBoxOverlay detections={detections} isHighlighted={isHighlighted} />
        </div>
        <AutoCropPanel
          status={status}
          fps={fps}
          enabled={settings.enabled}
          canStart={canStart}
          startBlockedReason={startBlockedReason}
          onToggle={onToggle}
          canSwitch={camera.canSwitch}
          onSwitchCamera={camera.switchCamera}
          threshold={settings.threshold}
          onThresholdChange={onThresholdChange}
          selected={settings.targetClasses}
          onSelectedChange={onSelectedChange}
        />
      </div>
      <CropGallery items={gallery.items} onRemove={gallery.remove} onClear={gallery.clear} />
    </div>
  );
}
