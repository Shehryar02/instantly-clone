'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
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

const STAGES = [
  { id: 1, label: 'Upload' },
  { id: 2, label: 'Map columns' },
  { id: 3, label: 'Review' },
];

const FIELD_TARGETS = [
  { value: '', label: 'Keep as custom field' },
  { value: 'email', label: 'Email address *' },
  { value: 'name', label: 'Full name' },
  { value: 'firstName', label: 'First name' },
  { value: 'lastName', label: 'Last name' },
  { value: 'business', label: 'Company / business' },
  { value: 'verification', label: 'Verification status' },
];

export default function ImportFileModal({
  isOpen,
  onClose,
  existingEmails,
  onImportLeads,
  initialFile = null,
}) {
  const fileInputRef = useRef(null);
  const [stage, setStage] = useState(1);
  const [stageDir, setStageDir] = useState('forward');
  const [isDragging, setIsDragging] = useState(false);

  const navigateToStage = (nextStage) => {
    setStage((prev) => {
      const target = typeof nextStage === 'function' ? nextStage(prev) : nextStage;
      const clamped = Math.max(1, Math.min(3, target));
      if (clamped !== prev) setStageDir(clamped > prev ? 'forward' : 'backward');
      return clamped;
    });
  };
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
      setParseError('Unsupported file format. Upload a .csv, .xlsx, .xls, or .tsv file.');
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
      setStageDir('forward');
      setStage(2);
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
  const headers = useMemo(() => currentSheet?.headers || [], [currentSheet]);
  const rawRows = useMemo(() => currentSheet?.rows || [], [currentSheet]);

  const sampleByColumn = useMemo(() => {
    const map = {};
    for (const h of headers) {
      const found = rawRows.find((r) => String(r?.[h] ?? '').trim() !== '');
      map[h] = found ? String(found[h]).trim() : '—';
    }
    return map;
  }, [headers, rawRows]);

  const targetForHeader = (header) => {
    for (const key of Object.keys(mapping)) {
      if (mapping[key] === header) return key;
    }
    return '';
  };

  const assignHeaderTarget = (header, nextTarget) => {
    setMapping((prev) => {
      const updated = { ...prev };
      for (const key of Object.keys(updated)) {
        if (updated[key] === header) updated[key] = '';
      }
      if (nextTarget) {
        updated[nextTarget] = header;
      }
      return updated;
    });
  };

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
    setStage(1);
    setStageDir('forward');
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

  const stageProgressBar = (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[12px] font-medium">
        {STAGES.map((s) => {
          const active = stage === s.id;
          const done = stage > s.id;
          return (
            <button
              key={s.id}
              type="button"
              disabled={s.id > 1 && !parsedWorkbook}
              onClick={() => {
                if (s.id === 1 || parsedWorkbook) navigateToStage(s.id);
              }}
              className={`inline-flex items-center gap-1.5 transition-colors duration-[var(--of-dur-fast)] disabled:opacity-45 ${
                active ? 'text-[#155eef] font-semibold' : done ? 'text-[#047857]' : 'text-[#64748b]'
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold transition-colors duration-[var(--of-dur-fast)] ${
                  done
                    ? 'bg-[#047857] text-white of-check-pop'
                    : active
                      ? 'bg-[#155eef] text-white'
                      : 'bg-[#e2e8f0] text-[#475569]'
                }`}
              >
                {done ? <Check className="h-2.5 w-2.5" strokeWidth={2.5} /> : s.id}
              </span>
              {s.label}
            </button>
          );
        })}
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
        <div
          className="h-full w-full origin-left rounded-full bg-[#155eef] transition-transform duration-[var(--of-dur-base)] ease-[var(--of-ease-out)]"
          style={{ transform: `scaleX(${stage / 3})` }}
        />
      </div>
    </div>
  );

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) resetAndClose();
      }}
      title="Import leads"
      headerContent={stageProgressBar}
      size="md"
      dirty={Boolean(parsedWorkbook)}
      discardTitle="Discard this import?"
      discardDescription="Your uploaded file and column mapping will be cleared."
      footerClassName="justify-between"
      footer={
        <>
          <div>
            {stage > 1 ? (
              <Button variant="secondary" onClick={() => navigateToStage((s) => s - 1)}>
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Back
              </Button>
            ) : (
              <Button variant="secondary" onClick={resetAndClose}>
                Cancel
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {stage === 2 ? (
              <Button
                variant="primary"
                disabled={!mapping.email}
                onClick={() => navigateToStage(3)}
              >
                Review import
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ) : stage === 3 ? (
              <Button
                variant="primary"
                disabled={preview.accepted.length === 0}
                onClick={handleConfirmImport}
              >
                Import {preview.accepted.length} lead{preview.accepted.length === 1 ? '' : 's'}
              </Button>
            ) : null}
          </div>
        </>
      }
    >
      <div className="space-y-5">
        {parseError ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-[10px] border border-[#fecdd3] bg-[#fff1f2] p-3.5 text-[13px] text-[#9f1239]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{parseError}</span>
          </div>
        ) : null}

        {/* STAGE 1: UPLOAD */}
        <div key={stage} className={stageDir === 'backward' ? 'of-step-backward' : 'of-step-forward'}>
        {stage === 1 ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) processFile(file);
            }}
            className={`flex flex-col items-center justify-center rounded-[12px] border-2 border-dashed px-6 py-12 text-center transition-colors ${
              isDragging
                ? 'border-[#155eef] bg-[#eff4ff]'
                : 'border-[#cbd5e1] bg-[#f8fafc]'
            }`}
          >
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-[12px] bg-white border border-[#e2e8f0] text-[#155eef]">
              <Upload className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <p className="mt-4 text-[15px] font-semibold text-[#0f172a]">
              {parsedWorkbook ? parsedWorkbook.fileName : 'Drop your spreadsheet here'}
            </p>
            <p className="mt-1 text-[13px] text-[#475569]">
              Accepted formats: CSV, XLSX, XLS, TSV. Extra columns are saved as template variables.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.tsv"
              className="sr-only"
              onChange={(e) => processFile(e.target.files?.[0])}
            />
            <Button
              variant="primary"
              size="md"
              loading={isParsing}
              onClick={() => fileInputRef.current?.click()}
              className="mt-5"
            >
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {parsedWorkbook ? 'Choose another file' : 'Select file'}
            </Button>
          </div>
        ) : null}

        {/* STAGE 2: MAP COLUMNS */}
        {stage === 2 && parsedWorkbook ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#475569]">
              <span>
                File: <strong className="text-[#0f172a]">{parsedWorkbook.fileName}</strong> ({rawRows.length} rows)
              </span>
              {parsedWorkbook.sheetNames.length > 1 ? (
                <Select
                  aria-label="Worksheet"
                  value={selectedSheet}
                  onChange={(e) => {
                    const nextSheet = e.target.value;
                    setSelectedSheet(nextSheet);
                    setMapping(detectColumnMapping(parsedWorkbook.sheets[nextSheet]?.headers || []));
                  }}
                  className="!w-auto"
                >
                  {parsedWorkbook.sheetNames.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              ) : null}
            </div>

            {!mapping.email ? (
              <div role="alert" className="rounded-[8px] border border-[#fecdd3] bg-[#fff1f2] px-3.5 py-2.5 text-[13px] text-[#9f1239]">
                Map one column to <strong>Email address</strong> before continuing.
              </div>
            ) : null}

            <div className="overflow-hidden rounded-[10px] border border-[#e2e8f0]">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[12px] font-semibold text-[#475569]">
                    <th className="px-3.5 py-2.5">File column &amp; sample</th>
                    <th className="px-3.5 py-2.5 w-[220px]">Maps to</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {headers.map((header) => (
                    <tr key={header}>
                      <td className="px-3.5 py-2.5 align-middle">
                        <div className="font-semibold text-[#0f172a]">{header}</div>
                        <div className="mt-0.5 text-[12px] text-[#64748b] truncate max-w-[260px]">
                          {sampleByColumn[header]}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 align-middle">
                        <Select
                          aria-label={`Map column ${header}`}
                          value={targetForHeader(header)}
                          onChange={(e) => assignHeaderTarget(header, e.target.value)}
                        >
                          {FIELD_TARGETS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="List name (optional)" htmlFor="import-list">
                <Input
                  id="import-list"
                  placeholder="e.g. Q1 Freight Prospects"
                  value={listName}
                  onChange={(e) => setListName(e.target.value)}
                />
              </Field>
              <Field label="Default verification" htmlFor="default-ver">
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
            </div>
          </div>
        ) : null}

        {/* STAGE 3: REVIEW */}
        {stage === 3 && parsedWorkbook ? (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-[10px] border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-4">
                <div className="font-[family-name:var(--font-heading)] text-[24px] font-bold tabular-nums text-[#047857]">
                  {preview.accepted.length}
                </div>
                <div className="mt-0.5 text-[12px] font-medium text-[#065f46]">Valid rows</div>
              </div>
              <div className="rounded-[10px] border border-[#fde68a] bg-[#fffbeb] px-3 py-4">
                <div className="font-[family-name:var(--font-heading)] text-[24px] font-bold tabular-nums text-[#b45309]">
                  {preview.duplicates}
                </div>
                <div className="mt-0.5 text-[12px] font-medium text-[#92400e]">Duplicates</div>
              </div>
              <div className="rounded-[10px] border border-[#fecdd3] bg-[#fff1f2] px-3 py-4">
                <div className="font-[family-name:var(--font-heading)] text-[24px] font-bold tabular-nums text-[#be123c]">
                  {preview.rejected.length}
                </div>
                <div className="mt-0.5 text-[12px] font-medium text-[#9f1239]">Invalid rows</div>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[#0f172a] cursor-pointer">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
                className="h-4 w-4 rounded border-[#cbd5e1]"
              />
              Skip addresses already saved in your workspace
            </label>

            {preview.rejected.length > 0 ? (
              <details className="rounded-[10px] border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[13px]">
                <summary className="flex cursor-pointer items-center justify-between font-semibold text-[#9f1239] list-none">
                  <span>View {preview.rejected.length} problem row{preview.rejected.length === 1 ? '' : 's'}</span>
                  <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </summary>
                <ul className="mt-3 max-h-[180px] space-y-1.5 overflow-y-auto border-t border-[#fecdd3] pt-2.5 text-[12px] text-[#881337]">
                  {preview.rejected.slice(0, 25).map((item, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono">{item.email || item.name || `Row ${idx + 1}`}</span>
                      <span className="shrink-0 text-[#be123c]">{item.reason || 'Invalid email'}</span>
                    </li>
                  ))}
                  {preview.rejected.length > 25 ? (
                    <li className="text-[#9f1239] font-medium">
                      + {preview.rejected.length - 25} more rows…
                    </li>
                  ) : null}
                </ul>
                <button
                  type="button"
                  onClick={downloadErrors}
                  className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#155eef] hover:underline"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Download full error CSV
                </button>
              </details>
            ) : null}
          </div>
        ) : null}
        </div>
      </div>
    </Modal>
  );
}
