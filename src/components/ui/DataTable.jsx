'use client';

import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import Button from './Button';

export default function DataTable({
  rows = [],
  columns = [],
  rowKey = (row) => row.id,
  newRowIds = null,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search…',
  toolbarExtra = null,
  renderMobileCard,
  emptyState = null,
  pageSize = 15,
}) {
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, safePage, pageSize]);

  return (
    <div className="of-surface-card overflow-hidden">
      {(onSearchChange || toolbarExtra) ? (
        <div className="flex flex-col gap-3 border-b border-[#e2e8f0] p-4 lg:flex-row lg:items-center lg:justify-between">
          {onSearchChange ? (
            <div className="relative w-full lg:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={searchPlaceholder}
                value={searchValue}
                onChange={(e) => {
                  setPage(1);
                  onSearchChange(e.target.value);
                }}
                placeholder={searchPlaceholder}
                className="w-full min-h-[44px] sm:min-h-[40px] rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] pl-9 pr-3 text-[16px] sm:text-[14px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#155eef] focus:bg-white focus:outline-none focus:ring-3 focus:ring-[#155eef]/15"
              />
            </div>
          ) : null}
          {toolbarExtra ? (
            <div className="flex flex-wrap items-center gap-2 min-w-0">{toolbarExtra}</div>
          ) : null}
        </div>
      ) : null}

      {rows.length === 0 ? (
        <div className="p-2">{emptyState}</div>
      ) : (
        <>
          {/* Mobile Stacked Cards (<768px) */}
          <div className="divide-y divide-[#e2e8f0] md:hidden">
            {pageRows.map((row) => {
              const id = rowKey(row);
              const isNew = Boolean(newRowIds?.has(id));
              return (
                <div key={id} className={`p-4 ${isNew ? 'of-row-enter' : ''}`}>
                  {renderMobileCard ? renderMobileCard(row) : null}
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>=768px) */}
          <div className="hidden md:block max-h-[65dvh] overflow-y-auto overflow-x-auto">
            <table className="w-full border-collapse text-left text-[14px]">
              <thead className="sticky top-0 z-10 border-b border-[#e2e8f0] bg-[#f8fafc] text-[12px] font-semibold uppercase tracking-wider text-[#475569]">
                <tr>
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''}`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {pageRows.map((row) => {
                  const id = rowKey(row);
                  const isNew = Boolean(newRowIds?.has(id));
                  return (
                    <tr
                      key={id}
                      className={`hover:bg-[#f8fafc] transition-colors duration-[var(--of-dur-fast)] ${isNew ? 'of-row-enter' : ''}`}
                    >
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className={`px-4 py-3.5 align-middle ${col.align === 'right' ? 'text-right tabular-nums' : ''} ${col.className || ''}`}
                        >
                          {col.render(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {rows.length > pageSize ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 text-[13px] text-[#475569]">
              <span>
                Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, rows.length)} of{' '}
                {rows.length}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  Previous
                </Button>
                <span className="tabular-nums font-medium text-[#0f172a]">
                  {safePage} / {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
