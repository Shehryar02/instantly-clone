import Link from 'next/link';
import { BrandLogo } from '@/components/BrandMark';

export default function SiteFooter() {
  return (
    <footer className="border-t border-[#e2e8f0] bg-white">
      <div className="of-container py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-4 space-y-4">
            <Link
              href="/"
              aria-label="OutreachFlow home"
              className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
            >
              <BrandLogo height={30} />
            </Link>
            <p className="of-small max-w-sm">
              Cold email outreach software for multi-step follow-ups, SMTP/IMAP and Gmail OAuth rotation, and global suppression backed by PostgreSQL.
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <div className="text-[13px] font-semibold uppercase tracking-wider text-[#0f172a]">
              Product
            </div>
            <ul className="space-y-2.5 text-[14px] text-[#334155]">
              <li>
                <Link href="/features" className="hover:text-[#0f172a]">
                  All features
                </Link>
              </li>
              <li>
                <Link href="/features/email-follow-ups" className="hover:text-[#0f172a]">
                  Automated email follow-ups
                </Link>
              </li>
              <li>
                <Link href="/features/multiple-inboxes" className="hover:text-[#0f172a]">
                  Inbox rotation &amp; limits
                </Link>
              </li>
              <li>
                <Link href="/features/reply-detection" className="hover:text-[#0f172a]">
                  Reply &amp; bounce detection
                </Link>
              </li>
              <li>
                <Link href="/how-it-works" className="hover:text-[#0f172a]">
                  How it works
                </Link>
              </li>
              <li>
                <Link href="/deliverability" className="hover:text-[#0f172a]">
                  Deliverability &amp; compliance
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <div className="text-[13px] font-semibold uppercase tracking-wider text-[#0f172a]">
              Guides
            </div>
            <ul className="space-y-2.5 text-[14px] text-[#334155]">
              <li>
                <Link href="/guides" className="hover:text-[#0f172a]">
                  All cold email guides
                </Link>
              </li>
              <li>
                <Link href="/guides/follow-up-email-timing" className="hover:text-[#0f172a]">
                  Follow-up email timing
                </Link>
              </li>
              <li>
                <Link href="/guides/follow-up-sequence-structure" className="hover:text-[#0f172a]">
                  Follow-up sequence structure
                </Link>
              </li>
              <li>
                <Link href="/guides/spf-dkim-dmarc-setup" className="hover:text-[#0f172a]">
                  SPF, DKIM &amp; DMARC setup
                </Link>
              </li>
              <li>
                <Link href="/guides/cold-email-bounce-rate" className="hover:text-[#0f172a]">
                  Cold email bounce rate
                </Link>
              </li>
              <li>
                <Link href="/guides/stop-landing-in-spam" className="hover:text-[#0f172a]">
                  Stop landing in spam
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-2 space-y-3">
            <div className="text-[13px] font-semibold uppercase tracking-wider text-[#0f172a]">
              Workspace
            </div>
            <ul className="space-y-2.5 text-[14px] text-[#334155]">
              <li>
                <Link href="/login" className="font-semibold text-[#155eef] hover:text-[#1048bc]">
                  Log in
                </Link>
              </li>
            </ul>
            <p className="of-small pt-1">
              Private access only. Accounts are provisioned by an administrator.
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-[#e2e8f0] pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="of-small">OutreachFlow</p>
          <p className="of-small">No open tracking pixels. No click redirects.</p>
        </div>
      </div>
    </footer>
  );
}
