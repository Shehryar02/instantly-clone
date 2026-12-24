'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, CircleHelp } from 'lucide-react';
import Button from '@/components/ui/Button';

const ConfirmationContext = createContext(null);

export function useConfirm() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error('useConfirm requires ConfirmationProvider');
  return confirm;
}

export default function ConfirmationProvider({ children }) {
  const [question, setQuestion] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback((options) => {
    if (resolver.current) return Promise.resolve(false);
    return new Promise((resolve) => {
      resolver.current = resolve;
      setQuestion(options);
    });
  }, []);

  const settle = useCallback((approved) => {
    const resolve = resolver.current;
    resolver.current = null;
    setQuestion(null);
    resolve?.(approved);
  }, []);

  useEffect(() => () => {
    resolver.current?.(false);
    resolver.current = null;
  }, []);

  const Icon = question?.danger ? AlertTriangle : CircleHelp;

  return (
    <ConfirmationContext.Provider value={confirm}>
      {children}
      <Dialog.Root open={Boolean(question)} onOpenChange={(open) => { if (!open) settle(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#0b1220]/50" />
          <Dialog.Content
            role="alertdialog"
            className="fixed left-1/2 top-1/2 z-[60] w-[calc(100vw-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[#e2e8f0] bg-white p-6 text-[#0f172a] shadow-[0_24px_64px_rgba(15,23,42,0.24)] focus:outline-none"
          >
            <div
              className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-[10px] border ${
                question?.danger
                  ? 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
                  : 'border-[#c7d7fe] bg-[#eff4ff] text-[#155eef]'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <Dialog.Title className="font-[family-name:var(--font-heading)] text-[18px] font-semibold text-[#0f172a]">
              {question?.title}
            </Dialog.Title>
            {question?.description ? (
              <Dialog.Description className="mt-2 text-[14px] leading-6 text-[#475569]">
                {question.description}
              </Dialog.Description>
            ) : null}
            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <Button variant="secondary" onClick={() => settle(false)}>
                Cancel
              </Button>
              <Button
                variant={question?.danger ? 'danger' : 'primary'}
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
