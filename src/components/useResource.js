'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { requestJson } from '@/lib/api/client';

/**
 * TanStack Query backed resource hook with optional 30s polling (paused when tab is hidden).
 * Keeps old data visible on background refresh (`isFetching`) while showing initial `loading` only on first load.
 */
export default function useResource(url, field, { queryKey, refetchInterval = false } = {}) {
  const queryClient = useQueryClient();
  const key = useMemo(() => queryKey || ['resource', url, field], [queryKey, url, field]);

  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const result = await requestJson(url, { signal });
      return field ? result[field] || [] : result;
    },
    refetchInterval,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    const onChange = () => {
      queryClient.invalidateQueries({ queryKey: key });
    };
    window.addEventListener('outreach:data-changed', onChange);
    return () => window.removeEventListener('outreach:data-changed', onChange);
  }, [queryClient, key]);

  const refresh = useCallback(() => query.refetch(), [query]);

  return {
    data: query.data ?? (field ? [] : null),
    loading: query.isLoading,
    fetching: query.isFetching,
    isFetching: query.isFetching,
    error: query.error ? query.error.message : '',
    refresh,
  };
}

export function dataChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('outreach:data-changed'));
  }
}

export function useAction(onError) {
  const [pending, setPending] = useState(null);
  const busy = useRef(false);
  const run = async (key, action) => {
    if (busy.current) return;
    busy.current = true;
    setPending(key);
    try {
      return await action();
    } catch (err) {
      onError?.('err', err?.message || 'Action failed');
    } finally {
      busy.current = false;
      setPending(null);
    }
  };
  return { pending, run };
}
