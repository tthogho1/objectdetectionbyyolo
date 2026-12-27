/* eslint-disable @typescript-eslint/no-explicit-any */
// Integration test: Flow 2 UI operations and gallery (through CameraMode: IT-GAL-001 to 008, 012 to 014)
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COCO_CLASSES } from '../../src/lib/cocoClasses';
import { MESSAGES } from '../../src/messages';
import {
  BOTTLE,
  CUP,
  beforeUnloadCalls,
  cards,
  cell,
  cells,
  clickStart,
  clickStop,
  cycle,
  det,
  env,
  galleryHeading,
  holdCrops,
  installEnv,
  mountCameraMode,
  seedGallery,
  selectClass,
  setThreshold,
  settle,
  startAutoCrop,
  statusText,
  tick,
  respond,
  lastDetect,
  uninstallEnv,
} from './helpers';

vi.mock('../../src/lib/crop', () => ({ cropToJpeg: vi.fn() }));

const startButton = () => screen.getByRole('button', { name: /Start auto-crop/ });
const deleteAll = () => screen.getByRole('button', { name: 'Delete all' });
const zipButton = () => screen.getByRole('button', { name: 'Download all (ZIP)' });
const cardUrls = () => cards().map(c => c.querySelector('img')!.getAttribute('src')!);
const highlighted = () => document.querySelectorAll('.bbox-highlight');
const summary = (n: number) => screen.getByText(`Target classes (${n})`);

describe('UI operations and gallery', () => {
  beforeEach(() => {
    installEnv();
  });
  afterEach(uninstallEnv);

  it('IT-GAL-001 whether auto-crop can start (model not ready, 0 targets) and the reason shown', async () => {
    await mountCameraMode({ ready: false });
    expect(startButton()).toBeDisabled();
    expect(screen.getAllByText(MESSAGES.I02).length).toBeGreaterThan(0);

    await respond({ type: 'ready' });
    expect(startButton()).toBeDisabled();
    expect(screen.getByText(MESSAGES.I03)).toBeInTheDocument();

    selectClass('cup');
    expect(startButton()).toBeEnabled();
    expect(screen.queryByText(MESSAGES.I03)).toBeNull();
  });

  it('IT-GAL-001 whether auto-crop can start (camera failure NotAllowedError)', async () => {
    env.camera.getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    await mountCameraMode();
    selectClass('cup');
    expect(startButton()).toBeDisabled();
    expect(screen.getByText(MESSAGES.E03)).toBeInTheDocument();
  });

  it('IT-GAL-001 whether auto-crop can start (200 gallery items)', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await seedGallery(200);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(startButton()).toBeDisabled();
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();
  });

  it('IT-GAL-002 starting resets the tracker, and objects in view count as new', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle([CUP()]);
    await cycle([CUP()]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');

    clickStop();
    clickStart();
    await cycle([CUP()]);
    expect(galleryHeading()).toBe('Gallery 2 / 200');
    expect(statusText()).toBe('● Collecting');
  });

  it('IT-GAL-003 threshold changes apply immediately to highlighting and crop decisions (the tracker is not reset)', async () => {
    await mountCameraMode();
    startAutoCrop('cup'); // 0.50
    const cup07 = () => det('cup', 0.7, [0.1, 0.1, 0.4, 0.5]);

    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('min', '0.25');
    expect(slider).toHaveAttribute('max', '0.95');
    expect(slider).toHaveAttribute('step', '0.05');

    await cycle([cup07()]);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(highlighted()).toHaveLength(1);

    setThreshold(0.9);
    expect(screen.getByText('0.90')).toBeInTheDocument();
    await cycle([cup07()]);
    expect(highlighted()).toHaveLength(0);
    expect(galleryHeading()).toBe('Gallery 1 / 200');

    setThreshold(0.25);
    await cycle([cup07()]);
    expect(highlighted()).toHaveLength(1);
    expect(galleryHeading()).toBe('Gallery 1 / 200'); // not cropped again
  });

  it('IT-GAL-004 changing the class selection removes tracks of deselected classes, and reselecting counts as new', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    await cycle([CUP(), BOTTLE()]);
    expect(galleryHeading()).toBe('Gallery 2 / 200');
    expect(summary(2)).toBeInTheDocument();

    selectClass('cup'); // deselect
    expect(summary(1)).toBeInTheDocument();
    await cycle([CUP(), BOTTLE()]);
    expect(galleryHeading()).toBe('Gallery 2 / 200'); // bottle is still tracked

    selectClass('cup'); // select again
    expect(summary(2)).toBeInTheDocument();
    await cycle([CUP(), BOTTLE()]);
    expect(galleryHeading()).toBe('Gallery 3 / 200'); // only cup is new
  });

  it('IT-GAL-005 during a search, select all / clear applies only to visible classes', async () => {
    await mountCameraMode();
    selectClass('person');
    const visible = COCO_CLASSES.filter(c => c.includes('cup'));
    expect(visible.length).toBeGreaterThan(0);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search classes' }), { target: { value: 'cup' } });
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(visible.length);
    visible.forEach(name => expect(screen.getByRole('checkbox', { name })).toBeInTheDocument());
    expect(screen.queryByRole('checkbox', { name: 'person' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    visible.forEach(name => expect(screen.getByRole('checkbox', { name })).toBeChecked());
    expect(summary(1 + visible.length)).toBeInTheDocument(); // person stays selected

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    visible.forEach(name => expect(screen.getByRole('checkbox', { name })).not.toBeChecked());
    expect(summary(1)).toBeInTheDocument(); // person stays selected

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search classes' }), { target: { value: '' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(80);
    expect(screen.getByRole('checkbox', { name: 'person' })).toBeChecked();
    expect(summary(1)).toBeInTheDocument();
  });

  it('IT-GAL-006 deleting one item releases the Object URL, updates the count and removes the leave warning', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { onGalleryCountChange } = await mountCameraMode();
    startAutoCrop('cup');
    await cycle(cells(0, 2));
    expect(galleryHeading()).toBe('Gallery 2 / 200');
    expect(beforeUnloadCalls(add)).toHaveLength(1);

    const firstUrl = cardUrls()[0];
    fireEvent.click(within(cards()[0]).getByRole('button', { name: /^Delete / }));
    expect(env.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(env.revokeObjectURL).toHaveBeenCalledWith(firstUrl);
    expect(galleryHeading()).toBe('Gallery 1 / 200');
    expect(beforeUnloadCalls(remove)).toHaveLength(0);

    fireEvent.click(within(cards()[0]).getByRole('button', { name: /^Delete / }));
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(screen.getByText(MESSAGES.I05)).toBeInTheDocument();
    expect(beforeUnloadCalls(remove)).toHaveLength(1);
    expect(onGalleryCountChange.mock.calls.map(c => c[0])).toEqual([0, 2, 1, 0]);
  });

  it('IT-GAL-007 deleting while the limit notice is showing clears the notice, and restarting is manual', async () => {
    await mountCameraMode();
    startAutoCrop('cup');
    await seedGallery(199);
    await cycle([cell(199)]);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(screen.getByText(MESSAGES.W01)).toBeInTheDocument();

    fireEvent.click(within(cards()[0]).getByRole('button', { name: /^Delete / }));
    expect(galleryHeading()).toBe('Gallery 199 / 200');
    expect(screen.queryByText(MESSAGES.W01)).toBeNull();
    expect(statusText()).toBe('Stopped');
    expect(startButton()).toBeEnabled();

    clickStart();
    expect(statusText()).toBe('● Collecting');
    await cycle([det('cup', 0.9, [0.5, 0.5, 0.55, 0.55])]);
    expect(galleryHeading()).toBe('Gallery 200 / 200');
    expect(statusText()).toBe('Limit reached');
  });

  it('IT-GAL-008 delete all (DLG-01): Cancel changes nothing, OK releases all Object URLs', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle(cells(0, 3));
    const urls = cardUrls();
    expect(urls).toHaveLength(3);

    fireEvent.click(deleteAll());
    expect(confirm).toHaveBeenCalledWith('Delete all 3 images?');
    expect(galleryHeading()).toBe('Gallery 3 / 200');
    expect(env.revokeObjectURL).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(deleteAll());
    expect(env.revokeObjectURL).toHaveBeenCalledTimes(3);
    urls.forEach(u => expect(env.revokeObjectURL).toHaveBeenCalledWith(u));
    expect(screen.getByText(MESSAGES.I05)).toBeInTheDocument();
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(deleteAll()).toBeDisabled();
    expect(zipButton()).toBeDisabled();
  });

  it('IT-GAL-008 the confirmation text for 1 item is "Delete all 1 image?"', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await mountCameraMode();
    startAutoCrop('cup');
    await cycle([CUP()]);
    fireEvent.click(deleteAll());
    expect(confirm).toHaveBeenCalledWith('Delete all 1 image?');
  });

  it('IT-GAL-012 display with 0 gallery items', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    await mountCameraMode();
    expect(galleryHeading()).toBe('Gallery 0 / 200');
    expect(screen.getByText(MESSAGES.I05)).toBeInTheDocument();
    expect(zipButton()).toBeDisabled();
    expect(deleteAll()).toBeDisabled();
    expect(beforeUnloadCalls(add)).toHaveLength(0);
  });

  it('IT-GAL-013 newest-first order, and display of time (frame capture time), label and confidence', async () => {
    await mountCameraMode();
    startAutoCrop('cup', 'bottle');
    const t1 = new Date(2026, 11, 4, 15, 30, 12).getTime();
    const t2 = new Date(2026, 11, 4, 15, 30, 15).getTime();

    vi.setSystemTime(t1);
    await tick();
    vi.setSystemTime(t1 + 7000); // the crop finishes at a different time from the capture
    await respond({
      type: 'detections',
      frameId: lastDetect().frameId,
      detections: [det('cup', 0.87, [0.1, 0.1, 0.3, 0.3])],
    });
    vi.setSystemTime(t2);
    await tick();
    vi.setSystemTime(t2 + 7000);
    await respond({
      type: 'detections',
      frameId: lastDetect().frameId,
      detections: [det('bottle', 0.91, [0.6, 0.6, 0.8, 0.8])],
    });

    const [first, second] = cards();
    expect(first.querySelector('.gallery-label')).toHaveTextContent('bottle 91%');
    expect(first.querySelector('.gallery-time')).toHaveTextContent('15:30:15');
    expect(second.querySelector('.gallery-label')).toHaveTextContent('cup 87%');
    expect(second.querySelector('.gallery-time')).toHaveTextContent('15:30:12');
    expect(first.querySelector('img')).toHaveAttribute('src', 'blob:test-2');
    expect(second.querySelector('img')).toHaveAttribute('src', 'blob:test-1');
  });

  it('IT-GAL-014 unmounting releases all Object URLs, and an addition from a held crop that finishes afterward is rejected and its URL released', async () => {
    const { unmount } = await mountCameraMode();
    startAutoCrop('cup');
    await cycle(cells(0, 3));
    const urls = cardUrls();
    const pending = holdCrops();
    await cycle([cell(10)]);
    expect(pending).toHaveLength(1);

    unmount();
    expect(env.revokeObjectURL).toHaveBeenCalledTimes(3);
    urls.forEach(u => expect(env.revokeObjectURL).toHaveBeenCalledWith(u));

    await settle(() => pending[0].resolve());
    const created = env.createObjectURL.mock.results.at(-1)!.value;
    expect(env.revokeObjectURL).toHaveBeenCalledWith(created);
    expect(env.revokeObjectURL).toHaveBeenCalledTimes(4);
    expect(env.log.error).not.toHaveBeenCalled(); // no React warning
  });
});
