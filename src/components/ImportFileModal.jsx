'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Download, Upload } from 'lucide-react';
import {
  VERIFICATION_OPTIONS,
  detectColumnMapping,
  mapRowsToLeads,
  parseSpreadsheetFile,
} from '@/lib/spreadsheet';
import { classifyLeadRows, errorReportCsv } from '@/lib/leads/import';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormControls';

export default function ImportFileModal({
  isOpen,
  onClose,
  existingEmails,
  onImportLeads,
  initialFile = null,
}) {
  const fileInputRef = useRef(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState('');
  const [parsedWorkbook, setParsedWorkbook] = useState(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [mapping, setMapping] = useState({
    name: '',
    firstName: '',
    lastName: '',
    business: '',
    email: '',
    verification: '',
  });
  const [defaultVerification, setDefaultVerification] = useState('Unverified');
  const [listName, setListName] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  const processFile = async (file) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['csv', 'xlsx', 'xls', 'tsv'].includes(ext)) {
      setParseError('Unsupported file format. Upload a .csv, .xlsx, or .xls file.');
      return;
    }
    setParsedWorkbook(null);
    setIsParsing(true);
    setParseError('');
    try {
      const result = await parseSpreadsheetFile(file);
      if (!result.sheetNames.length) {
        setParseError('No worksheets or data found in this file.');
        return;
      }
      const firstNonEmpty =
        result.sheetNames.find((s) => result.sheets[s]?.rows?.length > 0) || result.sheetNames[0];
      const headers = result.sheets[firstNonEmpty]?.headers || [];
      setParsedWorkbook(result);
      setSelectedSheet(firstNonEmpty);
      setMapping(detectColumnMapping(headers));
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not read spreadsheet file.');
    } finally {
      setIsParsing(false);
    }
  };

  useEffect(() => {
    if (isOpen && initialFile) {
      Promise.resolve().then(() => processFile(initialFile));
    }
  }, [isOpen, initialFile]);

  const currentSheet = parsedWorkbook?.sheets?.[selectedSheet];
  const headers = currentSheet?.headers || [];
  const rawRows = useMemo(() => currentSheet?.rows || [], [currentSheet]);

  const preview = useMemo(() => {
    if (!rawRows.length || !mapping.email) {
      return { accepted: [], rejected: [], duplicates: 0 };
    }
    const mapped = mapRowsToLeads(rawRows, mapping, {
      defaultVerification,
      listName: listName.trim(),
      source: parsedWorkbook?.fileName || 'File Import',
    });
    const classified = classifyLeadRows(mapped);
    let duplicates = 0;
    const existingSet = existingEmails instanceof Set ? existingEmails : new Set();
    const accepted = classified.accepted.filter((lead) => {
      if (skipDuplicates && existingSet.has(String(lead.email || '').toLowerCase())) {
        duplicates += 1;
        return false;
      }
      return true;
    });
    return { accepted, rejected: classified.rejected, duplicates };
  }, [rawRows, mapping, defaultVerification, listName, parsedWorkbook, existingEmails, skipDuplicates]);

  const resetAndClose = () => {
    setParsedWorkbook(null);
    setSelectedSheet('');
    setParseError('');
    onClose();
  };

  const handleConfirmImport = () => {
    if (!preview.accepted.length) return;
    onImportLeads(preview.accepted);
    resetAndClose();
  };

  const downloadErrors = () => {
    const blob = new Blob([errorReportCsv(preview.rejected)], { type: 'text/csv' });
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
        if (!next) resetAndClose();
      }}
      title="Import leads from CSV or Excel"
      description="Map your columns, review skipped rows, and assign an optional list name."
      size="lg"
      dirty={Boolean(parsedWorkbook)}
      footer={
        <>
          <Button variant="secondary" onClick={resetAndClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!parsedWorkbook || preview.accepted.length === 0}
            onClick={handleConfirmImport}
          >
            Import {preview.accepted.length} lead{preview.accepted.length === 1 ? '' : 's'}
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-6 text-center">
          <Upload className="h-6 w-6 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
          <p className="mt-2 text-[14px] font-semibold text-[#0f172a]">
            {parsedWorkbook ? parsedWorkbook.fileName : 'Choose a .csv, .xlsx, or .xls file'}
          </p>
          <p className="mt-1 text-[13px] text-[#475569]">
            Extra columns are preserved as custom fields for email templates.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.tsv"
            className="sr-only"
            onChange={(e) => processFile(e.target.files?.[0])}
          />
          <Button
            variant="secondary"
            size="sm"
            loading={isParsing}
            onClick={() => fileInputRef.current?.click()}
            className="mt-4"
          >
            {parsedWorkbook ? 'Choose another file' : 'Select file'}
          </Button>
        </div>

        {parseError ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-[10px] border border-[#fecdd3] bg-[#fff1f2] p-3.5 text-[13px] text-[#9f1239]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{parseError}</span>
          </div>
        ) : null}

        {parsedWorkbook ? (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {parsedWorkbook.sheetNames.length > 1 ? (
                <Field label="Worksheet" htmlFor="import-sheet">
                  <Select
                    id="import-sheet"
                    value={selectedSheet}
                    onChange={(e) => {
                      const nextSheet = e.target.value;
                      setSelectedSheet(nextSheet);
                      setMapping(detectColumnMapping(parsedWorkbook.sheets[nextSheet]?.headers || []));
                    }}
                  >
                    {parsedWorkbook.sheetNames.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </Select>
                </Field>
              ) : null}

              <Field label="Email column" htmlFor="map-email" required error={!mapping.email ? 'Select the column containing email addresses.' : ''}>
                <Select
                  id="map-email"
                  value={mapping.email}
                  error={!mapping.email}
                  onChange={(e) => setMapping({ ...mapping, email: e.target.value })}
                >
                  <option value="">Select column…</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </Select>
              </Field>

              <Field label="Full name column" htmlFor="map-name">
                <Select
                  id="map-name"
                  value={mapping.name}
                  onChange={(e) => setMapping({ ...mapping, name: e.target.value })}
                >
                  <option value="">None</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </Select>
              </Field>

              <Field label="First name column" htmlFor="map-first">
                <Select
                  id="map-first"
                  value={mapping.firstName}
                  onChange={(e) => setMapping({ ...mapping, firstName: e.target.value })}
                >
                  <option value="">None</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </Select>
              </Field>

              <Field label="Company / business column" htmlFor="map-biz">
                <Select
                  id="map-biz"
                  value={mapping.business}
                  onChange={(e) => setMapping({ ...mapping, business: e.target.value })}
                >
                  <option value="">None</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </Select>
              </Field>

              <Field label="Verification status column" htmlFor="map-ver">
                <Select
                  id="map-ver"
                  value={mapping.verification}
                  onChange={(e) => setMapping({ ...mapping, verification: e.target.value })}
                >
                  <option value="">Use default below</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </Select>
              </Field>

              <Field label="Default verification status" htmlFor="default-ver">
                <Select
                  id="default-ver"
                  value={defaultVerification}
                  onChange={(e) => setDefaultVerification(e.target.value)}
                >
                  {VERIFICATION_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </Select>
              </Field>

              <Field label="List name (optional)" htmlFor="import-list">
                <Input
                  id="import-list"
                  placeholder="e.g. Q1 Freight Prospects"
                  value={listName}
                  onChange={(e) => setListName(e.target.value)}
                />
              </Field>
            </div>

            <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[#0f172a] cursor-pointer">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
                className="h-4 w-4 rounded border-[#cbd5e1]"
              />
              Skip addresses already in your workspace
            </label>

            {/* Error & Import Summary */}
            <div className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-4 space-y-2 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#0f172a]">
                  Ready to import: {preview.accepted.length} lead{preview.accepted.length === 1 ? '' : 's'}
                </span>
                <span className="text-[#475569]">
                  {rawRows.length} total rows · {preview.duplicates} already saved · {preview.rejected.length} invalid/duplicate
                </span>
              </div>
              {preview.rejected.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e8f0] pt-2">
                  <span className="text-[#be123c]">
                    {preview.rejected.length} row{preview.rejected.length === 1 ? '' : 's'} had missing/invalid emails or duplicates in the file.
                  </span>
                  <button
                    type="button"
                    onClick={downloadErrors}
                    className="inline-flex items-center gap-1 font-semibold text-[#155eef] hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Download error CSV
                  </button>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
