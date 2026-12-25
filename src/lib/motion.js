'use client';

import { useEffect, useRef, useState } from 'react';

export const MOTION_DURATIONS = {
  fast: 150,
  base: 180,
  overlay: 220,
  feedback: 240,
};

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Pure helper: returns item IDs not yet present in `seenIds`.
 */
export function diffNewIds(seenIds, items, getId = (item) => item?.id) {
  if (!Array.isArray(items) || !(seenIds instanceof Set)) return [];
  const added = [];
  for (const item of items) {
    const id = getId(item);
    if (id !== undefined && id !== null && !seenIds.has(id)) {
      added.push(id);
    }
  }
  return added;
}

/**
 * Tracks newly added item IDs *after* initial hydration so only genuinely new rows
 * animate in. Never replays on initial load, 30s polling, manual refetch, or filtering/typing
 * when passed the full unfiltered dataset. Respects prefers-reduced-motion.
 */
export function useNewRowIds(items, getId = (item) => item?.id, isLoading = false) {
  const seenRef = useRef(null);
  const timersRef = useRef(new Map());
  const mountedRef = useRef(true);
  const [newIds, setNewIds] = useState(() => new Set());

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const list = Array.isArray(items) ? items : [];
    if (seenRef.current === null) {
      if (isLoading && list.length === 0) return;
      seenRef.current = new Set(
        list.map(getId).filter((id) => id !== undefined && id !== null)
      );
      return;
    }

    const added = diffNewIds(seenRef.current, list, getId);
    for (const id of added) seenRef.current.add(id);

    if (added.length === 0 || prefersReducedMotion()) return;

    Promise.resolve().then(() => {
      if (!mountedRef.current) return;
      setNewIds((prev) => {
        const next = new Set(prev);
        for (const id of added) next.add(id);
        return next;
      });
    });

    for (const id of added) {
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        if (!mountedRef.current) return;
        setNewIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, MOTION_DURATIONS.overlay + 140);
      timersRef.current.set(id, timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, isLoading]);

  return newIds;
}
