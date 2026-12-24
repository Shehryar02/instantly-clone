import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumbs from '@/components/Breadcrumbs';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'How to Automate Cold Email Follow-ups | OutreachFlow',
  description:
    'Learn how to automate cold email follow-ups in four steps: connect mailboxes, import leads, write threaded sequences, and launch with safety caps.',
  path: '/how-it-works',
  ogImage: '/deliverability/opengraph-image',
  ogAlt: 'How to automate cold email follow-ups in OutreachFlow',
});

const STEPS = [
  {
    number: '01',
    title: 'Connect and test your sender mailboxes',
    link: { href: '/features/multiple-inboxes', label: 'Inbox rotation & limits' },
    image: '/images/screenshots/outreachflow-inbox-rotation-limits.png',
    alt: 'OutreachFlow Sender Inboxes view showing sample SMTP/IMAP and Gmail OAuth2 accounts with daily caps and connection tests',
    summary:
      'Add one or more SMTP/IMAP or Gmail OAuth2 mailboxes in the Inboxes tab. Run the connection test to verify authentication without sending any email, set daily and hourly caps, and enable a gradual daily send-cap ramp on newer domains.',
    details: [
      'Credentials are encrypted on write using AES-256-GCM',
      'Shared daily and hourly caps apply across all campaigns using that inbox',
      'Consecutive authentication errors auto-pause the affected inbox',
    ],
  },
  {
    number: '02',
    title: 'Import, deduplicate, and filter your leads',
    link: { href: '/deliverability', label: 'Deliverability & list hygiene' },
    image: '/images/screenshots/outreachflow-leads-import-deduplication.png',
    alt: 'OutreachFlow Leads view showing sample imported contacts, companies, lists, and verification status badges',
    summary:
      'Upload CSV or Excel (.xlsx) files, paste rows in bulk, or add individual contacts with custom fields. OutreachFlow collapses duplicate emails case-insensitively and lets you preview exactly which leads will be enrolled or skipped before launch.',
    details: [
      'Custom spreadsheet columns become template variables automatically',
      'Enrollment dry-run reports unverified, suppressed, or already-active leads',
      'Global suppression list blocks previously bounced, unsubscribed, or warm leads',
    ],
  },
  {
    number: '03',
    title: 'Write threaded sequences and preview before sending',
    link: { href: '/features/email-follow-ups', label: 'Automated email follow-ups' },
    image: '/images/screenshots/outreachflow-follow-up-sequence-builder.png',
    alt: 'OutreachFlow sequence builder showing Step 1, Step 2 threaded follow-up, template variables, and live rendered preview',
    summary:
      'Open the 4-step Campaign Wizard to draft Step 1 and timed follow-up steps. Use {{variable|fallback}} tags, {spin|tax} groups, and step variants, then check the rendered preview and send a live [TEST] email.',
    details: [
      'Follow-ups use In-Reply-To, References, and Re: <Step 1 Subject> from the same inbox',
      'Launch preflight flags any lead missing a required variable without a fallback',
      'Configure physical mailing address and signed one-click unsubscribe footer',
    ],
  },
  {
    number: '04',
    title: 'Launch and let the standalone worker run',
    link: { href: '/features/reply-detection', label: 'Reply & bounce detection' },
    image: '/images/screenshots/outreachflow-campaigns-dashboard.png',
    alt: 'OutreachFlow Campaigns dashboard showing sample running, scheduled, and paused campaigns with sent, replied, bounced, and unsubscribed counts',
    summary:
      'Start the campaign immediately or schedule a future start time. The standalone Node worker holds a PostgreSQL advisory lock, paces sends inside your weekday/timezone window, and polls inboxes for replies, out-of-office notices, and bounces.',
    details: [
      'Durable PostgreSQL delivery journals and stable Message-IDs prevent blind resends',
      'Human replies stop follow-ups automatically; OOO notices delay the next step',
      'Campaigns auto-pause if bounce rates exceed your configured threshold',
    ],
  },
];

export default function HowItWorksPage() {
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
                { name: 'How It Works', href: '/how-it-works' },
              ]}
            />
            <h1 className="of-h1">How to automate cold email follow-ups in four steps</h1>
            <p className="of-body mt-6 max-w-3xl">
              Understanding how to automate cold email follow-ups safely comes down to clean setup and predictable background execution. Here is the exact workflow inside OutreachFlow—from connecting mailboxes to letting the standalone PostgreSQL-backed worker run your sequences.
            </p>
          </div>
        </section>

        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container space-y-20 lg:space-y-28">
            {STEPS.map((step, idx) => {
              const reversed = idx % 2 === 1;
              return (
                <div
                  key={step.number}
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16"
                >
                  <div className={`lg:col-span-5 space-y-5 ${reversed ? 'lg:order-2' : ''}`}>
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#cbd5e1] bg-white font-mono text-[14px] font-semibold text-[#155eef]">
                      {step.number}
                    </span>
                    <h2 className="of-h2">{step.title}</h2>
                    <p className="of-body">{step.summary}</p>
                    <ul className="space-y-2.5 pt-1">
                      {step.details.map((d) => (
                        <li key={d} className="flex items-start gap-3 text-[15px] leading-6 text-[#334155]">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2">
                      <Link
                        href={step.link.href}
                        className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc]"
                      >
                        {step.link.label}
                        <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>

                  <div className={`lg:col-span-7 ${reversed ? 'lg:order-1' : ''}`}>
                    <div className="of-media-frame">
                      <Image
                        src={step.image}
                        alt={step.alt}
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

        <section className="of-section border-b border-[#e2e8f0] bg-white">
          <div className="of-container max-w-[920px] space-y-6">
            <h2 className="of-h2">Single-host architecture for predictable delivery</h2>
            <p className="of-body">
              In production, OutreachFlow runs as one Next.js web process alongside one standalone Node worker (`npm run worker`) connected to PostgreSQL. The worker does not depend on browser visits: it runs scheduler ticks every 60 seconds and polls connected inboxes every 120 seconds, never overlaps cycles, and drains in-flight work cleanly on shutdown.
            </p>
            <div className="flex flex-wrap gap-6 pt-2 text-[15px] font-semibold">
              <Link href="/features" className="text-[#155eef] hover:text-[#1048bc]">
                View all features →
              </Link>
              <Link href="/guides/follow-up-email-timing" className="text-[#155eef] hover:text-[#1048bc]">
                Read the follow-up timing guide →
              </Link>
            </div>
          </div>
        </section>

        <section className="bg-[#0b1220] py-20 text-white">
          <div className="of-container flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-xl space-y-3">
              <h2 className="of-h2 !text-white">Start configuring your first campaign</h2>
              <p className="text-[17px] leading-7 text-[#cbd5e1]">
                Log in with your OutreachFlow administrator credentials to connect an inbox and stage your leads.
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
