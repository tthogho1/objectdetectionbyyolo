import { MODELS } from '../constants';
import type { ModelId } from '../types';

interface Props {
  model: ModelId;
  onChange: (model: ModelId) => void;
  /** Last inference time, or null before the first detection. */
  inferenceMs: number | null;
}

const MODEL_IDS = Object.keys(MODELS) as ModelId[];

export default function ModelSelector({ model, onChange, inferenceMs }: Props) {
  return (
    <div className="model-selector">
      <label>
        Model{' '}
        <select value={model} onChange={e => onChange(e.target.value as ModelId)}>
          {MODEL_IDS.map(id => (
            <option key={id} value={id}>
              {MODELS[id].label}
            </option>
          ))}
        </select>
      </label>
      <span className="inference-time">Inference: {inferenceMs === null ? '–' : `${inferenceMs} ms`}</span>
    </div>
  );
}
