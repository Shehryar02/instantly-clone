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
      processFile(initialFile);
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

  const previewLeads = useMemo(() => {
    if (!currentSheetData.rows.length) return [];
    const mapped = mapRowsToLeads(currentSheetData.rows, mapping, {
      defaultVerification,
      source: parsedWorkbook?.sourceType || 'CSV Upload',
      listName: listName.trim(),
    });
    if (!skipDuplicates) return mapped;

    const seenInFile = new Set();
    return mapped.filter((lead) => {
      if (!lead.email) return true;
      if (existingEmails.has(lead.email) || seenInFile.has(lead.email)) return false;
      seenInFile.add(lead.email);
      return true;
    });
  }, [currentSheetData.rows, mapping, defaultVerification, parsedWorkbook?.sourceType, listName, skipDuplicates, existingEmails]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10 border border-orange-500/20 text-orange-400">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-100">Import CSV or Excel File</h2>
              <p className="text-xs text-zinc-400">
                Extract columns from <code className="text-zinc-300">.csv</code>,{' '}
                <code className="text-zinc-300">.xlsx</code>, or <code className="text-zinc-300">.xls</code> into
                your staging sheet &amp; sync to Google Sheets
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {parseError && (
            <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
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
                  : 'border-zinc-800 bg-zinc-900/30 hover:border-zinc-700 hover:bg-zinc-900/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,.tsv"
                className="hidden"
                onChange={(e) => processFile(e.target.files?.[0])}
              />
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-300 group-hover:border-orange-500/40 group-hover:text-orange-400 transition">
                <Upload className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-zinc-200">
                {isParsing ? 'Extracting spreadsheet data...' : 'Drop your CSV or Excel file here, or click to browse'}
              </p>
              <p className="mt-1.5 text-xs text-zinc-500">
                Supports <span className="text-zinc-300">.csv</span>, <span className="text-zinc-300">.xlsx</span>, and{' '}
                <span className="text-zinc-300">.xls</span> with automatic column detection
              </p>
            </div>
          ) : (
            <>
              {/* File Info Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-zinc-100">{parsedWorkbook.fileName}</p>
                    <p className="text-xs text-zinc-400">
                      {currentSheetData.rows.length} rows detected · {currentSheetData.headers.length} columns
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {parsedWorkbook.sheetNames.length > 1 && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-400">Worksheet:</span>
                      <select
                        value={selectedSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 transition"
                  >
                    Choose Another File
                  </button>
                </div>
              </div>

              {/* Column Mapping */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Column Mapping
                  </h3>
                  <span className="text-[11px] text-zinc-500">Auto-matched from your headers</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">Full Name Column</label>
                    <select
                      value={mapping.name}
                      onChange={(e) => setMapping((m) => ({ ...m, name: e.target.value }))}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">Business / Company</label>
                    <select
                      value={mapping.business}
                      onChange={(e) => setMapping((m) => ({ ...m, business: e.target.value }))}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">Email Address</label>
                    <select
                      value={mapping.email}
                      onChange={(e) => setMapping((m) => ({ ...m, email: e.target.value }))}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">Verification Status</label>
                    <select
                      value={mapping.verification}
                      onChange={(e) => setMapping((m) => ({ ...m, verification: e.target.value }))}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                        First Name Column (optional)
                      </label>
                      <select
                        value={mapping.firstName}
                        onChange={(e) => setMapping((m) => ({ ...m, firstName: e.target.value }))}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                        Last Name Column (optional)
                      </label>
                      <select
                        value={mapping.lastName}
                        onChange={(e) => setMapping((m) => ({ ...m, lastName: e.target.value }))}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-orange-500 focus:outline-none"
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

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/70">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => setSkipDuplicates(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-950 accent-orange-500"
                    />
                    Skip duplicate emails already in sheet or file
                    {skippedCount > 0 && (
                      <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
                        {skippedCount} skipped
                      </span>
                    )}
                  </label>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-400">List tag:</span>
                      <input
                        type="text"
                        value={listName}
                        onChange={(e) => setListName(e.target.value)}
                        placeholder="e.g. Q4 Founders"
                        className="w-32 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-400">Fallback status:</span>
                      <select
                        value={defaultVerification}
                        onChange={(e) => setDefaultVerification(e.target.value)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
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
              <div className="rounded-xl border border-zinc-800 overflow-hidden">
                <div className="flex items-center justify-between bg-zinc-900/70 px-4 py-2.5 border-b border-zinc-800">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                    <Table2 className="h-3.5 w-3.5 text-zinc-400" />
                    Extracted Data Preview
                  </div>
                  <span className="text-xs text-zinc-400">
                    Showing {Math.min(6, previewLeads.length)} of{' '}
                    <span className="font-semibold text-zinc-100">{previewLeads.length}</span> ready leads
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-900/40 text-zinc-400 border-b border-zinc-800/80">
                      <tr>
                        <th className="py-2 px-3 font-medium">Name</th>
                        <th className="py-2 px-3 font-medium">Business</th>
                        <th className="py-2 px-3 font-medium">Email</th>
                        <th className="py-2 px-3 font-medium">Verification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {previewLeads.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-zinc-500">
                            No extractable leads match the current mapping (or all rows are duplicates).
                          </td>
                        </tr>
                      ) : (
                        previewLeads.slice(0, 6).map((lead) => (
                          <tr key={lead.id} className="hover:bg-zinc-900/40">
                            <td className="py-2 px-3 text-zinc-100 font-medium">{lead.name}</td>
                            <td className="py-2 px-3 text-zinc-400">{lead.business || '—'}</td>
                            <td className="py-2 px-3 font-mono text-zinc-300">{lead.email || '—'}</td>
                            <td className="py-2 px-3 text-zinc-300">{lead.verification}</td>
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 bg-zinc-900/40 px-6 py-4">
          <p className="text-xs text-zinc-500">
            {parsedWorkbook
              ? `${previewLeads.length} lead${previewLeads.length === 1 ? '' : 's'} will be added to your staging sheet.`
              : 'Your data is parsed securely right in your browser.'}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleClose}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
            >
              Cancel
            </button>
            <button
              disabled={previewLeads.length === 0}
              onClick={() => handleConfirm(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none transition"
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
