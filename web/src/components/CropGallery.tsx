import { memo, useState } from 'react';
import { GALLERY_LIMIT } from '../constants';
import { triggerDownload } from '../lib/download';
import { buildZipName } from '../lib/fileName';
import { logger } from '../lib/logger';
import { buildZip } from '../lib/zip';
import { MESSAGES } from '../messages';
import type { GalleryItem } from '../types';
import GalleryCard from './GalleryCard';
import StatusBanner from './StatusBanner';

interface Props {
  items: GalleryItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
}

function CropGallery({ items, onRemove, onClear }: Props) {
  const [zipping, setZipping] = useState(false);
  const [zipError, setZipError] = useState(false);

  const downloadZip = async () => {
    if (zipping || items.length === 0) return;
    setZipping(true);
    setZipError(false);
    const started = performance.now();
    try {
      const blob = await buildZip(items);
      triggerDownload(blob, buildZipName(new Date()));
      logger.info(`ZIP created (${items.length} files, ${Math.round(performance.now() - started)} ms)`);
    } catch (e) {
      logger.error('ZIP creation failed', { error: e });
      setZipError(true);
    } finally {
      setZipping(false);
    }
  };

  const clearAll = () => {
    if (window.confirm(MESSAGES.C01(items.length))) onClear();
  };

  return (
    <section className="crop-gallery">
      <div className="gallery-header">
        <h3>
          Gallery {items.length} / {GALLERY_LIMIT}
        </h3>
        <div className="gallery-header-actions">
          <button type="button" onClick={downloadZip} disabled={zipping || items.length === 0}>
            {zipping ? MESSAGES.I04 : 'Download all (ZIP)'}
          </button>
          <button type="button" onClick={clearAll} disabled={items.length === 0}>
            Delete all
          </button>
        </div>
      </div>
      {zipError && <StatusBanner kind="error" message={MESSAGES.E06} />}
      {items.length === 0 ? (
        <p className="gallery-empty">{MESSAGES.I05}</p>
      ) : (
        <ul className="gallery-grid">
          {items.map(item => (
            <GalleryCard key={item.id} item={item} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </section>
  );
}

export default memo(CropGallery);
