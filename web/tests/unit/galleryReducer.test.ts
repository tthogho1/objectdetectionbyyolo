import { describe, expect, it } from 'vitest';
import { galleryReducer } from '../../src/hooks/useGallery';
import { GALLERY_LIMIT } from '../../src/constants';
import type { GalleryItem } from '../../src/types';

const item = (id: string): GalleryItem => ({
  id,
  blob: new Blob(),
  objectUrl: 'blob:test/' + id,
  label: 'person',
  confidence: 0.9,
  capturedAt: 0,
  fileName: id + '.jpg',
  width: 10,
  height: 10,
});
const items = (n: number) => Array.from({ length: n }, (_, i) => item('i' + i));
const ids = (s: readonly GalleryItem[]) => s.map(i => i.id);

describe('galleryReducer add', () => {
  it('UT-GAL-001 adding to an empty state gives 1 item', () => {
    const a = item('a');
    const r = galleryReducer([], { type: 'add', item: a, limit: GALLERY_LIMIT });
    expect(r).toHaveLength(1);
    expect(r[0]).toBe(a);
  });

  it('UT-GAL-002 added at the front (newest first)', () => {
    const r = galleryReducer([item('b'), item('a')], { type: 'add', item: item('c'), limit: GALLERY_LIMIT });
    expect(ids(r)).toEqual(['c', 'b', 'a']);
  });

  it('UT-GAL-003 with 199 items and limit 200, an item can be added, giving 200', () => {
    const state = items(GALLERY_LIMIT - 1);
    const added = item('new');
    const r = galleryReducer(state, { type: 'add', item: added, limit: GALLERY_LIMIT });
    expect(r).toHaveLength(GALLERY_LIMIT);
    expect(r[0]).toBe(added);
    expect(r.slice(1)).toEqual(state);
  });

  it('UT-GAL-004 with 200 items and limit 200, the state does not change (same reference)', () => {
    const state = items(GALLERY_LIMIT);
    const added = item('new');
    const r = galleryReducer(state, { type: 'add', item: added, limit: GALLERY_LIMIT });
    expect(r).toBe(state);
    expect(r).toHaveLength(GALLERY_LIMIT);
    expect(r).not.toContain(added);
  });

  it('UT-GAL-005 it does not change either when the count is over the limit (201)', () => {
    const state = items(GALLERY_LIMIT + 1);
    const r = galleryReducer(state, { type: 'add', item: item('new'), limit: GALLERY_LIMIT });
    expect(r).toBe(state);
    expect(r).toHaveLength(GALLERY_LIMIT + 1);
  });

  it.each<[number, number, boolean]>([
    [0, 1, true],
    [1, 1, false],
    [0, 0, false],
  ])('UT-GAL-006 small limits (count %d, limit %d, added=%s)', (n, limit, added) => {
    const state = items(n);
    const r = galleryReducer(state, { type: 'add', item: item('new'), limit });
    if (added) {
      expect(r).toHaveLength(1);
      expect(r[0].id).toBe('new');
    } else {
      expect(r).toBe(state);
    }
  });

  it('UT-GAL-007 after reaching the limit, remove makes add possible again', () => {
    const full = items(GALLERY_LIMIT);
    const removed = galleryReducer(full, { type: 'remove', id: 'i50' });
    expect(removed).toHaveLength(GALLERY_LIMIT - 1);
    const added = item('new');
    const r = galleryReducer(removed, { type: 'add', item: added, limit: GALLERY_LIMIT });
    expect(r).toHaveLength(GALLERY_LIMIT);
    expect(r[0]).toBe(added);
  });

  it('UT-GAL-008 add does not modify the input state', () => {
    const state = Object.freeze(items(3));
    let r: GalleryItem[] | undefined;
    expect(() => {
      r = galleryReducer(state, { type: 'add', item: item('new'), limit: GALLERY_LIMIT });
    }).not.toThrow();
    expect(r).not.toBe(state);
    expect(state).toHaveLength(3);
    expect(ids(state)).toEqual(['i0', 'i1', 'i2']);
  });

  it('UT-GAL-009 the default limit GALLERY_LIMIT is 200', () => {
    expect(GALLERY_LIMIT).toBe(200);
  });
});

describe('galleryReducer remove', () => {
  const cba = () => [item('c'), item('b'), item('a')];

  it('UT-GAL-010 removes 1 item by id', () => {
    const r = galleryReducer(cba(), { type: 'remove', id: 'b' });
    expect(r).toHaveLength(2);
    expect(ids(r)).not.toContain('b');
  });

  it('UT-GAL-011 the order of the rest is kept', () => {
    const state = ['e', 'd', 'c', 'b', 'a'].map(item);
    expect(ids(galleryReducer(state, { type: 'remove', id: 'c' }))).toEqual(['e', 'd', 'b', 'a']);
  });

  it.each<[string, string[], string, string[]]>([
    ['first', ['c', 'b', 'a'], 'c', ['b', 'a']],
    ['last', ['c', 'b', 'a'], 'a', ['c', 'b']],
    ['only', ['a'], 'a', []],
  ])('UT-GAL-012 removing the %s element', (_n, start, id, expected) => {
    expect(ids(galleryReducer(start.map(item), { type: 'remove', id }))).toEqual(expected);
  });

  it.each(['zzz', ''])('UT-GAL-013 a nonexistent id %j does not change the contents', id => {
    const state = [item('b'), item('a')];
    let r: GalleryItem[] | undefined;
    expect(() => {
      r = galleryReducer(state, { type: 'remove', id });
    }).not.toThrow();
    expect(r).toEqual(state);
    expect(ids(r!)).toEqual(['b', 'a']);
  });

  it('UT-GAL-014 remove on an empty state', () => {
    expect(galleryReducer([], { type: 'remove', id: 'a' })).toEqual([]);
  });

  it('UT-GAL-015 removing the same id twice gives the same result', () => {
    const once = galleryReducer(cba(), { type: 'remove', id: 'b' });
    const twice = galleryReducer(once, { type: 'remove', id: 'b' });
    expect(ids(once)).toEqual(['c', 'a']);
    expect(twice).toEqual(once);
    expect(ids(twice)).toEqual(['c', 'a']);
  });

  it('UT-GAL-016 remove does not modify the input state', () => {
    const state = Object.freeze(cba());
    expect(() => galleryReducer(state, { type: 'remove', id: 'b' })).not.toThrow();
    expect(state).toHaveLength(3);
    expect(ids(state)).toEqual(['c', 'b', 'a']);
  });
});

describe('galleryReducer clear', () => {
  it('UT-GAL-017 all items disappear', () => {
    const state = items(3);
    expect(galleryReducer(state, { type: 'clear' })).toEqual([]);
    expect(state).toHaveLength(3);
  });

  it.each<[string, number]>([
    ['an empty state', 0],
    ['a state with 200 items', GALLERY_LIMIT],
  ])('UT-GAL-018 clear on %s', (_n, n) => {
    expect(galleryReducer(items(n), { type: 'clear' })).toHaveLength(0);
  });

  it('UT-GAL-019 repeated clear stays empty, and the input state is not modified', () => {
    const state = Object.freeze(items(3));
    let first: GalleryItem[] | undefined;
    let second: GalleryItem[] | undefined;
    expect(() => {
      first = galleryReducer(state, { type: 'clear' });
      second = galleryReducer(first, { type: 'clear' });
    }).not.toThrow();
    expect(first).toEqual([]);
    expect(second).toEqual([]);
    expect(state).toHaveLength(3);
  });
});

describe('galleryReducer overall', () => {
  it('UT-GAL-020 invariants hold through a sequence of add → remove → clear', () => {
    const limit = GALLERY_LIMIT;
    const invariant = (s: readonly GalleryItem[]) => {
      expect(s.length).toBeLessThanOrEqual(limit);
      expect(new Set(ids(s)).size).toBe(s.length);
    };

    let s: GalleryItem[] = [];
    for (let i = 0; i < 205; i++) {
      s = galleryReducer(s, { type: 'add', item: item('n' + i), limit });
      invariant(s);
    }
    expect(s).toHaveLength(200);
    for (let i = 200; i < 205; i++) expect(ids(s)).not.toContain('n' + i);

    for (let i = 0; i < 5; i++) {
      s = galleryReducer(s, { type: 'remove', id: s[0].id });
      invariant(s);
    }
    expect(s).toHaveLength(195);

    for (let i = 0; i < 3; i++) {
      s = galleryReducer(s, { type: 'add', item: item('m' + i), limit });
      invariant(s);
    }
    expect(s).toHaveLength(198);

    s = galleryReducer(s, { type: 'clear' });
    invariant(s);
    expect(s).toHaveLength(0);

    s = galleryReducer(s, { type: 'add', item: item('z'), limit });
    invariant(s);
    expect(s).toHaveLength(1);
  });
});
