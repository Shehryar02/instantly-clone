'use client';

export default function Tabs({ items, value, onChange, ariaLabel = 'Filter options', className = '' }) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex max-w-full flex-wrap items-center gap-1 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] p-1 ${className}`}
    >
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(item.value)}
            className={`min-h-[34px] rounded-[6px] px-3 text-[13px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#155eef] ${
              selected
                ? 'bg-white text-[#0f172a] font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-[#475569] hover:text-[#0f172a]'
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined ? (
              <span className="ml-1.5 text-[12px] tabular-nums text-[#64748b]">{item.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
