'use client';

import React, { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import Button from './Button';

const SIZE_CLASSES = {
  xs: 'sm:max-w-[400px]',
  sm: 'sm:max-w-[480px]',
  paste: 'sm:max-w-[560px]',
  inbox: 'sm:max-w-[600px]',
  md: 'sm:max-w-[640px]',
  wizard: 'sm:max-w-[720px]',
  lg: 'sm:max-w-[880px]',
  xl: 'sm:max-w-[880px]',
};

const SMALL_SIZES = new Set(['xs', 'sm']);

export default function Modal({
  open,
  onOpenChange,
  title,
  description,
  headerContent = null,
  headerRight = null,
  size = 'md',
  dirty = false,
  discardTitle = 'Discard unsaved changes?',
  discardDescription = 'Your unsaved edits will be lost if you close this dialog.',
  footer = null,
  footerClassName = 'justify-end',
  bodyClassName = 'px-5 py-5 sm:px-6',
  children,
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const keepEditingRef = useRef(null);
  const isSmall = SMALL_SIZES.has(size);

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

  const mobileLayoutClass = isSmall
    ? 'inset-x-0 bottom-0 top-auto max-h-[88dvh] w-full rounded-t-[16px] rounded-b-none border-t border-[#e2e8f0]'
    : 'inset-0 h-[100dvh] max-h-[100dvh] w-screen rounded-none';

  return (
    <>
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="of-overlay fixed inset-0 z-50 bg-[#0b1220]/50 backdrop-blur-[2px]" />
          <Dialog.Content
            aria-describedby={description ? undefined : undefined}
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
            className={`of-modal-content fixed z-50 flex flex-col bg-white text-[#0f172a] shadow-[0_24px_64px_rgba(11,18,32,0.22)] focus:outline-none ${mobileLayoutClass} sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-auto sm:max-h-[90dvh] sm:w-[calc(100vw-32px)] sm:rounded-[16px] sm:border sm:border-[#e2e8f0] ${SIZE_CLASSES[size] || SIZE_CLASSES.md}`}
          >
            {/* Header */}
            <div className="shrink-0 border-b border-[#e2e8f0] px-5 py-4 sm:px-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="font-[family-name:var(--font-heading)] text-[18px] font-semibold leading-6 text-[#0f172a]">
                    {title}
                  </Dialog.Title>
                  {description ? (
                    <Dialog.Description className="mt-1 text-[13px] leading-5 text-[#475569]">
                      {description}
                    </Dialog.Description>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {headerRight}
                  <button
                    type="button"
                    onClick={attemptClose}
                    aria-label="Close dialog"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {headerContent ? <div className="mt-3.5">{headerContent}</div> : null}
            </div>

            {/* Scrolling Body */}
            <div className={`flex-1 min-h-0 overflow-y-auto ${bodyClassName}`}>{children}</div>

            {/* Footer */}
            {footer ? (
              <div
                className={`flex shrink-0 flex-wrap items-center gap-2.5 border-t border-[#e2e8f0] bg-white px-5 py-3.5 sm:px-6 sm:rounded-b-[16px] ${footerClassName}`}
              >
                {footer}
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Dedicated Small Unsaved Changes Dialog (400px, bottom sheet on mobile) */}
      <Dialog.Root open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <Dialog.Portal>
          <Dialog.Overlay className="of-overlay fixed inset-0 z-[70] bg-[#0b1220]/50 backdrop-blur-[2px]" />
          <Dialog.Content
            role="alertdialog"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              keepEditingRef.current?.focus();
            }}
            className="of-modal-content fixed inset-x-0 bottom-0 top-auto z-[70] w-full rounded-t-[16px] border-t border-[#e2e8f0] bg-white p-6 text-[#0f172a] shadow-[0_24px_64px_rgba(11,18,32,0.24)] focus:outline-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-32px)] sm:max-w-[400px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[16px] sm:border"
          >
            <Dialog.Title className="font-[family-name:var(--font-heading)] text-[18px] font-semibold leading-6 text-[#0f172a]">
              {discardTitle}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-[14px] leading-6 text-[#475569]">
              {discardDescription}
            </Dialog.Description>
            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <Button
                ref={keepEditingRef}
                variant="secondary"
                onClick={() => setConfirmDiscard(false)}
              >
                Keep editing
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmDiscard(false);
                  onOpenChange(false);
                }}
              >
                Discard
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
