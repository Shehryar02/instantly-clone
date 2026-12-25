'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

const VARIANTS = {
  primary:
    'border border-[#155eef] bg-[#155eef] text-white hover:bg-[#1048bc] hover:border-[#1048bc] hover:shadow-[0_2px_6px_rgba(21,94,239,0.22)]',
  secondary:
    'border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc] hover:border-[#94a3b8] hover:shadow-[0_1px_3px_rgba(15,23,42,0.06)]',
  ghost:
    'border border-transparent bg-transparent text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]',
  danger:
    'border border-[#be123c] bg-[#be123c] text-white hover:bg-[#9f1239] hover:border-[#9f1239] hover:shadow-[0_2px_6px_rgba(190,18,60,0.2)]',
  'danger-outline':
    'border border-[#fecdd3] bg-white text-[#be123c] hover:bg-[#fff1f2] hover:border-[#fda4af]',
};

const SIZES = {
  sm: 'min-h-[36px] sm:min-h-[34px] px-3 text-[13px]',
  md: 'min-h-[44px] sm:min-h-[40px] px-4 text-[14px]',
  icon: 'h-[44px] w-[44px] sm:h-[40px] sm:w-[40px] p-0',
};

export default function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-[8px] font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-[var(--of-dur-fast)] ease-[var(--of-ease-out)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none disabled:active:scale-100 whitespace-nowrap ${VARIANTS[variant] || VARIANTS.secondary} ${SIZES[size] || SIZES.md} ${className}`}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" strokeWidth={1.75} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
