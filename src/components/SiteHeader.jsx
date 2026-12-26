'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/BrandMark';

const NAV_LINKS = [
  { href: '/features', label: 'Features' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/deliverability', label: 'Deliverability' },
  { href: '/guides', label: 'Guides' },
];

export default function SiteHeader({ elevateOnScroll = false }) {
  const pathname = usePathname() || '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButtonRef = useRef(null);
  const firstMobileLinkRef = useRef(null);

  useEffect(() => {
    if (!elevateOnScroll) return;
    const sync = () => {
      setScrolled(window.scrollY > 12);
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, [elevateOnScroll]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const frame = requestAnimationFrame(() => {
      firstMobileLinkRef.current?.focus();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      cancelAnimationFrame(frame);
    };
  }, [menuOpen]);

  const isLinkActive = (href) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header
      data-scrolled={elevateOnScroll ? (scrolled ? 'true' : 'false') : undefined}
      className={`sticky top-0 z-40 ${
        elevateOnScroll
          ? 'bg-white/75 backdrop-blur-md border-b border-[#e2e8f0]/70'
          : 'border-b border-[#e2e8f0] bg-white/90 backdrop-blur-md'
      }`}
    >
      {elevateOnScroll ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 border-b border-[#cbd5e1]/80 bg-white/92 shadow-[0_8px_28px_-12px_rgba(15,23,42,0.14)] transition-opacity duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
            scrolled || menuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : null}

      <div className="of-container relative z-10 flex h-16 items-center justify-between gap-4">
        <Link
          href="/"
          aria-label="OutreachFlow home"
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-[10px] px-1 focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
        >
          <BrandLogo height={28} priority />
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
          {NAV_LINKS.map((item) => {
            const active = isLinkActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-[40px] items-center rounded-[10px] px-3.5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2 ${
                  active
                    ? 'bg-[#eff4ff] font-semibold text-[#155eef]'
                    : 'text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5">
          <Link
            href="/login"
            className={`of-btn-primary !px-4 text-[14px] ${
              elevateOnScroll ? 'of-landing-cta-btn' : ''
            }`}
          >
            Log in
            <ArrowRight className="hidden sm:inline h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </Link>

          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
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
          className="relative z-10 md:hidden border-t border-[#e2e8f0] bg-white/95 backdrop-blur-md px-4 py-4 shadow-[0_16px_32px_-12px_rgba(15,23,42,0.16)]"
        >
          <nav aria-label="Mobile primary" className="flex flex-col gap-1">
            {NAV_LINKS.map((item, idx) => {
              const active = isLinkActive(item.href);
              return (
                <Link
                  key={item.href}
                  ref={idx === 0 ? firstMobileLinkRef : undefined}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={`flex min-h-[44px] items-center justify-between rounded-[10px] px-3.5 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2 ${
                    active
                      ? 'bg-[#eff4ff] font-semibold text-[#155eef]'
                      : 'text-[#0f172a] hover:bg-[#f8fafc]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active ? (
                    <span className="h-2 w-2 rounded-full bg-[#155eef]" aria-hidden="true" />
                  ) : null}
                </Link>
              );
            })}
            <div className="mt-3 pt-3 border-t border-[#e2e8f0]">
              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className="of-btn-primary w-full"
              >
                Log in
                <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
