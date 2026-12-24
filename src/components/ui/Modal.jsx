'use client';

import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X, AlertTriangle } from 'lucide-react';
import Button from './Button';

const SIZE_CLASSES = {
  sm: 'sm:max-w-[460px]',
  md: 'sm:max-w-[640px]',
  lg: 'sm:max-w-[880px]',
  xl: 'sm:max-w-[1040px]',
};

export default function Modal({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  dirty = false,
  footer = null,
  children,
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const attemptClose = () => {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onOpenChange(false);
  };

  const handleOpenChange = (nextOpen) => {
    if (!nextOpen) {
      attemptClose();
    } else {
      setConfirmDiscard(false);
      onOpenChange(true);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0b1220]/50 data-[state=open]:animate-in" />
        <Dialog.Content
          onEscapeKeyDown={(e) => {
            if (dirty && !confirmDiscard) {
              e.preventDefault();
              setConfirmDiscard(true);
            }
          }}
          onPointerDownOutside={(e) => {
            if (dirty && !confirmDiscard) {
              e.preventDefault();
              setConfirmDiscard(true);
            }
          }}
          className={`fixed z-50 flex flex-col bg-white text-[#0f172a] shadow-[0_24px_64px_rgba(15,23,42,0.22)] focus:outline-none inset-0 h-[100dvh] max-h-[100dvh] w-screen rounded-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-auto sm:max-h-[90dvh] sm:w-[calc(100vw-32px)] sm:rounded-[12px] sm:border sm:border-[#e2e8f0] ${SIZE_CLASSES[size] || SIZE_CLASSES.md}`}
        >
          {/* Sticky Header */}
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#e2e8f0] px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="font-[family-name:var(--font-heading)] text-[18px] font-semibold leading-6 text-[#0f172a]">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-1 text-[13px] leading-5 text-[#475569]">
                  {description}
                </Dialog.Description>
              ) : null}
            </div>
            <button
              type="button"
              onClick={attemptClose}
              aria-label="Close dialog"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          {/* Unsaved Changes Warning Banner */}
          {confirmDiscard ? (
            <div
              role="alert"
              className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#fde68a] bg-[#fffbeb] px-5 py-3 sm:px-6"
            >
              <div className="flex items-center gap-2 text-[13px] font-medium text-[#92400e]">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>You have unsaved changes. Discard them and close?</span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setConfirmDiscard(false)}>
                  Keep editing
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setConfirmDiscard(false);
                    onOpenChange(false);
                  }}
                >
                  Discard
                </Button>
              </div>
            </div>
          ) : null}

          {/* Scrolling Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>

          {/* Sticky Footer */}
          {footer ? (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5 sm:px-6 sm:rounded-b-[12px]">
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
