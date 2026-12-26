import Link from 'next/link';

function FooterBrandMark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width="28"
        height="24"
        viewBox="0 0 36 30"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M1 12.2L15.5 7.5L10.4 27L6.8 16.4L1 12.2Z" fill="#2563EB" />
        <path d="M9.5 7.2L24.5 3.2L16.8 27.6L14.4 13.8L9.5 7.2Z" fill="#3B82F6" />
        <path d="M19.5 3.6L34.5 1L23.2 28.4L22.5 10.6L19.5 3.6Z" fill="#38BDF8" />
      </svg>
      <span className="font-[family-name:var(--font-heading)] text-[19px] font-bold tracking-[-0.025em] text-white">
        Outreach<span className="text-[#38bdf8]">Flow</span>
      </span>
    </span>
  );
}

const FOOTER_LINK_CLASS =
  'inline-flex min-h-[34px] items-center rounded-md text-[14px] text-[#cbd5e1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#93c5fd] focus-visible:outline-offset-2';

export default function SiteFooter() {
  return (
    <footer className="relative border-t border-white/10 bg-[#070d19] text-[#cbd5e1]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#3b82f6]/45 to-transparent"
      />

      <div className="of-container py-16 lg:py-20">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12 lg:gap-8">
          {/* Brand column */}
          <div className="md:col-span-4 space-y-4">
            <Link
              href="/"
              aria-label="OutreachFlow home"
              className="inline-flex min-h-[44px] items-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-[#93c5fd] focus-visible:outline-offset-2"
            >
              <FooterBrandMark />
            </Link>
            <p className="max-w-xs text-[14px] leading-6 text-[#94a3b8]">
              Cold email outreach software for multi-step follow-ups, SMTP/IMAP and Gmail OAuth rotation, and global suppression backed by PostgreSQL.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[12px] font-medium text-[#cbd5e1]">
              <span className="h-2 w-2 rounded-full bg-[#34d399]" aria-hidden="true" />
              No open tracking pixels · No click redirects
            </div>
          </div>

          {/* Product */}
          <div className="md:col-span-3 lg:col-span-2 space-y-3">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white">
              Product
            </div>
            <ul className="space-y-1.5">
              <li>
                <Link href="/features" className={FOOTER_LINK_CLASS}>
                  All features
                </Link>
              </li>
              <li>
                <Link href="/features/email-follow-ups" className={FOOTER_LINK_CLASS}>
                  Automated follow-ups
                </Link>
              </li>
              <li>
                <Link href="/features/multiple-inboxes" className={FOOTER_LINK_CLASS}>
                  Inbox rotation &amp; limits
                </Link>
              </li>
              <li>
                <Link href="/features/reply-detection" className={FOOTER_LINK_CLASS}>
                  Reply &amp; bounce detection
                </Link>
              </li>
              <li>
                <Link href="/how-it-works" className={FOOTER_LINK_CLASS}>
                  How it works
                </Link>
              </li>
            </ul>
          </div>

          {/* Resources */}
          <div className="md:col-span-3 lg:col-span-2 space-y-3">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white">
              Resources
            </div>
            <ul className="space-y-1.5">
              <li>
                <Link href="/guides" className={FOOTER_LINK_CLASS}>
                  All guides
                </Link>
              </li>
              <li>
                <Link href="/guides/follow-up-email-timing" className={FOOTER_LINK_CLASS}>
                  Follow-up timing
                </Link>
              </li>
              <li>
                <Link href="/guides/follow-up-sequence-structure" className={FOOTER_LINK_CLASS}>
                  Sequence structure
                </Link>
              </li>
              <li>
                <Link href="/guides/spf-dkim-dmarc-setup" className={FOOTER_LINK_CLASS}>
                  SPF, DKIM &amp; DMARC
                </Link>
              </li>
              <li>
                <Link href="/guides/cold-email-bounce-rate" className={FOOTER_LINK_CLASS}>
                  Bounce rate guide
                </Link>
              </li>
              <li>
                <Link href="/guides/stop-landing-in-spam" className={FOOTER_LINK_CLASS}>
                  Stop landing in spam
                </Link>
              </li>
            </ul>
          </div>

          {/* Company */}
          <div className="md:col-span-2 lg:col-span-2 space-y-3">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white">
              Company
            </div>
            <ul className="space-y-1.5">
              <li>
                <Link href="/#preview" className={FOOTER_LINK_CLASS}>
                  Interactive demo
                </Link>
              </li>
              <li>
                <Link href="/#faq" className={FOOTER_LINK_CLASS}>
                  FAQ
                </Link>
              </li>
              <li>
                <Link
                  href="/login"
                  className="inline-flex min-h-[34px] items-center rounded-md text-[14px] font-semibold text-[#93c5fd] hover:text-white focus-visible:outline-2 focus-visible:outline-[#93c5fd] focus-visible:outline-offset-2"
                >
                  Workspace log in
                </Link>
              </li>
            </ul>
            <p className="pt-1 text-[13px] leading-5 text-[#94a3b8]">
              Private workspace. Accounts are provisioned by an administrator.
            </p>
          </div>

          {/* Legal */}
          <div className="md:col-span-12 lg:col-span-2 space-y-3">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white">
              Legal
            </div>
            <ul className="space-y-1.5">
              <li>
                <Link href="/deliverability" className={FOOTER_LINK_CLASS}>
                  Deliverability &amp; compliance
                </Link>
              </li>
            </ul>
            <ul className="space-y-1.5 pt-1 text-[13px] leading-5 text-[#94a3b8]">
              <li>RFC 8058 one-click unsubscribe</li>
              <li>Physical address footer required</li>
              <li>Global suppression enforced</li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-white/10 pt-8 text-[13px] text-[#94a3b8] sm:flex-row sm:items-center sm:justify-between">
          <p>OutreachFlow · Self-hosted cold email outreach and follow-up engine.</p>
          <p>Direct SMTP/IMAP &amp; Gmail OAuth sending · PostgreSQL delivery journals.</p>
        </div>
      </div>
    </footer>
  );
}
