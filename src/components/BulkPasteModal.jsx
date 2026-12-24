'use client';

import React, { useMemo, useState } from 'react';
import { ArrowRight, Download } from 'lucide-react';
import { normalizeVerification } from '@/lib/spreadsheet';
import { classifyLeadRows, errorReportCsv } from '@/lib/leads/import';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, Textarea } from '@/components/ui/FormControls';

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

  const handleSubmit = () => {
    if (acceptedRows.length === 0) return;
    onImport(acceptedRows);
    setBulkText('');
    onClose();
  };

  const downloadErrors = () => {
    const blob = new Blob([errorReportCsv(rejectedRows)], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'import-errors.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Quick paste CSV lines"
      description="Paste one contact per line using: Name, Company, Email, Status"
      size="md"
      dirty={bulkText.trim().length > 0}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={acceptedRows.length === 0} onClick={handleSubmit}>
            Add {acceptedRows.length} lead{acceptedRows.length === 1 ? '' : 's'}
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="Contact lines"
          htmlFor="bulk-paste-input"
          help="Status defaults to Unverified if omitted. Duplicates and invalid emails are filtered automatically."
        >
          <Textarea
            id="bulk-paste-input"
            rows={8}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`Maya Chen, Northwind Logistics, maya@northwind.example, Valid\nDavid Okafor, Harborline Ops, david@harborline.example, Unverified`}
            className="font-mono text-[14px]"
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 text-[13px]">
          <span className="font-medium text-[#0f172a]">
            {acceptedRows.length} valid lead{acceptedRows.length === 1 ? '' : 's'} ready to import
          </span>
          {rejectedRows.length > 0 ? (
            <button
              type="button"
              onClick={downloadErrors}
              className="inline-flex items-center gap-1.5 font-semibold text-[#be123c] hover:underline"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              {rejectedRows.length} skipped — download error report
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
