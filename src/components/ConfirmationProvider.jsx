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
          <Dialog.Overlay className="of-overlay fixed inset-0 z-[60] bg-[#0b1220]/50 backdrop-blur-[2px]" />
          <Dialog.Content
            role="alertdialog"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              cancelBtnRef.current?.focus();
            }}
            className="of-modal-content fixed inset-x-0 bottom-0 top-auto z-[60] w-full rounded-t-[16px] border-t border-[#e2e8f0] bg-white p-6 text-[#0f172a] shadow-[0_24px_64px_rgba(11,18,32,0.24)] focus:outline-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-32px)] sm:max-w-[400px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[16px] sm:border"
          >
            <div
              className={`mb-4 inline-flex h-10 w-10 items-center justify-center rounded-[10px] border ${
                question?.danger
                  ? 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
                  : 'border-[#c7d7fe] bg-[#eff4ff] text-[#155eef]'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>

            <Dialog.Title className="font-[family-name:var(--font-heading)] text-[18px] font-semibold leading-6 text-[#0f172a]">
              {question?.title}
            </Dialog.Title>

            {question?.description ? (
              <Dialog.Description className="mt-2 text-[14px] leading-6 text-[#475569]">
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
