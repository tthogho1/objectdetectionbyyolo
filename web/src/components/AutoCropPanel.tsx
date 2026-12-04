import { memo } from 'react';
import { THRESHOLD_MAX, THRESHOLD_MIN, THRESHOLD_STEP } from '../constants';
import { MESSAGES } from '../messages';
import type { AutoCropStatus } from '../types';
import ClassSelector from './ClassSelector';

interface Props {
  status: AutoCropStatus;
  fps: number;
  enabled: boolean;
  canStart: boolean;
  /** Shown under the toggle when it cannot be started. */
  startBlockedReason: string | null;
  onToggle: () => void;
  canSwitch: boolean;
  onSwitchCamera: () => void;
  threshold: number;
  onThresholdChange: (v: number) => void;
  selected: ReadonlySet<string>;
  onSelectedChange: (next: Set<string>) => void;
}

const STATUS_LABEL: Record<AutoCropStatus, string> = {
  loading: MESSAGES.I02,
  stopped: 'Stopped',
  running: '● Collecting',
  limit: 'Limit reached',
  error: 'Error',
};

function AutoCropPanel(props: Props) {
  const { status, fps, enabled, canStart, startBlockedReason } = props;
  return (
    <div className="auto-crop-panel">
      <div className={`panel-status status-${status}`}>
        <span>{STATUS_LABEL[status]}</span>
        {status !== 'loading' && status !== 'error' && <span className="fps">{fps.toFixed(1)} FPS</span>}
      </div>

      <div className="panel-buttons">
        <button
          type="button"
          className={enabled ? 'btn-stop' : 'btn-start'}
          onClick={props.onToggle}
          disabled={!enabled && !canStart}
        >
          {enabled ? '■ Stop auto-crop' : '▶ Start auto-crop'}
        </button>
        {props.canSwitch && (
          <button type="button" onClick={props.onSwitchCamera}>
            ⟲ Switch camera
          </button>
        )}
      </div>
      {!enabled && startBlockedReason && <p className="panel-hint">{startBlockedReason}</p>}

      <label className="threshold">
        Confidence threshold: <strong>{props.threshold.toFixed(2)}</strong>
        <input
          type="range"
          min={THRESHOLD_MIN}
          max={THRESHOLD_MAX}
          step={THRESHOLD_STEP}
          value={props.threshold}
          onChange={e => props.onThresholdChange(Number(e.target.value))}
        />
      </label>

      <ClassSelector selected={props.selected} onChange={props.onSelectedChange} />
    </div>
  );
}

export default memo(AutoCropPanel);
