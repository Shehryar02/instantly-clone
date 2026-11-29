'use client';

import React, { useState, useMemo } from 'react';
import { ClipboardPaste, X, ArrowRight } from 'lucide-react';
import { normalizeVerification } from '@/lib/spreadsheet';

export default function BulkPasteModal({ isOpen, onClose, onImport }) {
  const [bulkText, setBulkText] = useState('');

  const parsedPreview = useMemo(() => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    return lines
      .map((line) => {
        const [rawName = '', rawBiz = '', rawEmail = '', rawVer = 'Unverified'] = line
          .split(',')
          .map((s) => s.trim());

        if (!rawName && !rawEmail) return null;

        return {
          id: crypto.randomUUID(),
          name: rawName || rawEmail.split('@')[0] || 'Unnamed Lead',
          business: rawBiz,
          email: rawEmail.toLowerCase(),
          verification: normalizeVerification(rawVer, 'Unverified'),
          source: 'CSV Paste',
          synced: false,
          syncedAt: null,
        };
      })
      .filter(Boolean);
  }, [bulkText]);

  if (!isOpen) return null;

  const handleSubmit = () => {
    if (parsedPreview.length === 0) return;
    onImport(parsedPreview);
    setBulkText('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-200">
              <ClipboardPaste className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-100">Quick Paste CSV Lines</h2>
              <p className="text-xs text-zinc-400">
                Format: <code className="text-zinc-300">Name, Business, Email, Verification</code>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <textarea
            rows={8}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`John Doe, Acme Roofing, john@acmeroofing.com, Valid\nSarah Lee, Peak Solar, sarah@peaksolar.io, Risky\nAlex Rivera, Bright Dental, alex@brightdental.co, Unverified`}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-orange-500 focus:outline-none"
          />

          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>
              {parsedPreview.length} lead{parsedPreview.length === 1 ? '' : 's'} detected
            </span>
            <span className="text-zinc-500">Status defaults to Unverified if omitted</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-zinc-800/80 bg-zinc-900/40 px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            Cancel
          </button>
          <button
            disabled={parsedPreview.length === 0}
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 disabled:pointer-events-none transition"
          >
            Add {parsedPreview.length} to Sheet
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
