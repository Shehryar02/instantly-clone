'use client';

import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export default function Drawer({ open, onOpenChange, title = 'Navigation', children }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0b1220]/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex h-[100dvh] w-[min(288px,85vw)] flex-col border-r border-[#e2e8f0] bg-white shadow-[0_24px_64px_rgba(15,23,42,0.22)] focus:outline-none"
        >
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#e2e8f0] px-4">
            <Dialog.Title className="text-[15px] font-semibold text-[#0f172a]">
              {title}
            </Dialog.Title>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Close navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[8px] text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
            >
              <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
