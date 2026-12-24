'use client';

import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export default function Drawer({
  open,
  onOpenChange,
  title = 'Navigation',
  description = '',
  side = 'left',
  footer = null,
  children,
}) {
  const isRight = side === 'right';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="of-overlay fixed top-0 right-0 bottom-0 left-0 z-50 bg-[#0b1220]/45 backdrop-blur-[4px]" />
        <Dialog.Content
          aria-describedby={description ? undefined : undefined}
          className={`fixed top-0 bottom-0 z-50 flex h-[100dvh] flex-col bg-white text-[#0f172a] shadow-[0_24px_48px_-12px_rgba(11,18,32,0.22)] focus:outline-none ${
            isRight
              ? 'of-drawer-right right-0 w-full sm:w-[420px] sm:border-l sm:border-[#f1f5f9]'
              : 'of-drawer-content left-0 w-[min(288px,85vw)] border-r border-[#f1f5f9]'
          }`}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#f1f5f9] bg-white px-6 py-4">
            <div className="min-w-0">
              <Dialog.Title className="font-[family-name:var(--font-heading)] text-[17px] font-semibold tracking-[-0.015em] leading-6 text-[#0f172a] truncate">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-0.5 text-[13px] text-[#64748b] truncate">
                  {description}
                </Dialog.Description>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={`Close ${title}`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto bg-white">{children}</div>
          {footer ? (
            <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#f1f5f9] bg-[#fafbfc] px-6 py-4">
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
