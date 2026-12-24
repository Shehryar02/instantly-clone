'use client';

import React, { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import Button from './Button';

const SIZE_CLASSES = {
  xs: 'sm:max-w-[400px]',
  sm: 'sm:max-w-[460px]',
  paste: 'sm:max-w-[540px]',
  inbox: 'sm:max-w-[580px]',
  md: 'sm:max-w-[620px]',
  wizard: 'sm:max-w-[700px]',
  lg: 'sm:max-w-[860px]',
  xl: 'sm:max-w-[860px]',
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
  bodyClassName = 'px-6 py-5',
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
    ? 'left-0 right-0 bottom-0 top-auto max-h-[88dvh] w-full rounded-t-[20px] rounded-b-none'
    : 'top-0 right-0 bottom-0 left-0 h-[100dvh] max-h-[100dvh] w-screen rounded-none';

  return (
    <>
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="of-overlay fixed top-0 right-0 bottom-0 left-0 z-50 bg-[#0b1220]/45 backdrop-blur-[4px]" />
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
            className={`of-modal-content fixed z-50 flex flex-col overflow-hidden bg-white text-[#0f172a] shadow-[0_24px_48px_-12px_rgba(11,18,32,0.22),0_0_0_1px_rgba(15,23,42,0.06)] focus:outline-none ${mobileLayoutClass} sm:right-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-auto sm:max-h-[88dvh] sm:w-[calc(100vw-32px)] sm:rounded-[18px] ${SIZE_CLASSES[size] || SIZE_CLASSES.md}`}
          >
            {/* Header */}
            <div className="shrink-0 border-b border-[#f1f5f9] bg-white px-6 pt-5 pb-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="font-[family-name:var(--font-heading)] text-[17px] font-semibold tracking-[-0.015em] leading-6 text-[#0f172a]">
                    {title}
                  </Dialog.Title>
                  {description ? (
                    <Dialog.Description className="mt-1 text-[13px] leading-5 text-[#64748b]">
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
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {headerContent ? <div className="mt-4">{headerContent}</div> : null}
            </div>

            {/* Scrolling Body */}
            <div className={`flex-1 min-h-0 overflow-y-auto bg-white ${bodyClassName}`}>
              {children}
            </div>

            {/* Footer */}
            {footer ? (
              <div
                className={`flex shrink-0 flex-wrap items-center gap-2.5 border-t border-[#f1f5f9] bg-[#fafbfc] px-6 py-4 ${footerClassName}`}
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
          <Dialog.Overlay className="of-overlay fixed top-0 right-0 bottom-0 left-0 z-[70] bg-[#0b1220]/45 backdrop-blur-[4px]" />
          <Dialog.Content
            role="alertdialog"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              keepEditingRef.current?.focus();
            }}
            className="of-modal-content fixed left-0 right-0 bottom-0 top-auto z-[70] w-full rounded-t-[20px] bg-white p-6 text-[#0f172a] shadow-[0_24px_48px_-12px_rgba(11,18,32,0.24),0_0_0_1px_rgba(15,23,42,0.06)] focus:outline-none sm:right-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-32px)] sm:max-w-[400px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[18px]"
          >
            <Dialog.Title className="font-[family-name:var(--font-heading)] text-[17px] font-semibold tracking-[-0.015em] leading-6 text-[#0f172a]">
              {discardTitle}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-[14px] leading-6 text-[#64748b]">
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
