'use client';

import { AlertCircle, RefreshCw } from 'lucide-react';
import { friendlyError } from '@/lib/api/client';
import Button from '@/components/ui/Button';

export default function RequestError({ error, onRetry }) {
  if (!error) return null;
  const text = friendlyError(error, 'Could not load this data.');

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#9f1239]"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#be123c]" strokeWidth={1.75} aria-hidden="true" />
        <span className="break-words">{text}</span>
      </div>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Retry
        </Button>
      ) : null}
    </div>
  );
}
