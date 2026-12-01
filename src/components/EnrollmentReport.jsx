'use client';

import { formatEnrollmentResult } from '@/lib/campaigns/enrollment-summary';

export default function EnrollmentReport({ result, title = 'Who will be emailed' }) {
  if (!result) return null;
  const { added, total, reasons, names } = formatEnrollmentResult(result);
  return (
    <div className="rounded-lg border border-[#eaecf0] bg-white p-3 text-xs space-y-1.5">
      <div className="font-medium text-[#182230]">{title}</div>
      <p className="text-[#475467]">{added} will be enrolled. {total} skipped{reasons.length ? `: ${reasons.join(', ')}` : '.'}</p>
      {names.length > 0 && (
        <ul className="text-[#667085] space-y-0.5">
          {names.map((name) => <li key={name}>{name}</li>)}
        </ul>
      )}
      {total > names.length && <p className="text-[#98a2b3]">Showing the first {names.length} skipped leads.</p>}
    </div>
  );
}
