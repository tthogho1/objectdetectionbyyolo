import { useCallback, useEffect, useRef, useState } from 'react';
import { GALLERY_LIMIT } from '../constants';
import type { GalleryItem } from '../types';

export type GalleryAction =
  | { type: 'add'; item: GalleryItem; limit: number }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

/** Pure reducer: newest first, never more than `limit` items. */
export function galleryReducer(state: readonly GalleryItem[], action: GalleryAction): GalleryItem[] {
  switch (action.type) {
    case 'add':
      if (state.length >= action.limit) return state as GalleryItem[];
      return [action.item, ...state];
    case 'remove':
      return state.filter(i => i.id !== action.id);
    case 'clear':
      return [];
  }
}

export interface Gallery {
  items: GalleryItem[];
  /** Synchronous count, including adds not yet rendered. */
  count: () => number;
  /** Returns false (and revokes the item's Object URL) when full or unmounted. */
  add: (item: GalleryItem) => boolean;
  remove: (id: string) => void;
  clear: () => void;
}

/**
 * Gallery state. The list lives in a ref (source of truth for synchronous checks) mirrored to state.
 * Object URLs are revoked on remove / clear / unmount.
 */
export function useGallery(limit = GALLERY_LIMIT): Gallery {
  const itemsRef = useRef<GalleryItem[]>([]);
  const disposedRef = useRef(false);
  const [items, setItems] = useState<GalleryItem[]>([]);

  /** Applies the action; returns false when the reducer left the list unchanged. */
  const apply = useCallback((action: GalleryAction) => {
    const next = galleryReducer(itemsRef.current, action);
    if (next === itemsRef.current) return false;
    itemsRef.current = next;
    setItems(next);
    return true;
  }, []);

  const add = useCallback(
    (item: GalleryItem) => {
      // The limit is enforced by the reducer; a rejected item's URL is released here.
      const added = !disposedRef.current && apply({ type: 'add', item, limit });
      if (!added) URL.revokeObjectURL(item.objectUrl);
      return added;
    },
    [apply, limit]
  );

  const remove = useCallback(
    (id: string) => {
      const item = itemsRef.current.find(i => i.id === id);
      if (!item) return;
      URL.revokeObjectURL(item.objectUrl);
      apply({ type: 'remove', id });
    },
    [apply]
  );

  const clear = useCallback(() => {
    itemsRef.current.forEach(i => URL.revokeObjectURL(i.objectUrl));
    apply({ type: 'clear' });
  }, [apply]);

  const count = useCallback(() => itemsRef.current.length, []);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      itemsRef.current.forEach(i => URL.revokeObjectURL(i.objectUrl));
      itemsRef.current = [];
    };
  }, []);

  return { items, count, add, remove, clear };
}
