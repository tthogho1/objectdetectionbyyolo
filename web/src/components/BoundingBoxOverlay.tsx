import type { Detection } from '../types';

interface Props {
  detections: Detection[];
  /** Highlighted boxes (auto-crop targets above the threshold) are drawn in a different color. */
  isHighlighted?: (d: Detection) => boolean;
}

export default function BoundingBoxOverlay({ detections, isHighlighted }: Props) {
  return (
    <div className="overlay">
      {detections.map((d, i) => {
        const highlighted = isHighlighted?.(d) ?? false;
        return (
          <div
            key={i}
            className={highlighted ? 'bbox bbox-highlight' : 'bbox'}
            style={{
              left: `${d.bbox[0] * 100}%`,
              top: `${d.bbox[1] * 100}%`,
              width: `${(d.bbox[2] - d.bbox[0]) * 100}%`,
              height: `${(d.bbox[3] - d.bbox[1]) * 100}%`,
            }}
          >
            <span className="bbox-label">
              {d.label} {Math.round(d.confidence * 100)}%
            </span>
          </div>
        );
      })}
    </div>
  );
}
