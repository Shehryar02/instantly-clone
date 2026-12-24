'use client';

import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { normalizeVerification } from '@/lib/spreadsheet';
import { classifyLeadRows, errorReportCsv } from '@/lib/leads/import';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/FormControls';

export default function BulkPasteModal({ isOpen, onClose, onImport }) {
  const [bulkText, setBulkText] = useState('');
  const [listName, setListName] = useState('');

  const parsedPreview = useMemo(() => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const rows = lines
      .map((line) => {
        const parts = line.split(',').map((s) => s.trim());
        const [rawName = '', rawBiz = '', rawEmail = '', rawVer = 'Unverified'] =
          parts.length === 1 && parts[0].includes('@')
            ? ['', '', parts[0], 'Unverified']
            : parts;
        if (!rawName && !rawEmail) return null;
        return {
          id: crypto.randomUUID(),
          name: rawName || rawEmail.split('@')[0] || 'Unnamed Lead',
          business: rawBiz,
          email: rawEmail.toLowerCase(),
          list_name: listName.trim(),
          verification: normalizeVerification(rawVer, 'Unverified'),
          source: 'CSV Paste',
          synced: false,
          syncedAt: null,
        };
      })
      .filter(Boolean);
    return classifyLeadRows(rows);
  }, [bulkText, listName]);

  const acceptedRows = parsedPreview.accepted;
  const rejectedRows = parsedPreview.rejected;

  const handleSubmit = () => {
    if (acceptedRows.length === 0) return;
    onImport(acceptedRows);
    setBulkText('');
    setListName('');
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
      title="Bulk paste leads"
      size="paste"
      dirty={bulkText.trim().length > 0}
      discardTitle="Discard pasted leads?"
      discardDescription="The contacts you pasted have not been added yet."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={acceptedRows.length === 0} onClick={handleSubmit}>
            Add {acceptedRows.length} lead{acceptedRows.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="bulk-paste-input" className="text-[13px] font-semibold text-[#0f172a]">
              Contacts
            </label>
            <span className="text-[12px] font-semibold tabular-nums text-[#155eef]">
              {acceptedRows.length} email{acceptedRows.length === 1 ? '' : 's'} detected
            </span>
          </div>
          <p className="font-mono text-[12px] text-[#475569]">
            Format: Name, Company, Email, Status (or one email per line)
          </p>
          <Textarea
            id="bulk-paste-input"
            rows={9}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`Maya Chen, Northwind Logistics, maya@northwind.example, Valid\nDavid Okafor, Harborline Ops, david@harborline.example, Unverified`}
            className="font-mono text-[13px] leading-6"
          />
          {rejectedRows.length > 0 ? (
            <div className="flex items-center justify-between pt-1 text-[12px]">
              <span className="text-[#be123c]">
                {rejectedRows.length} invalid or duplicate line{rejectedRows.length === 1 ? '' : 's'} skipped
              </span>
              <button
                type="button"
                onClick={downloadErrors}
                className="inline-flex items-center gap-1 font-semibold text-[#155eef] hover:underline"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Error CSV
              </button>
            </div>
          ) : null}
        </div>

        <Field label="List name (optional)" htmlFor="bulk-paste-list">
          <Input
            id="bulk-paste-list"
            placeholder="e.g. Q1 Outbound Batch"
            value={listName}
            onChange={(e) => setListName(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
