'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, CircleHelp } from 'lucide-react';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/FormControls';

const ConfirmationContext = createContext(null);

export function useConfirm() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error('useConfirm requires ConfirmationProvider');
  return confirm;
}

export default function ConfirmationProvider({ children }) {
  const [question, setQuestion] = useState(null);
  const [typedText, setTypedText] = useState('');
  const resolver = useRef(null);
  const cancelBtnRef = useRef(null);

  const confirm = useCallback((options) => {
    if (resolver.current) return Promise.resolve(false);
    setTypedText('');
    return new Promise((resolve) => {
      resolver.current = resolve;
      setQuestion(options);
    });
  }, []);

  const settle = useCallback((approved) => {
    const resolve = resolver.current;
    resolver.current = null;
    setQuestion(null);
    setTypedText('');
    resolve?.(approved);
  }, []);

  useEffect(() => () => {
    resolver.current?.(false);
    resolver.current = null;
  }, []);

  const Icon = question?.danger ? AlertTriangle : CircleHelp;
  const requiredText = question?.requireConfirmText || '';
  const confirmDisabled = Boolean(requiredText) && typedText.trim() !== requiredText.trim();

  return (
    <ConfirmationContext.Provider value={confirm}>
      {children}
      <Dialog.Root open={Boolean(question)} onOpenChange={(open) => { if (!open) settle(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="of-overlay fixed top-0 right-0 bottom-0 left-0 z-[60] bg-[#0b1220]/45 backdrop-blur-[4px]" />
          <Dialog.Content
            role="alertdialog"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              cancelBtnRef.current?.focus();
            }}
            className="of-modal-content fixed left-0 right-0 bottom-0 top-auto z-[60] w-full rounded-t-[20px] bg-white p-6 text-[#0f172a] shadow-[0_24px_48px_-12px_rgba(11,18,32,0.24),0_0_0_1px_rgba(15,23,42,0.06)] focus:outline-none sm:right-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-32px)] sm:max-w-[400px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[18px]"
          >
            <div
              className={`mb-4 inline-flex h-10 w-10 items-center justify-center rounded-full ${
                question?.danger
                  ? 'bg-[#fff1f2] text-[#be123c]'
                  : 'bg-[#eff4ff] text-[#155eef]'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>

            <Dialog.Title className="font-[family-name:var(--font-heading)] text-[17px] font-semibold tracking-[-0.015em] leading-6 text-[#0f172a]">
              {question?.title}
            </Dialog.Title>

            {question?.description ? (
              <Dialog.Description className="mt-1.5 text-[14px] leading-6 text-[#64748b]">
                {question.description}
              </Dialog.Description>
            ) : null}

            {requiredText ? (
              <div className="mt-4 space-y-1.5">
                <label
                  htmlFor="confirm-type-match"
                  className="block text-[13px] font-medium text-[#334155]"
                >
                  Type <span className="font-mono font-semibold text-[#0f172a]">{requiredText}</span> to confirm
                </label>
                <Input
                  id="confirm-type-match"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder={requiredText}
                  autoComplete="off"
                />
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <Button ref={cancelBtnRef} variant="secondary" onClick={() => settle(false)}>
                Cancel
              </Button>
              <Button
                variant={question?.danger ? 'danger' : 'primary'}
                disabled={confirmDisabled}
                onClick={() => settle(true)}
              >
                {question?.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </ConfirmationContext.Provider>
  );
}
