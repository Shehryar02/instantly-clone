'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export default function Tabs({ items, value, onChange, ariaLabel = 'Filter options', className = '' }) {
  const listRef = useRef(null);
  const btnRefs = useRef(new Map());
  const [indicator, setIndicator] = useState({ x: 0, y: 0, w: 0, h: 0, ready: false });

  const measure = () => {
    const list = listRef.current;
    const activeBtn = btnRefs.current.get(value);
    if (!list || !activeBtn) return;
    const listRect = list.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    setIndicator({
      x: Math.round(btnRect.left - listRect.left),
      y: Math.round(btnRect.top - listRect.top),
      w: Math.round(btnRect.width),
      h: Math.round(btnRect.height),
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, items.length]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex max-w-full flex-wrap items-center gap-1 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] p-1 ${className}`}
    >
      {indicator.ready && indicator.w > 0 && indicator.h > 0 ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-[6px] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] transition-transform duration-[var(--of-dur-fast)] ease-[var(--of-ease-out)]"
          style={{
            width: `${indicator.w}px`,
            height: `${indicator.h}px`,
            transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
          }}
        />
      ) : null}
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              if (el) btnRefs.current.set(item.value, el);
              else btnRefs.current.delete(item.value);
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(item.value)}
            className={`relative z-10 min-h-[34px] rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-[var(--of-dur-fast)] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#155eef] ${
              selected ? 'text-[#0f172a] font-semibold' : 'text-[#475569] hover:text-[#0f172a]'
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
