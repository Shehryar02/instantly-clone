'use client';

import { useCallback, useEffect, useState } from 'react';

export function readUrlParam(key, fallback = '') {
  if (typeof window === 'undefined') return fallback;
  const val = new URLSearchParams(window.location.search).get(key);
  return val ?? fallback;
}

export function writeUrlParams(updates, { push = false } = {}) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(updates)) {
    if (v === '' || v === null || v === undefined) url.searchParams.delete(k);
    else url.searchParams.set(k, String(v));
  }
  const nextHref = `${url.pathname}${url.search}${url.hash}`;
  if (nextHref === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    return;
  }
  if (push) window.history.pushState({}, '', nextHref);
  else window.history.replaceState({}, '', nextHref);
}

export function useUrlParam(key, fallback = '', { push = false, allowedValues = null } = {}) {
  const validate = useCallback(
    (raw) => {
      if (!raw) return fallback;
      if (allowedValues && !allowedValues.includes(raw)) return fallback;
      return raw;
    },
    [fallback, allowedValues]
  );

  const [value, setValue] = useState(fallback);

  useEffect(() => {
    const syncFromUrl = () => {
      setValue(validate(readUrlParam(key, fallback)));
    };
    Promise.resolve().then(syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [key, fallback, validate]);

  const setParam = useCallback(
    (next) => {
      const resolved = validate(next);
      setValue(resolved);
      writeUrlParams({ [key]: resolved === fallback ? '' : resolved }, { push });
    },
    [key, fallback, push, validate]
  );

  return [value, setParam];
}
