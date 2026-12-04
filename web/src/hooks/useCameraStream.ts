import { useCallback, useEffect, useRef, useState } from 'react';
import { CAMERA_IDEAL_HEIGHT, CAMERA_IDEAL_WIDTH, DEFAULT_FACING_MODE } from '../constants';
import { classifyCameraError, isCameraSupported } from '../lib/cameraError';
import { logger } from '../lib/logger';
import type { CameraErrorCode, FacingMode } from '../types';

export interface CameraStream {
  facingMode: FacingMode;
  canSwitch: boolean;
  error: CameraErrorCode | null;
  videoSize: { width: number; height: number } | null;
  switchCamera: () => void;
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach(t => t.stop());
}

/**
 * Owns the camera MediaStream (detailed design SEQ-04).
 * `onStreamChanged` fires whenever a new stream is attached (used to reset the tracker).
 */
export function useCameraStream(
  videoRef: React.RefObject<HTMLVideoElement>,
  onStreamChanged: () => void
): CameraStream {
  const [facingMode, setFacingMode] = useState<FacingMode>(DEFAULT_FACING_MODE);
  const [canSwitch, setCanSwitch] = useState(false);
  const [error, setError] = useState<CameraErrorCode | null>(null);
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null);
  const generationRef = useRef(0);
  /** True while getUserMedia for the current generation is pending (switching is ignored meanwhile). */
  const startingRef = useRef(false);
  const onChangedRef = useRef(onStreamChanged);
  onChangedRef.current = onStreamChanged;

  useEffect(() => {
    const generation = ++generationRef.current;
    let stream: MediaStream | null = null;
    const isCurrent = () => generation === generationRef.current;
    // Captured now: React clears the ref before this effect's cleanup runs on unmount.
    const video = videoRef.current;

    if (!isCameraSupported()) {
      logger.error('Camera is not supported (navigator.mediaDevices.getUserMedia unavailable)');
      setError('CAMERA_UNSUPPORTED');
      return;
    }
    setError(null);
    startingRef.current = true;

    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: CAMERA_IDEAL_WIDTH },
            height: { ideal: CAMERA_IDEAL_HEIGHT },
          },
          audio: false,
        });
        if (!isCurrent()) {
          stopStream(s);
          return;
        }
        startingRef.current = false;
        stream = s;
        s.getVideoTracks().forEach(track => {
          track.onended = () => {
            if (isCurrent()) setError('CAMERA_IN_USE');
          };
        });
        if (video) video.srcObject = s;
        const settings = s.getVideoTracks()[0]?.getSettings();
        logger.info(`Camera started (${facingMode}, ${settings?.width ?? '?'}x${settings?.height ?? '?'})`);
        onChangedRef.current();

        const devices = await navigator.mediaDevices.enumerateDevices();
        if (isCurrent()) setCanSwitch(devices.filter(d => d.kind === 'videoinput').length >= 2);
      } catch (e) {
        if (!isCurrent()) return;
        startingRef.current = false;
        logger.error('Camera start failed', { error: e });
        setError(classifyCameraError(e));
      }
    })();

    return () => {
      generationRef.current++;
      startingRef.current = false;
      stopStream(stream);
      if (video) video.srcObject = null;
    };
  }, [facingMode, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const update = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoSize({ width: video.videoWidth, height: video.videoHeight });
      }
    };
    video.addEventListener('loadedmetadata', update);
    video.addEventListener('resize', update);
    return () => {
      video.removeEventListener('loadedmetadata', update);
      video.removeEventListener('resize', update);
    };
  }, [videoRef]);

  const switchCamera = useCallback(() => {
    if (startingRef.current) return; // a request is still pending (detailed design 2-4)
    setFacingMode(m => (m === 'environment' ? 'user' : 'environment'));
  }, []);

  return { facingMode, canSwitch, error, videoSize, switchCamera };
}
