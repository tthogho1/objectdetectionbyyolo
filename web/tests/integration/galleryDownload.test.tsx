/* eslint-disable @typescript-eslint/no-explicit-any */
// Integration test: Flow 2 Downloads (CropGallery × download × zip: IT-GAL-009 to 011)
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import CropGallery from '../../src/components/CropGallery';
import { DOWNLOAD_REVOKE_DELAY_MS } from '../../src/constants';
import { buildZip } from '../../src/lib/zip';
import { MESSAGES } from '../../src/messages';
import { env, flush, galleryHeading, galleryItem, installEnv, spyAnchorClicks, uninstallEnv } from './helpers';

vi.mock('../../src/lib/crop', () => ({ cropToJpeg: vi.fn() }));
vi.mock('../../src/lib/zip', () => ({ buildZip: vi.fn() }));

const zip = buildZip as unknown as Mock;
const zipButton = () => screen.getByRole('button', { name: 'Download all (ZIP)' });

function renderGallery() {
  const items = [galleryItem(1), galleryItem(2)];
  const onRemove = vi.fn();
  const onClear = vi.fn();
  render(<CropGallery items={items} onRemove={onRemove} onClear={onClear} />);
  return { items, onRemove, onClear };
}

describe('Gallery downloads', () => {
  beforeEach(() => {
    installEnv({ fakeTimeouts: true });
    zip.mockReset();
  });
  afterEach(uninstallEnv);

  it('IT-GAL-009 individual download clicks with the correct href and download name and does not release the Object URL', () => {
    const clicks = spyAnchorClicks();
    const { items } = renderGallery();

    fireEvent.click(screen.getByRole('button', { name: `Download ${items[1].fileName}` }));
    expect(clicks).toHaveLength(1);
    expect(clicks[0].href).toBe(items[1].objectUrl);
    expect(clicks[0].download).toBe(items[1].fileName);
    expect(clicks[0].anchor.isConnected).toBe(false);

    act(() => {
      vi.advanceTimersByTime(DOWNLOAD_REVOKE_DELAY_MS);
    });
    expect(env.revokeObjectURL).not.toHaveBeenCalled();
    expect(galleryHeading()).toBe('Gallery 2 / 200');
  });

  it('IT-GAL-010 cannot run twice during ZIP creation (MSG-I04)', async () => {
    const clicks = spyAnchorClicks();
    let resolveZip!: (b: Blob) => void;
    zip.mockImplementation(() => new Promise<Blob>(r => (resolveZip = r)));
    renderGallery();

    fireEvent.click(zipButton());
    await act(async () => {
      await flush();
    });
    const busy = screen.getByRole('button', { name: MESSAGES.I04 });
    expect(busy).toBeDisabled();
    expect(MESSAGES.I04).toBe('Creating ZIP…');

    fireEvent.click(busy);
    expect(zip).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveZip(new Blob(['z'], { type: 'application/zip' }));
      await flush();
    });
    expect(zip).toHaveBeenCalledTimes(1);
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toMatch(/^crops_\d{8}-\d{6}\.zip$/);
    expect(zipButton()).toBeEnabled();
    expect(galleryHeading()).toBe('Gallery 2 / 200');

    // The temporary Object URL is released after about 1 second
    const tmpUrl = env.createObjectURL.mock.results.at(-1)!.value;
    expect(env.revokeObjectURL).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(DOWNLOAD_REVOKE_DELAY_MS);
    });
    expect(env.revokeObjectURL).toHaveBeenCalledWith(tmpUrl);
  });

  it('IT-GAL-011 a ZIP failure shows MSG-E06, keeps the gallery and allows a retry', async () => {
    const clicks = spyAnchorClicks();
    zip.mockRejectedValueOnce(new Error('zip failed')).mockResolvedValueOnce(new Blob(['z']));
    renderGallery();

    fireEvent.click(zipButton());
    await act(async () => {
      await flush();
    });
    expect(screen.getByText(MESSAGES.E06)).toBeInTheDocument();
    expect(clicks).toHaveLength(0);
    expect(galleryHeading()).toBe('Gallery 2 / 200');
    expect(zipButton()).toBeEnabled();
    expect(env.log.error.mock.calls.some(c => /ERROR/.test(String(c[0])))).toBe(true);

    fireEvent.click(zipButton());
    await act(async () => {
      await flush();
    });
    expect(clicks).toHaveLength(1);
    expect(screen.queryByText(MESSAGES.E06)).toBeNull();
  });
});
