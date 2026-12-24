'use client';

import { useId } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import Button from './Button';

export default function ErrorView({
  title = 'Something went wrong',
  description = 'An unexpected error occurred while loading this page. Your data has not been lost.',
  digest,
  onReset,
  homeHref = '/',
  homeLabel = 'Go to homepage',
}) {
  const reactId = useId();
  const refId = digest || `ERR-${reactId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'CLIENT'}`;

  return (
    <div className="min-h-[60vh] flex items-center justify-center bg-[#f8fafc] px-4 py-16">
      <div className="w-full max-w-[480px] of-surface-card p-6 sm:p-8 space-y-5">
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#fecdd3] bg-[#fff1f2] text-[#be123c]">
          <AlertTriangle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="font-[family-name:var(--font-heading)] text-[22px] font-bold text-[#0f172a]">
            {title}
          </h1>
          <p className="text-[14px] leading-6 text-[#475569]">{description}</p>
          <p className="text-[12px] text-[#64748b]">
            Reference ID: <span className="font-mono font-semibold text-[#334155]">{refId}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {onReset ? (
            <Button variant="primary" onClick={onReset}>
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Try again
            </Button>
          ) : null}
          <Link href={homeHref} className="of-btn-secondary !min-h-[40px] text-[14px]">
            {homeLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
