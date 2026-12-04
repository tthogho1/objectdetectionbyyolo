import { DOWNLOAD_REVOKE_DELAY_MS } from '../constants';

/**
 * Download via a temporary `<a download>`.
 * A Blob gets its own Object URL, revoked shortly after; a string URL is left alone.
 */
export function triggerDownload(src: Blob | string, fileName: string): void {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof src !== 'string') {
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_REVOKE_DELAY_MS);
  }
}
