'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CircleHelp } from 'lucide-react';

const ConfirmationContext = createContext(null);

export function useConfirm() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error('useConfirm requires ConfirmationProvider');
  return confirm;
}

export default function ConfirmationProvider({ children }) {
  const [question, setQuestion] = useState(null);
  const resolver = useRef(null);
  const dialog = useRef(null);
  const confirm = useCallback((options) => {
    if (resolver.current) return Promise.resolve(false);
    return new Promise((resolve) => { resolver.current = resolve; setQuestion(options); });
  }, []);
  const settle = useCallback((approved) => {
    const resolve = resolver.current;
    resolver.current = null;
    setQuestion(null);
    resolve?.(approved);
  }, []);
  useEffect(() => {
    if (question && !dialog.current?.open) dialog.current?.showModal();
  }, [question]);
  useEffect(() => () => { resolver.current?.(false); resolver.current = null; }, []);

  const Icon = question?.danger ? AlertTriangle : CircleHelp;
  const actionColor = question?.danger ? '#d92d20' : '#2563eb';
  const buttonStyle = { minHeight: 40, padding: '9px 16px', border: '1px solid #d0d5dd', borderRadius: 7, background: '#ffffff', color: '#344054', fontSize: 13, fontWeight: 500, lineHeight: '20px', cursor: 'pointer', fontFamily: 'inherit' };
  return <ConfirmationContext.Provider value={confirm}>
    {children}
    {question && createPortal(
      <dialog ref={dialog} data-confirmation-dialog style={{ position: 'fixed', inset: 0, margin: 'auto', width: 'min(420px, calc(100vw - 32px))', height: 'fit-content', maxHeight: 'calc(100dvh - 32px)', boxSizing: 'border-box', padding: 0, overflow: 'auto', border: '1px solid #e4e7ec', borderRadius: 14, background: '#ffffff', color: '#182230', boxShadow: '0 24px 80px #10182830', fontFamily: 'var(--font-geist-sans), system-ui, sans-serif' }} role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-description"
        onCancel={(event) => { event.preventDefault(); settle(false); }} onClose={() => settle(false)}
        onClick={(event) => { if (event.target === event.currentTarget) settle(false); }}>
        <div style={{ padding: 26 }}>
          <style>{`[data-confirmation-dialog]::backdrop { background: rgba(16,24,40,.45); backdrop-filter: blur(3px); } [data-confirmation-dialog] button:focus-visible { outline: 3px solid #93b4fa; outline-offset: 2px; } [data-confirmation-dialog] button:hover { filter: brightness(.96); }`}</style>
          <div style={{ display: 'grid', placeItems: 'center', boxSizing: 'border-box', width: 48, height: 48, marginBottom: 18, borderRadius: '50%', color: actionColor, background: question.danger ? '#fee4e2' : '#eff4ff', border: `5px solid ${question.danger ? '#fef3f2' : '#f8faff'}` }}><Icon size={22} /></div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: '-0.3px', lineHeight: 1.4, color: '#182230' }} id="confirmation-title">{question.title}</h2>
          <p style={{ margin: '10px 0 0', fontSize: 13, lineHeight: 1.7, color: '#667085', overflowWrap: 'anywhere' }} id="confirmation-description">{question.description}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10, marginTop: 26 }}>
            <button type="button" style={buttonStyle} autoFocus onClick={() => settle(false)}>Cancel</button>
            <button type="button" style={{ ...buttonStyle, color: '#ffffff', background: actionColor, borderColor: actionColor }} onClick={() => settle(true)}>{question.confirmLabel || 'Confirm'}</button>
          </div>
        </div>
      </dialog>, document.body)}
  </ConfirmationContext.Provider>;
}
