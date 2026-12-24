import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check, ShieldAlert } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumbs from '@/components/Breadcrumbs';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Cold Email Deliverability & Compliance | OutreachFlow',
  description:
    'Protect cold email deliverability with SPF, DKIM, and DMARC setup guidance, zero tracking pixels, RFC 8058 unsubscribes, and bounce auto-pause.',
  path: '/deliverability',
  ogImage: '/deliverability/opengraph-image',
  ogAlt: 'OutreachFlow cold email deliverability and compliance controls',
});

const USER_SETUP_ITEMS = [
  {
    record: 'SPF (TXT at @)',
    purpose: 'Lists which mail servers are authorized to send for your domain. Keep a single v=spf1 record and stay at or under 10 DNS lookups.',
    example: 'v=spf1 include:_spf.google.com ~all',
  },
  {
    record: 'DKIM (TXT or CNAME selector)',
    purpose: 'Cryptographically signs outgoing email headers (From, Subject, Message-ID, In-Reply-To) so receivers can verify messages were not altered in transit.',
    example: 'google._domainkey -> 2048-bit public key from your mail host',
  },
  {
    record: 'DMARC (TXT at _dmarc)',
    purpose: 'Tells receiving servers how to handle SPF/DKIM alignment failures and where to send aggregate reports. Start with p=none, then move to p=quarantine or p=reject.',
    example: 'v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com; adkim=r; aspf=r; pct=100',
  },
];

const APP_SAFEGUARDS = [
  {
    title: 'No open-tracking pixels or click-tracking redirects',
    detail:
      'OutreachFlow sends clean email without hidden tracking images or rewritten redirect links. You do not need to configure a custom tracking domain.',
  },
  {
    title: 'Signed one-click unsubscribe (RFC 8058)',
    detail:
      'Campaign emails support cryptographically signed List-Unsubscribe and List-Unsubscribe-Post headers (form-encoded POST one-click unsubscribe, plus a confirmation GET page) alongside an optional visible footer link and physical mailing address.',
  },
  {
    title: 'Global suppression enforced everywhere',
    detail:
      'Warm leads, hard bounces, unsubscribes, negative replies, and manual blocks are stored in one suppression table checked before lead enrollment, campaign sends, and [TEST] sends.',
  },
  {
    title: 'Daily/hourly caps, gradual ramps & bounce auto-pause',
    detail:
      'Per-inbox daily and hourly caps, optional gradual daily send-cap ramps, campaign bounce-threshold auto-pause (default 4%), and automatic inbox pause on consecutive auth errors limit reputation damage.',
  },
  {
    title: 'Header validation & durable delivery journals',
    detail:
      'OutreachFlow validates headers against CRLF control-character injection before any network call and records stable Message-IDs in PostgreSQL delivery journals so restarts do not blindly resend uncertain deliveries.',
  },
];

export default function DeliverabilityPage() {
  return (
    <div className="of-public-shell min-h-screen flex flex-col">
      <a href="#main-content" className="of-skip-link">
        Skip to main content
      </a>
      <SiteHeader />

      <main id="main-content" className="flex-1">
        <section className="border-b border-[#e2e8f0] bg-white py-16 lg:py-24">
          <div className="of-container max-w-[920px]">
            <Breadcrumbs
              items={[
                { name: 'Home', href: '/' },
                { name: 'Deliverability', href: '/deliverability' },
              ]}
            />
            <h1 className="of-h1">Cold email deliverability and compliance controls</h1>
            <p className="of-body mt-6 max-w-3xl">
              Good cold email deliverability depends on two layers working together: domain authentication that you configure at your DNS provider, and sending controls enforced by OutreachFlow on every message. This page explains clearly what you must set up yourself and what OutreachFlow enforces automatically.
            </p>
          </div>
        </section>

        {/* What the user must set up */}
        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container space-y-10">
            <div className="max-w-3xl space-y-4">
              <h2 className="of-h2">What you must set up before sending</h2>
              <p className="of-body">
                OutreachFlow connects to your mailboxes via SMTP/IMAP or Gmail OAuth2—it does not modify your DNS records. Before launching any campaign, use dedicated secondary sending domains (never your primary corporate domain) and publish all three authentication records below.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {USER_SETUP_ITEMS.map((item) => (
                <article key={item.record} className="of-card p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <h3 className="of-h3">{item.record}</h3>
                    <p className="of-small text-[#334155] leading-6">{item.purpose}</p>
                  </div>
                  <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3 font-mono text-[12px] text-[#0f172a] break-all">
                    {item.example}
                  </div>
                </article>
              ))}
            </div>

            <div className="of-card p-6 flex items-start gap-4">
              <ShieldAlert className="mt-1 h-5 w-5 shrink-0 text-[#b45309]" strokeWidth={1.75} aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="text-[17px] font-semibold text-[#0f172a]">
                  Verify your lead lists externally before import
                </h3>
                <p className="of-small text-[#334155] leading-6">
                  OutreachFlow does not include a built-in email verification service. Verify addresses with your preferred list-cleaning provider first, mark clean rows as <code className="font-mono text-[13px] text-[#0f172a]">Valid</code>, and filter campaign enrollments to valid contacts only.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* What OutreachFlow enforces */}
        <section className="of-section border-b border-[#e2e8f0] bg-white">
          <div className="of-container grid grid-cols-1 items-start gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-4">
                <h2 className="of-h2">What OutreachFlow enforces automatically</h2>
                <p className="of-body">
                  Every campaign and test send passes through the same sending policy, suppression checks, and durable delivery journal.
                </p>
              </div>
              <div className="overflow-hidden rounded-[12px] border border-[#e2e8f0]">
                <Image
                  src="/images/photos/workspace-desk.jpg"
                  alt="People working at laptops along a sunlit office table"
                  width={1400}
                  height={933}
                  sizes="(max-width: 1024px) 100vw, 480px"
                  className="block h-auto w-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-7">
              <ul className="divide-y divide-[#e2e8f0] border-t border-b border-[#e2e8f0]">
                {APP_SAFEGUARDS.map((item) => (
                  <li key={item.title} className="flex items-start gap-4 py-5">
                    <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#eff4ff] text-[#155eef]">
                      <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="space-y-1">
                      <h3 className="text-[17px] font-semibold leading-6 text-[#0f172a]">
                        {item.title}
                      </h3>
                      <p className="of-small text-[#334155] leading-6">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Related Guides */}
        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container space-y-8">
            <h2 className="of-h2">Deliverability guides</h2>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {[
                {
                  title: 'SPF, DKIM, and DMARC setup for cold email',
                  desc: 'Exact record formats, alignment rules, and rollout steps from p=none to enforcement.',
                  href: '/guides/spf-dkim-dmarc-setup',
                },
                {
                  title: 'Cold email bounce rate: thresholds and fixes',
                  desc: 'Hard vs. soft bounces, SMTP 550/450 codes, and keeping bounce rates under 2%.',
                  href: '/guides/cold-email-bounce-rate',
                },
                {
                  title: 'How to stop cold emails going to spam',
                  desc: 'A technical checklist covering authentication, daily limits, tracking pixels, and unsubscribes.',
                  href: '/guides/stop-landing-in-spam',
                },
              ].map((g) => (
                <Link
                  key={g.href}
                  href={g.href}
                  className="of-card p-6 flex flex-col justify-between gap-4 hover:border-[#94a3b8] transition-colors"
                >
                  <div className="space-y-2">
                    <div className="text-[12px] font-semibold uppercase tracking-wider text-[#155eef]">
                      Guide
                    </div>
                    <h3 className="of-h3">{g.title}</h3>
                    <p className="of-small text-[#334155] leading-6">{g.desc}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#155eef]">
                    Read guide
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#0b1220] py-20 text-white">
          <div className="of-container flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-xl space-y-3">
              <h2 className="of-h2 !text-white">Configure your sender inboxes</h2>
              <p className="text-[17px] leading-7 text-[#cbd5e1]">
                Log in to OutreachFlow to test mailbox connections, set daily caps, and manage global suppression.
              </p>
            </div>
            <Link href="/login" className="of-btn-on-navy shrink-0">
              Log in
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
