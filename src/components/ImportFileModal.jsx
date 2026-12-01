'use client';

import React, { useState, useRef, useMemo } from 'react';
import {
  Upload,
  FileSpreadsheet,
  X,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Table2,
  CloudUpload,
} from 'lucide-react';
import {
  VERIFICATION_OPTIONS,
  detectColumnMapping,
  mapRowsToLeads,
  parseSpreadsheetFile,
} from '@/lib/spreadsheet';
import { classifyLeadRows, errorReportCsv } from '@/lib/leads/import';

export default function ImportFileModal({
  isOpen,
  onClose,
  existingEmails,
  onImportLeads,
  initialFile = null,
}) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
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
      setParseError('Unsupported file format. Please upload a .csv, .xlsx, or .xls file.');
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
      setParseError(err instanceof Error ? err.message : 'Failed to parse spreadsheet file.');
    } finally {
      setIsParsing(false);
    }
  };

  React.useEffect(() => {
    if (isOpen && initialFile) {
      Promise.resolve().then(() => processFile(initialFile));
    }
  }, [isOpen, initialFile]);

  const handleSheetChange = (sheetName) => {
    setSelectedSheet(sheetName);
    const headers = parsedWorkbook?.sheets[sheetName]?.headers || [];
    setMapping(detectColumnMapping(headers));
  };

  const resetState = () => {
    setParsedWorkbook(null);
    setSelectedSheet('');
    setParseError('');
    setMapping({
      name: '',
      firstName: '',
      lastName: '',
      business: '',
      email: '',
      verification: '',
    });
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const currentSheetData = parsedWorkbook?.sheets[selectedSheet] || { headers: [], rows: [] };

  const classifiedLeads = useMemo(() => {
    if (!currentSheetData.rows.length) return { accepted: [], rejected: [] };
    const mapped = mapRowsToLeads(currentSheetData.rows, mapping, {
      defaultVerification,
      source: parsedWorkbook?.sourceType || 'CSV Upload',
      listName: listName.trim(),
    });
    return classifyLeadRows(mapped, { existingEmails: skipDuplicates ? existingEmails : new Set() });
  }, [currentSheetData.rows, mapping, defaultVerification, parsedWorkbook?.sourceType, listName, skipDuplicates, existingEmails]);
  const previewLeads = classifiedLeads.accepted;
  const rejectedLeads = classifiedLeads.rejected;

  const totalExtracted = useMemo(() => {
    if (!currentSheetData.rows.length) return 0;
    return mapRowsToLeads(currentSheetData.rows, mapping, {
      defaultVerification,
      source: parsedWorkbook?.sourceType || 'CSV Upload',
    }).length;
  }, [currentSheetData.rows, mapping, defaultVerification, parsedWorkbook?.sourceType]);

  const skippedCount = Math.max(0, totalExtracted - previewLeads.length);

  if (!isOpen) return null;

  const handleConfirm = (shouldSyncNow) => {
    if (previewLeads.length === 0) return;
    onImportLeads(previewLeads, shouldSyncNow);
    resetState();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-[#eaecf0] bg-[#f5f7ff] shadow-2xl shadow-black/60 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#eaecf0]/80 bg-[#f2f4f7]/50">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10 border border-orange-500/20 text-orange-400">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#182230]">Import CSV or Excel File</h2>
              <p className="text-xs text-[#667085]">
                Extract columns from <code className="text-[#475467]">.csv</code>,{' '}
                <code className="text-[#475467]">.xlsx</code>, or <code className="text-[#475467]">.xls</code> into
                your staging sheet &amp; sync to Google Sheets
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230] transition"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {parseError && (
            <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-100/40 px-4 py-3 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{parseError}</span>
            </div>
          )}

          {!parsedWorkbook ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const droppedFile = e.dataTransfer.files?.[0];
                processFile(droppedFile);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`group cursor-pointer rounded-2xl border-2 border-dashed p-12 text-center transition ${
                isDragging
                  ? 'border-orange-500 bg-orange-500/10'
                  : 'border-[#eaecf0] bg-[#f2f4f7]/30 hover:border-[#d0d5dd] hover:bg-[#f2f4f7]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,.tsv"
                className="hidden"
                onChange={(e) => processFile(e.target.files?.[0])}
              />
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f2f4f7] border border-[#eaecf0] text-[#475467] group-hover:border-orange-500/40 group-hover:text-orange-400 transition">
                <Upload className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-[#344054]">
                {isParsing ? 'Extracting spreadsheet data...' : 'Drop your CSV or Excel file here, or click to browse'}
              </p>
              <p className="mt-1.5 text-xs text-[#98a2b3]">
                Supports <span className="text-[#475467]">.csv</span>, <span className="text-[#475467]">.xlsx</span>, and{' '}
                <span className="text-[#475467]">.xls</span> with automatic column detection
              </p>
            </div>
          ) : (
            <>
              {/* File Info Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#eaecf0] bg-[#f2f4f7]/60 px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#182230]">{parsedWorkbook.fileName}</p>
                    <p className="text-xs text-[#667085]">
                      {currentSheetData.rows.length} rows detected · {currentSheetData.headers.length} columns
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {parsedWorkbook.sheetNames.length > 1 && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#667085]">Worksheet:</span>
                      <select
                        value={selectedSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        className="rounded-lg border border-[#d0d5dd] bg-[#f5f7ff] px-2.5 py-1.5 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                      >
                        {parsedWorkbook.sheetNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    onClick={resetState}
                    className="rounded-lg border border-[#d0d5dd] bg-[#f2f4f7] px-3 py-1.5 text-xs text-[#475467] hover:bg-[#eaecf0] transition"
                  >
                    Choose Another File
                  </button>
                </div>
              </div>

              {/* Column Mapping */}
              <div className="rounded-xl border border-[#eaecf0] bg-[#f2f4f7]/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#475467]">
                    Column Mapping
                  </h3>
                  <span className="text-[11px] text-[#98a2b3]">Auto-matched from your headers</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#667085] mb-1">Full Name Column</label>
                    <select
                      value={mapping.name}
                      onChange={(e) => setMapping((m) => ({ ...m, name: e.target.value }))}
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-2 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                    >
                      <option value="">
                        {mapping.firstName || mapping.lastName ? 'Use First + Last Name' : '-- Not mapped --'}
                      </option>
                      {currentSheetData.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#667085] mb-1">Business / Company</label>
                    <select
                      value={mapping.business}
                      onChange={(e) => setMapping((m) => ({ ...m, business: e.target.value }))}
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-2 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                    >
                      <option value="">-- Not mapped --</option>
                      {currentSheetData.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#667085] mb-1">Email Address</label>
                    <select
                      value={mapping.email}
                      onChange={(e) => setMapping((m) => ({ ...m, email: e.target.value }))}
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-2 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                    >
                      <option value="">-- Not mapped --</option>
                      {currentSheetData.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#667085] mb-1">Verification Status</label>
                    <select
                      value={mapping.verification}
                      onChange={(e) => setMapping((m) => ({ ...m, verification: e.target.value }))}
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-2 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                    >
                      <option value="">Default ({defaultVerification})</option>
                      {currentSheetData.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!mapping.name && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-medium text-[#667085] mb-1">
                        First Name Column (optional)
                      </label>
                      <select
                        value={mapping.firstName}
                        onChange={(e) => setMapping((m) => ({ ...m, firstName: e.target.value }))}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-1.5 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                      >
                        <option value="">-- None --</option>
                        {currentSheetData.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#667085] mb-1">
                        Last Name Column (optional)
                      </label>
                      <select
                        value={mapping.lastName}
                        onChange={(e) => setMapping((m) => ({ ...m, lastName: e.target.value }))}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-1.5 text-xs text-[#344054] focus:border-orange-500 focus:outline-none"
                      >
                        <option value="">-- None --</option>
                        {currentSheetData.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#eaecf0]/70">
                  <label className="flex items-center gap-2 text-xs text-[#475467] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => setSkipDuplicates(e.target.checked)}
                      className="rounded border-[#d0d5dd] bg-[#f5f7ff] accent-orange-500"
                    />
                    Skip duplicate emails already in sheet or file
                    {skippedCount > 0 && (
                      <span className="rounded-full bg-[#eaecf0] px-2 py-0.5 text-[11px] text-[#667085]">
                        {skippedCount} skipped
                      </span>
                    )}
                    {rejectedLeads.length > 0 && (
                      <button
                        type="button"
                        className="text-xs text-blue-700 underline"
                        onClick={() => {
                          const blob = new Blob([errorReportCsv(rejectedLeads)], { type: 'text/csv' });
                          const link = document.createElement('a');
                          link.href = URL.createObjectURL(blob);
                          link.download = 'import-errors.csv';
                          link.click();
                          URL.revokeObjectURL(link.href);
                        }}
                      >
                        Download error report
                      </button>
                    )}
                  </label>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#667085]">List tag:</span>
                      <input
                        type="text"
                        value={listName}
                        onChange={(e) => setListName(e.target.value)}
                        placeholder="e.g. Q4 Founders"
                        className="w-32 rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-1 text-xs text-[#344054] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#667085]">Fallback status:</span>
                      <select
                        value={defaultVerification}
                        onChange={(e) => setDefaultVerification(e.target.value)}
                        className="rounded-lg border border-[#eaecf0] bg-[#f5f7ff] px-2.5 py-1 text-xs text-[#344054] focus:border-blue-500 focus:outline-none"
                      >
                        {VERIFICATION_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Extracted Data Preview */}
              <div className="rounded-xl border border-[#eaecf0] overflow-hidden">
                <div className="flex items-center justify-between bg-[#f2f4f7]/70 px-4 py-2.5 border-b border-[#eaecf0]">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#344054]">
                    <Table2 className="h-3.5 w-3.5 text-[#667085]" />
                    Extracted Data Preview
                  </div>
                  <span className="text-xs text-[#667085]">
                    Showing {Math.min(6, previewLeads.length)} of{' '}
                    <span className="font-semibold text-[#182230]">{previewLeads.length}</span> ready leads
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f2f4f7]/40 text-[#667085] border-b border-[#eaecf0]/80">
                      <tr>
                        <th className="py-2 px-3 font-medium">Name</th>
                        <th className="py-2 px-3 font-medium">Business</th>
                        <th className="py-2 px-3 font-medium">Email</th>
                        <th className="py-2 px-3 font-medium">Verification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eaecf0]/60">
                      {previewLeads.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-[#98a2b3]">
                            No extractable leads match the current mapping (or all rows are duplicates).
                          </td>
                        </tr>
                      ) : (
                        previewLeads.slice(0, 6).map((lead) => (
                          <tr key={lead.id} className="hover:bg-[#f2f4f7]/40">
                            <td className="py-2 px-3 text-[#182230] font-medium">{lead.name}</td>
                            <td className="py-2 px-3 text-[#667085]">{lead.business || '—'}</td>
                            <td className="py-2 px-3 font-mono text-[#475467]">{lead.email || '—'}</td>
                            <td className="py-2 px-3 text-[#475467]">{lead.verification}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eaecf0]/80 bg-[#f2f4f7]/40 px-6 py-4">
          <p className="text-xs text-[#98a2b3]">
            {parsedWorkbook
              ? `${previewLeads.length} lead${previewLeads.length === 1 ? '' : 's'} will be added to your staging sheet.`
              : 'Your data is parsed securely right in your browser.'}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleClose}
              className="rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-4 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0] transition"
            >
              Cancel
            </button>
            <button
              disabled={previewLeads.length === 0}
              onClick={() => handleConfirm(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-[#eaecf0] px-4 py-2 text-xs font-medium text-[#182230] hover:bg-[#d0d5dd] disabled:opacity-40 disabled:pointer-events-none transition"
            >
              Show in Sheet ({previewLeads.length})
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              disabled={previewLeads.length === 0}
              onClick={() => handleConfirm(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 disabled:pointer-events-none transition"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              Import &amp; Sync to Google Sheets
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
