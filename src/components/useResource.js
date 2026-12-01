'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { requestJson } from '@/lib/api/client';

export default function useResource(url, field) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(null);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await requestJson(url, { signal: controller.signal });
      if (!controller.signal.aborted) setData(result[field] || []);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || 'Unable to load data');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [url, field]);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) refresh(); });
    const onChange = () => refresh();
    window.addEventListener('outreach:data-changed', onChange);
    return () => { active = false; request.current?.abort(); window.removeEventListener('outreach:data-changed', onChange); };
  }, [refresh]);
  return { data, loading, error, refresh, setData };
}

export function dataChanged() {
  window.dispatchEvent(new Event('outreach:data-changed'));
}

export function useAction(onError) {
  const [pending, setPending] = useState(null);
  const busy = useRef(false);
  const run = async (key, action) => {
    if (busy.current) return;
    busy.current = true;
    setPending(key);
    try { return await action(); }
    catch (err) { onError?.('err', err.message || 'Action failed'); }
    finally { busy.current = false; setPending(null); }
  };
  return { pending, run };
}
