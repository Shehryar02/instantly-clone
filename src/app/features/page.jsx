import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumbs from '@/components/Breadcrumbs';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Cold Email Automation Tool Features | OutreachFlow',
  description:
    "Explore OutreachFlow's cold email automation tool: threaded sequences, multi-inbox rotation, reply and bounce detection, and global suppression.",
  path: '/features',
  ogImage: '/features/opengraph-image',
  ogAlt: 'OutreachFlow — Cold email automation tool features',
});

const FEATURE_GROUPS = [
  {
    title: 'Automated email follow-ups & templates',
    href: '/features/email-follow-ups',
    linkLabel: 'Explore automated email follow-ups',
    image: '/images/screenshots/outreachflow-follow-up-sequence-builder.png',
    alt: 'OutreachFlow sequence builder showing multi-step follow-ups, template variables, spintax, and live rendered preview',
    summary:
      'Build multi-step sequences with configurable day or hour delays, fallback variables, nested spintax, and step variants. Every follow-up replies on the original thread from the same assigned sender mailbox.',
    bullets: [
      'Same-thread follow-ups with In-Reply-To, References, and Re: subjects',
      '{{variable|fallback}} personalization and {spin|tax} copy variation',
      'Live template rendering preview and [TEST] email sends before launch',
      'Pause, resume (preserving lead step progress), or permanently stop campaigns',
    ],
  },
  {
    title: 'Inbox rotation & sending limits',
    href: '/features/multiple-inboxes',
    linkLabel: 'Explore inbox rotation and limits',
    image: '/images/screenshots/outreachflow-inbox-rotation-limits.png',
    alt: 'OutreachFlow Sender Inboxes showing Gmail OAuth2 and SMTP/IMAP accounts with daily send-cap ramps and connection tests',
    summary:
      'Connect multiple SMTP/IMAP and Gmail OAuth2 mailboxes, encrypt credentials at rest with AES-256-GCM, and rotate outreach round-robin while enforcing strict daily and hourly caps.',
    bullets: [
      'Round-robin inbox assignment with sticky sender per enrolled lead',
      'Per-inbox daily caps, hourly caps, and optional gradual daily send-cap ramp',
      'Randomized min/max send delays and weekday windows in fixed or per-lead timezones',
      'Live SMTP/IMAP and Gmail OAuth connection testing without sending mail',
    ],
  },
  {
    title: 'Reply, out-of-office & bounce detection',
    href: '/features/reply-detection',
    linkLabel: 'Explore reply and bounce detection',
    image: '/images/screenshots/outreachflow-reply-suppression-list.png',
    alt: 'OutreachFlow Global Suppression List showing warm replies, hard bounces, unsubscribes, and manual entries',
    summary:
      'A standalone background worker polls connected inboxes via IMAP or the Gmail API to stop follow-ups on human replies, delay on out-of-office notices, and separate hard from soft bounces.',
    bullets: [
      'Stops follow-ups on human replies and optionally records warm leads in suppression',
      'Delays follow-ups on out-of-office replies without misclassifying them as positive replies',
      'Hard bounces stop and suppress; repeated soft bounces pause without suppressing',
      'Auto-pauses campaigns when bounce rate exceeds your configured threshold',
    ],
  },
  {
    title: 'Lead imports, deduplication & analytics',
    href: '/how-it-works',
    linkLabel: 'See how lead import and campaign setup work',
    image: '/images/screenshots/outreachflow-leads-import-deduplication.png',
    alt: 'OutreachFlow Leads view showing imported contacts, companies, lists, and verification status badges',
    summary:
      'Stage leads from CSV/Excel (.xlsx) uploads, bulk paste, or quick-add forms. OutreachFlow deduplicates addresses case-insensitively and previews who will be enrolled or skipped before launch.',
    bullets: [
      'CSV and Excel (.xlsx) import and export with custom fields for template variables',
      'Enrollment dry-run report naming unverified, suppressed, or already-active leads',
      'Campaign analytics by date range: sent, replied, reply rate, bounced, unsubscribed, OOO',
      'Per-step reply counts, per-inbox send totals, and durable PostgreSQL delivery journals',
    ],
  },
];

export default function FeaturesPage() {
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
                { name: 'Features', href: '/features' },
              ]}
            />
            <h1 className="of-h1">A cold email automation tool built for disciplined outreach</h1>
            <p className="of-body mt-6 max-w-3xl">
              OutreachFlow is a cold email automation tool focused on reliable execution: multi-step threaded sequences, SMTP/IMAP and Gmail OAuth2 inbox rotation, automatic reply and bounce polling, signed one-click unsubscribes, and PostgreSQL delivery journals. Every feature listed on this page is implemented directly in the application.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/login" className="of-btn-primary">
                Log in
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <Link href="/deliverability" className="of-btn-secondary">
                Deliverability &amp; compliance
              </Link>
            </div>
          </div>
        </section>

        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container space-y-20 lg:space-y-28">
            {FEATURE_GROUPS.map((group, idx) => {
              const reversed = idx % 2 === 1;
              return (
                <div
                  key={group.title}
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16"
                >
                  <div className={`lg:col-span-5 space-y-5 ${reversed ? 'lg:order-2' : ''}`}>
                    <h2 className="of-h2">{group.title}</h2>
                    <p className="of-body">{group.summary}</p>
                    <ul className="space-y-3 pt-1">
                      {group.bullets.map((bullet) => (
                        <li
                          key={bullet}
                          className="flex items-start gap-3 text-[15px] leading-6 text-[#334155]"
                        >
                          <Check
                            className="mt-1 h-4 w-4 shrink-0 text-[#155eef]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2">
                      <Link
                        href={group.href}
                        className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc]"
                      >
                        {group.linkLabel}
                        <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>

                  <div className={`lg:col-span-7 ${reversed ? 'lg:order-1' : ''}`}>
                    <div className="of-media-frame">
                      <Image
                        src={group.image}
                        alt={group.alt}
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 680px"
                        className="block h-auto w-full"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Honest scope callout */}
        <section className="of-section border-b border-[#e2e8f0] bg-white">
          <div className="of-container max-w-[920px] space-y-6">
            <h2 className="of-h2">What OutreachFlow intentionally leaves out</h2>
            <p className="of-body">
              To keep sender reputation and state tracking predictable, OutreachFlow does not include open-tracking pixels, click-tracking link redirects, peer-to-peer warmup networks, a unified inbox UI, or a built-in email verification service. Instead, it gives you gradual daily send-cap ramps, verification status filtering on imported leads, background reply/bounce polling, and strict global suppression.
            </p>
            <div className="flex flex-wrap gap-6 pt-2 text-[15px] font-semibold">
              <Link href="/deliverability" className="text-[#155eef] hover:text-[#1048bc]">
                Read deliverability architecture →
              </Link>
              <Link href="/guides" className="text-[#155eef] hover:text-[#1048bc]">
                Browse cold email guides →
              </Link>
            </div>
          </div>
        </section>

        <section className="bg-[#0b1220] py-20 text-white">
          <div className="of-container flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-xl space-y-3">
              <h2 className="of-h2 !text-white">Ready to open your workspace?</h2>
              <p className="text-[17px] leading-7 text-[#cbd5e1]">
                OutreachFlow is a private workspace. Log in with your administrator email and password.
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
