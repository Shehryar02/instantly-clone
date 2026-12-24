'use client';

const TONES = {
  neutral: 'bg-[#f1f5f9] text-[#334155] border-[#e2e8f0]',
  blue: 'bg-[#eff4ff] text-[#155eef] border-[#c7d7fe]',
  green: 'bg-[#ecfdf5] text-[#047857] border-[#a7f3d0]',
  amber: 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]',
  rose: 'bg-[#fff1f2] text-[#be123c] border-[#fecdd3]',
};

export default function Badge({ tone = 'neutral', className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[12px] font-semibold leading-5 whitespace-nowrap ${TONES[tone] || TONES.neutral} ${className}`}
    >
      {children}
    </span>
  );
}
