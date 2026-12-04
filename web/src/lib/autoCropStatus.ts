import type { AutoCropStatus, WorkerStatus } from '../types';

interface StatusInput {
  workerStatus: WorkerStatus;
  cameraFailed: boolean;
  limitReached: boolean;
  enabled: boolean;
}

/** AutoCropStatus by priority (detailed design 5-2): error > loading > limit > running > stopped. */
export function deriveAutoCropStatus({ workerStatus, cameraFailed, limitReached, enabled }: StatusInput): AutoCropStatus {
  if (workerStatus === 'error' || cameraFailed) return 'error';
  if (workerStatus === 'loading') return 'loading';
  if (limitReached) return 'limit';
  if (enabled) return 'running';
  return 'stopped';
}
