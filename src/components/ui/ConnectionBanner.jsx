'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import Button from './Button';

export default function ConnectionBanner({ serverDown = false, onRetry }) {
  const [offline, setOffline] = useState(false);
  const wasDisconnected = useRef(false);

  useEffect(() => {
    const sync = () => {
      const isOff = typeof navigator !== 'undefined' && navigator.onLine === false;
      setOffline(isOff);
      if (isOff) {
        wasDisconnected.current = true;
      } else if (wasDisconnected.current) {
        wasDisconnected.current = false;
        toast.success('Back online. Refreshing workspace data.');
        onRetry?.();
      }
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, [onRetry]);

  useEffect(() => {
    if (serverDown) {
      wasDisconnected.current = true;
    } else if (!offline && wasDisconnected.current) {
      wasDisconnected.current = false;
      toast.success('Connection restored.');
    }
  }, [serverDown, offline]);

  if (!offline && !serverDown) return null;

  return (
    <div
      role="alert"
      className="of-banner-in flex flex-wrap items-center justify-between gap-3 border-b border-[#fecdd3] bg-[#fff1f2] px-4 py-2.5 text-[13px] text-[#9f1239]"
    >
      <div className="flex items-center gap-2 font-medium">
        <WifiOff className="h-4 w-4 shrink-0 text-[#be123c]" strokeWidth={1.75} aria-hidden="true" />
        <span>
          {offline
            ? 'You are offline. Changes cannot be saved until your internet connection returns.'
            : 'Unable to reach the OutreachFlow server or database. Retrying automatically…'}
        </span>
      </div>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Retry now
        </Button>
      ) : null}
    </div>
  );
}
