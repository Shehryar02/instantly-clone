'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/BrandMark';

const NAV_LINKS = [
  { href: '/features', label: 'Features' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/deliverability', label: 'Deliverability' },
  { href: '/guides', label: 'Guides' },
];

export default function SiteHeader({ elevateOnScroll = false }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!elevateOnScroll) return;
    const sync = () => {
      setScrolled(window.scrollY > 12);
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, [elevateOnScroll]);

  return (
    <header
      data-scrolled={elevateOnScroll ? (scrolled ? 'true' : 'false') : undefined}
      className={`sticky top-0 z-40 ${
        elevateOnScroll ? 'bg-white/0' : 'border-b border-[#e2e8f0] bg-white'
      }`}
    >
      {elevateOnScroll ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 border-b border-[#e2e8f0] bg-white shadow-[0_6px_24px_-8px_rgba(15,23,42,0.12)] transition-opacity duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
            scrolled || menuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : null}

      <div className="of-container relative z-10 flex h-[72px] items-center justify-between gap-6">
        <Link
          href="/"
          aria-label="OutreachFlow home"
          className="inline-flex shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
        >
          <BrandLogo height={32} priority />
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-8">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-[15px] font-medium text-[#334155] hover:text-[#0f172a] transition-colors rounded-md py-1 focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className={`of-btn-primary !min-h-[40px] !px-4 text-[14px] ${
              elevateOnScroll ? 'of-landing-cta-btn' : ''
            }`}
          >
            Log in
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
          >
            {menuOpen ? (
              <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div
          id="mobile-nav-drawer"
          className="relative z-10 md:hidden border-t border-[#e2e8f0] bg-white px-4 py-4"
        >
          <nav aria-label="Mobile primary" className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-[16px] font-medium text-[#0f172a] hover:bg-[#f8fafc]"
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-3 pt-3 border-t border-[#e2e8f0]">
              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className="of-btn-primary w-full"
              >
                Log in
              </Link>
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
