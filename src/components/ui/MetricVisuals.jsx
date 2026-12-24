'use client';

import { useEffect, useRef, useState } from 'react';

export function CountUp({ value }) {
  const target = Number(value || 0);
  const [display, setDisplay] = useState(target);
  const animatedOnce = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || animatedOnce.current || target === 0) {
      Promise.resolve().then(() => setDisplay(target));
      return;
    }

    animatedOnce.current = true;
    const duration = 360;
    const start = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target]);

  return <>{display}</>;
}

export function Sparkline({ points = [], color = '#155eef' }) {
  if (!points.length || points.every((p) => p === 0)) return null;
  const max = Math.max(...points, 1);
  const w = 72;
  const h = 22;
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const d = points
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
      <path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
