'use client';

import React, { useState, useMemo } from 'react';
import { ClipboardPaste, X, ArrowRight } from 'lucide-react';
import { normalizeVerification } from '@/lib/spreadsheet';
import { classifyLeadRows, errorReportCsv } from '@/lib/leads/import';

export default function BulkPasteModal({ isOpen, onClose, onImport }) {
  const [bulkText, setBulkText] = useState('');

  const parsedPreview = useMemo(() => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const rows = lines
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
    return classifyLeadRows(rows);
  }, [bulkText]);
  const acceptedRows = parsedPreview.accepted;
  const rejectedRows = parsedPreview.rejected;

  if (!isOpen) return null;

  const handleSubmit = () => {
    if (acceptedRows.length === 0) return;
    onImport(acceptedRows);
    setBulkText('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-[#eaecf0] bg-[#f5f7ff] shadow-2xl shadow-black/60 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#eaecf0]/80 bg-[#f2f4f7]/50">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#eaecf0] border border-[#d0d5dd] text-[#344054]">
              <ClipboardPaste className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#182230]">Quick Paste CSV Lines</h2>
              <p className="text-xs text-[#667085]">
                Format: <code className="text-[#475467]">Name, Business, Email, Verification</code>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230] transition"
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
            className="w-full rounded-xl border border-[#eaecf0] bg-[#f2f4f7]/70 p-3.5 font-mono text-xs text-[#344054] placeholder:text-[#98a2b3] focus:border-orange-500 focus:outline-none"
          />

          <div className="flex items-center justify-between text-xs text-[#667085]">
            <span>
              {acceptedRows.length} lead{acceptedRows.length === 1 ? '' : 's'} detected
              {rejectedRows.length > 0 ? (
                <button
                  type="button"
                  className="ml-3 text-blue-700 underline"
                  onClick={() => {
                    const blob = new Blob([errorReportCsv(rejectedRows)], { type: 'text/csv' });
                    const link = document.createElement('a');
                    link.href = URL.createObjectURL(blob);
                    link.download = 'import-errors.csv';
                    link.click();
                    URL.revokeObjectURL(link.href);
                  }}
                >
                  Download error report ({rejectedRows.length})
                </button>
              ) : null}
            </span>
            <span className="text-[#98a2b3]">Status defaults to Unverified if omitted</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#eaecf0]/80 bg-[#f2f4f7]/40 px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-4 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0] transition"
          >
            Cancel
          </button>
          <button
            disabled={acceptedRows.length === 0}
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 disabled:pointer-events-none transition"
          >
            Add {acceptedRows.length} to Sheet
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
