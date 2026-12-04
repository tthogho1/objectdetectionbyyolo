import { memo } from 'react';
import { triggerDownload } from '../lib/download';
import { formatClock } from '../lib/time';
import type { GalleryItem } from '../types';

interface Props {
  item: GalleryItem;
  onRemove: (id: string) => void;
}

function GalleryCard({ item, onRemove }: Props) {
  return (
    <li className="gallery-card">
      <img src={item.objectUrl} alt={`${item.label} crop`} />
      <div className="gallery-meta">
        <span className="gallery-label">
          {item.label} {Math.round(item.confidence * 100)}%
        </span>
        <span className="gallery-time">{formatClock(item.capturedAt)}</span>
      </div>
      <div className="gallery-actions">
        <button
          type="button"
          title="Download"
          aria-label={`Download ${item.fileName}`}
          onClick={() => triggerDownload(item.objectUrl, item.fileName)}
        >
          ⬇
        </button>
        <button type="button" title="Delete" aria-label={`Delete ${item.fileName}`} onClick={() => onRemove(item.id)}>
          ✕
        </button>
      </div>
    </li>
  );
}

export default memo(GalleryCard);
