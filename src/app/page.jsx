import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import LandingProductPreview from '@/components/LandingProductPreview';
import LandingHowItWorks from '@/components/LandingHowItWorks';
import LandingMotionScope from '@/components/LandingMotionScope';
import {
  buildPageMetadata,
  organizationSchema,
  softwareApplicationSchema,
  websiteSchema,
} from '@/lib/seo';
import { SITE_DESCRIPTION, SITE_TITLE } from '@/lib/site';

export const metadata = buildPageMetadata({
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  path: '/',
  ogImage: '/opengraph-image',
  ogAlt: 'OutreachFlow — Cold email outreach software and automated follow-ups',
});

const TIMELINE_STEPS = [
  {
    number: '01',
    title: 'Connect mailbox',
    description:
      'Add SMTP/IMAP or Gmail OAuth2 sender accounts, test credentials without sending mail, and set daily and hourly caps.',
  },
  {
    number: '02',
    title: 'Import leads',
    description:
      'Upload CSV or Excel files, paste contacts in bulk, or add leads by hand. Deduplicate addresses and filter by list or status.',
  },
  {
    number: '03',
    title: 'Write sequence',
    description:
      'Draft initial emails and follow-ups with fallback variables, spintax, and variants. Preview rendered messages and run a test send.',
  },
  {
    number: '04',
    title: 'Launch',
    description:
      'Start immediately or pick a scheduled time. The background worker sends within your window and stops follow-ups on replies or bounces.',
  },
];

const DELIVERABILITY_CHECKLIST = [
  {
    title: 'No open or click tracking',
    detail: 'OutreachFlow never adds tracking pixels or rewrites your links through redirect domains.',
  },
  {
    title: 'One-click unsubscribe (RFC 8058)',
    detail: 'Sends List-Unsubscribe and List-Unsubscribe-Post headers with an HMAC-signed HTTPS URL to a public POST endpoint, plus a visible footer link and physical address (configure DKIM at your mail provider for header signing).',
  },
  {
    title: 'Global suppression enforced everywhere',
    detail: 'Warm leads, hard bounces, unsubscribes, negative replies, and manual blocks are skipped before enrollment and sending.',
  },
  {
    title: 'Automatic safety pauses',
    detail: 'Campaigns pause when bounce rates cross your threshold, and inboxes pause after consecutive authentication errors.',
  },
  {
    title: 'Durable PostgreSQL delivery journals',
    detail: 'Stable Message-IDs and an advisory-locked standalone worker prevent blind resends after process restarts.',
  },
  {
    title: 'DNS authentication on your sending domain',
    detail: 'Configure SPF, DKIM, and DMARC at your DNS provider before launching campaigns from dedicated sending domains.',
  },
];

const FAQ_ITEMS = [
  {
    question: 'Does OutreachFlow track email opens or link clicks?',
    answer:
      'No. Open tracking pixels and click-tracking redirects are intentionally omitted. OutreachFlow reports real outcomes: sends, replies, out-of-office responses, bounces, and unsubscribes.',
  },
  {
    question: 'Which email providers can I connect?',
    answer:
      'You can connect standard SMTP/IMAP mailboxes and Gmail accounts via OAuth2. Credentials can be tested without sending an email and are encrypted at rest with AES-256-GCM.',
  },
  {
    question: 'What happens when a prospect replies or is out of office?',
    answer:
      'The background worker polls connected inboxes and classifies incoming messages. Human replies stop remaining follow-ups (when stop-on-reply is enabled) and record the lead. Out-of-office notices delay the next step instead of counting as a positive reply.',
  },
  {
    question: 'How are bounces and unsubscribes handled?',
    answer:
      'Hard bounces stop the sequence and add the address to the global suppression list. Repeated soft bounces pause the lead without suppressing it. Signed one-click unsubscribes immediately suppress the recipient across all campaigns.',
  },
  {
    question: 'Does OutreachFlow include a warmup network, unified inbox, or email verification?',
    answer:
      'No. OutreachFlow does not run a peer-to-peer warmup network, a unified inbox view, or a built-in email verification service. It includes a per-inbox gradual daily send-cap ramp, background reply and bounce polling, and filtering on verification statuses you import.',
  },
  {
    question: 'How do I get an account?',
    answer:
      'OutreachFlow is a private workspace with no public signup. Existing workspace administrators can sign in using the Log in button with their configured email and password.',
  },
];

export default function LandingPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
    ],
  };

  return (
    <div className="of-public-shell min-h-screen flex flex-col">
      <a href="#main-content" className="of-skip-link">
        Skip to main content
      </a>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <SiteHeader elevateOnScroll />

      <main id="main-content" className="flex-1">
        {/* 1. Hero — Two Columns, CSS-only entrance (<1s, zero LCP delay) */}
        <section className="relative overflow-hidden border-b border-[#e2e8f0] bg-white py-16 lg:py-24">
          {/* One subtle moving tonal background that never reduces text contrast */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div
              className="of-landing-ambient-a absolute -top-28 right-[-6%] h-[420px] w-[420px] rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(21, 94, 239, 0.08) 0%, rgba(21, 94, 239, 0) 70%)',
              }}
            />
          </div>

          <div className="of-container relative z-10 grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5 space-y-6">
              <h1 className="of-h1 of-landing-hero-h1">
                Cold email outreach software with follow-ups that stop on reply.
              </h1>

              <p className="of-body of-landing-hero-copy max-w-lg">
                OutreachFlow is cold email outreach software for SMTP/IMAP and Gmail OAuth mailboxes. Thread follow-ups automatically, stop on replies and bounces, and skip tracking pixels.
              </p>

              <div className="of-landing-hero-actions flex flex-wrap items-center gap-3 pt-2">
                <Link href="/login" className="of-btn-primary of-landing-cta-btn">
                  Log in
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </Link>
                <a href="#how-it-works" className="of-btn-secondary of-landing-cta-btn">
                  See how it works
                </a>
              </div>
            </div>

            <div className="lg:col-span-7 of-landing-hero-media">
              <div className="relative pt-6 sm:pt-10 pl-0 sm:pl-10">
                <div className="hidden sm:block absolute top-0 left-0 w-[68%] h-[74%] overflow-hidden rounded-[12px] border border-[#e2e8f0]">
                  <Image
                    src="/images/photos/workspace-team.jpg"
                    alt="Colleagues reviewing work on laptops around a bright office table"
                    fill
                    sizes="(max-width: 1024px) 60vw, 480px"
                    className="object-cover object-center"
                    priority
                  />
                </div>

                <div className="relative z-10 of-media-frame">
                  <Image
                    src="/images/screenshots/outreachflow-campaigns-dashboard.png"
                    alt="OutreachFlow Campaigns dashboard showing sample cold email campaigns, statuses, sent counts, replies, bounces, and unsubscribes"
                    width={1200}
                    height={740}
                    sizes="(max-width: 1024px) 100vw, 680px"
                    priority
                    className="block h-auto w-full"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Below-the-fold sections with scoped GSAP ScrollTrigger */}
        <LandingMotionScope>
          {/* 2. Interactive Product Preview — Looping Story (Demo) */}
          <section id="preview" className="of-section scroll-mt-20 border-b border-[#e2e8f0] bg-[#f8fafc]">
            <div className="of-container space-y-10">
              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="max-w-2xl space-y-3">
                  <h2 className="of-h2">Follow-ups that stay in one thread and stop on reply</h2>
                  <p className="of-body">
                    Watch how OutreachFlow sends Step 1, waits through your sending window, threads a follow-up, detects a human reply, and marks the lead warm automatically.
                  </p>
                </div>
                <p className="of-small">Interactive demo · Sample data</p>
              </div>

              <LandingProductPreview />
            </div>
          </section>

          {/* 3. Feature Cards — Bento Showcase (Reveal Once Only) */}
          <section id="features" className="of-section scroll-mt-20 border-b border-[#e2e8f0] bg-white">
            <div className="of-container space-y-24 lg:space-y-28">
              <div className="space-y-10">
                <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                  <div className="max-w-2xl space-y-3">
                    <h2 className="of-h2">Inside the OutreachFlow workspace</h2>
                    <p className="of-body">
                      Every view is built around real sending state—campaigns, threaded steps, mailbox limits, and global suppression.
                    </p>
                  </div>
                  <p className="of-small">Illustrative UI with sample data</p>
                </div>

                <div
                  data-reveal-group="feature-cards"
                  className="grid grid-cols-1 gap-5 lg:grid-cols-12"
                >
                  {/* Large primary feature card */}
                  <Link
                    href="/features"
                    data-reveal-card
                    className="of-landing-feature-card group lg:col-span-7 lg:row-span-2 flex flex-col justify-between overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white p-6 sm:p-7 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="space-y-2 max-w-lg">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="of-h3">Campaign overview &amp; real outcomes</h3>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <p className="of-small text-[#334155] leading-6">
                        Track running, scheduled, and paused sequences with real counts for sends, replies, bounces, and unsubscribes—never vanity open rates.
                      </p>
                    </div>
                    <div className="mt-6 overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc]">
                      <Image
                        src="/images/screenshots/outreachflow-campaigns-dashboard.png"
                        alt="Cropped view of the OutreachFlow Campaigns dashboard with sample sent, reply, bounce, and unsubscribe counts"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 680px"
                        className="block h-[260px] sm:h-[360px] w-full object-cover object-left-top"
                      />
                    </div>
                  </Link>

                  {/* Smaller right card 1 */}
                  <Link
                    href="/features/email-follow-ups"
                    data-reveal-card
                    className="of-landing-feature-card group lg:col-span-5 flex flex-col justify-between overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="of-h3">Same-thread follow-ups</h3>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <p className="of-small text-[#334155]">
                        Fallback variables, spintax, and live rendered preview beside the editor.
                      </p>
                    </div>
                    <div className="mt-4 overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc]">
                      <Image
                        src="/images/screenshots/outreachflow-follow-up-sequence-builder.png"
                        alt="Cropped view of the OutreachFlow sequence builder with template variables and rendered preview"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 480px"
                        className="block h-[156px] w-full object-cover object-top"
                      />
                    </div>
                  </Link>

                  {/* Smaller right card 2 */}
                  <Link
                    href="/features/multiple-inboxes"
                    data-reveal-card
                    className="of-landing-feature-card group lg:col-span-5 flex flex-col justify-between overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="of-h3">Mailbox rotation &amp; caps</h3>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <p className="of-small text-[#334155]">
                        SMTP/IMAP and Gmail OAuth2 limits with gradual daily send-cap ramps.
                      </p>
                    </div>
                    <div className="mt-4 overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc]">
                      <Image
                        src="/images/screenshots/outreachflow-inbox-rotation-limits.png"
                        alt="Cropped view of OutreachFlow Sender Inboxes showing daily cap progress bars and connection tests"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 480px"
                        className="block h-[156px] w-full object-cover object-top"
                      />
                    </div>
                  </Link>

                  {/* Bottom card 1 */}
                  <Link
                    href="/features/reply-detection"
                    data-reveal-card
                    className="of-landing-feature-card group lg:col-span-6 flex flex-col justify-between overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="of-h3">Reply, bounce &amp; global suppression</h3>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <p className="of-small text-[#334155]">
                        Background polling stops follow-ups on human replies and suppresses hard bounces and unsubscribes globally.
                      </p>
                    </div>
                    <div className="mt-4 overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc]">
                      <Image
                        src="/images/screenshots/outreachflow-reply-suppression-list.png"
                        alt="Cropped view of OutreachFlow Global Suppression List with warm lead, hard bounce, and unsubscribe badges"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 580px"
                        className="block h-[180px] w-full object-cover object-top"
                      />
                    </div>
                  </Link>

                  {/* Bottom card 2 */}
                  <Link
                    href="/how-it-works"
                    data-reveal-card
                    className="of-landing-feature-card group lg:col-span-6 flex flex-col justify-between overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="of-h3">Lead imports &amp; deduplication</h3>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <p className="of-small text-[#334155]">
                        Map CSV or Excel columns, filter by verification status, and preview skipped rows before enrolling.
                      </p>
                    </div>
                    <div className="mt-4 overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc]">
                      <Image
                        src="/images/screenshots/outreachflow-leads-import-deduplication.png"
                        alt="Cropped view of OutreachFlow Leads view showing imported contacts, companies, lists, and verification badges"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 580px"
                        className="block h-[180px] w-full object-cover object-top"
                      />
                    </div>
                  </Link>
                </div>
              </div>

              {/* Alternating Feature Deep-Dives */}
              <div className="space-y-24 lg:space-y-32 border-t border-[#e2e8f0] pt-20 lg:pt-24">
                {/* Feature 1: Multi-step sequences */}
                <div
                  data-reveal-item
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16"
                >
                  <div className="lg:col-span-5 space-y-5">
                    <h2 className="of-h2">Multi-step sequences that stay in one thread</h2>
                    <p className="of-body">
                      Write follow-ups with minimum and maximum day or hour delays. Each step sends from the same assigned mailbox using proper reply headers so prospects see one conversation.
                    </p>
                    <ul className="space-y-3 pt-2">
                      {[
                        'Fallback variables ({{first_name|there}}) and nested {spin|tax} groups',
                        'Message variants per step with live preview before launch',
                        'In-Reply-To, References, and Re: subjects on every follow-up',
                        'Send a live [TEST] email before starting a campaign',
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-3 text-[15px] leading-6 text-[#334155]">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2">
                      <Link
                        href="/features/email-follow-ups"
                        className="inline-flex items-center gap-1.5 rounded-md text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
                      >
                        Explore automated email follow-ups
                        <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                  <div className="lg:col-span-7">
                    <div className="of-media-frame">
                      <Image
                        src="/images/screenshots/outreachflow-follow-up-sequence-builder.png"
                        alt="OutreachFlow sequence builder showing Step 1 and threaded Step 2 follow-up with template variables and rendered sample preview"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 680px"
                        className="block h-auto w-full"
                      />
                    </div>
                  </div>
                </div>

                {/* Feature 2: Reply and bounce handling */}
                <div
                  data-reveal-item
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16"
                >
                  <div className="order-2 lg:order-1 lg:col-span-7">
                    <div className="of-media-frame">
                      <Image
                        src="/images/screenshots/outreachflow-reply-suppression-list.png"
                        alt="OutreachFlow global suppression list showing sample warm replies, hard bounces, unsubscribes, and manual blocks"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 680px"
                        className="block h-auto w-full"
                      />
                    </div>
                  </div>
                  <div className="order-1 lg:order-2 lg:col-span-5 space-y-5">
                    <h2 className="of-h2">Automatic reply, out-of-office, and bounce handling</h2>
                    <p className="of-body">
                      The standalone worker polls your connected inboxes via IMAP or the Gmail API so follow-ups never land after a prospect has already answered.
                    </p>
                    <ul className="space-y-3 pt-2">
                      {[
                        'Stops remaining steps on human replies and logs warm leads',
                        'Delays follow-ups on out-of-office replies instead of stopping',
                        'Separates hard bounces (suppressed) from soft bounces (paused after repeats)',
                        'Auto-pauses a campaign if bounce rates cross your configured limit',
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-3 text-[15px] leading-6 text-[#334155]">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2">
                      <Link
                        href="/features/reply-detection"
                        className="inline-flex items-center gap-1.5 rounded-md text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
                      >
                        See how reply and bounce detection works
                        <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </div>

                {/* Feature 3: Multiple mailboxes with limits */}
                <div
                  data-reveal-item
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16"
                >
                  <div className="lg:col-span-5 space-y-5">
                    <h2 className="of-h2">Multiple mailboxes with strict sending limits</h2>
                    <p className="of-body">
                      Rotate outreach across SMTP/IMAP and Gmail OAuth2 accounts while pacing every send to match real business hours and mailbox caps.
                    </p>
                    <ul className="space-y-3 pt-2">
                      {[
                        'Round-robin inbox rotation with per-inbox daily and hourly caps',
                        'Optional gradual daily send-cap ramp for newer mailboxes',
                        'Randomized delays and fixed or per-lead timezone windows',
                        'Test mailbox connectivity without sending; credentials encrypted with AES-256-GCM',
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-3 text-[15px] leading-6 text-[#334155]">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2">
                      <Link
                        href="/features/multiple-inboxes"
                        className="inline-flex items-center gap-1.5 rounded-md text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
                      >
                        Learn about inbox rotation and limits
                        <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                  <div className="lg:col-span-7">
                    <div className="of-media-frame">
                      <Image
                        src="/images/screenshots/outreachflow-inbox-rotation-limits.png"
                        alt="OutreachFlow Sender Inboxes view showing sample Gmail OAuth2 and SMTP/IMAP mailboxes with daily cap ramps and connection test buttons"
                        width={1200}
                        height={740}
                        sizes="(max-width: 1024px) 100vw, 680px"
                        className="block h-auto w-full"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. How It Works — Scroll-Drawn Timeline */}
          <section id="how-it-works" className="of-section scroll-mt-20 border-b border-[#e2e8f0] bg-[#f8fafc]">
            <div className="of-container space-y-12">
              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="max-w-2xl space-y-4">
                  <h2 className="of-h2">How OutreachFlow runs a campaign</h2>
                  <p className="of-body">
                    Four steps from connecting a sender mailbox to running paced follow-ups in the background.
                  </p>
                </div>
                <Link
                  href="/how-it-works"
                  className="inline-flex items-center gap-1.5 rounded-md text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
                >
                  Read the full workflow
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </div>

              <LandingHowItWorks steps={TIMELINE_STEPS} />
            </div>
          </section>

          {/* 5. Deliverability & Compliance — Photograph Beside Checklist */}
          <section id="deliverability" className="of-section scroll-mt-20 border-b border-[#e2e8f0] bg-white">
            <div
              data-reveal-item
              className="of-container grid grid-cols-1 items-start gap-12 lg:grid-cols-12 lg:gap-16"
            >
              <div className="lg:col-span-5 space-y-6">
                <div className="space-y-4">
                  <h2 className="of-h2">Built for deliverability and compliance</h2>
                  <p className="of-body">
                    Direct sending without tracking pixels, backed by signed one-click unsubscribes, global suppression, and automatic pauses.
                  </p>
                  <div>
                    <Link
                      href="/deliverability"
                      className="inline-flex items-center gap-1.5 rounded-md text-[15px] font-semibold text-[#155eef] hover:text-[#1048bc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
                    >
                      Review deliverability &amp; DNS setup
                      <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                  </div>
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
                  {DELIVERABILITY_CHECKLIST.map((item) => (
                    <li key={item.title} className="flex items-start gap-4 py-5">
                      <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#eff4ff] text-[#155eef]">
                        <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <div className="space-y-1">
                        <h3 className="text-[17px] font-semibold leading-6 text-[#0f172a]">
                          {item.title}
                        </h3>
                        <p className="of-small text-[#334155]">{item.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* 6. FAQ Accordion */}
          <section id="faq" className="of-section scroll-mt-20 bg-[#f8fafc]">
            <div data-reveal-item className="of-container max-w-[840px] space-y-10">
              <div className="space-y-3">
                <h2 className="of-h2">Frequently asked questions</h2>
                <p className="of-body">
                  Plain answers about how OutreachFlow works and what it does not include.
                </p>
              </div>

              <div className="of-card divide-y divide-[#e2e8f0] overflow-hidden">
                {FAQ_ITEMS.map((item) => (
                  <details key={item.question} className="of-faq-item bg-white">
                    <summary className="flex cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left text-[17px] font-semibold leading-6 text-[#0f172a] hover:bg-[#f8fafc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:-outline-offset-2">
                      <span>{item.question}</span>
                      <ChevronDown
                        className="of-faq-chevron h-5 w-5 shrink-0 text-[#475569] transition-transform duration-150"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="px-6 pb-6 pt-1 text-[16px] leading-7 text-[#334155]">
                      {item.answer}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          </section>

          {/* 7. Final Call to Action on Navy */}
          <section className="relative overflow-hidden border-t border-[#1e293b] bg-[#0b1220] py-20 lg:py-28 text-white">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 60% 80% at 85% 50%, rgba(21, 94, 239, 0.22) 0%, rgba(11, 18, 32, 0) 70%)',
              }}
            />
            <div
              data-reveal-item
              className="of-container relative z-10 flex flex-col items-start justify-between gap-8 md:flex-row md:items-center"
            >
              <div className="max-w-xl space-y-4">
                <h2 className="of-h2 !text-white">Open your OutreachFlow workspace</h2>
                <p className="text-[17px] leading-7 text-[#cbd5e1]">
                  Private workspace with no public signup. Log in with your administrator credentials to manage campaigns, leads, and sender inboxes.
                </p>
              </div>
              <Link href="/login" className="of-btn-on-navy of-landing-cta-btn shrink-0">
                Log in
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </div>
          </section>
        </LandingMotionScope>
      </main>

      <SiteFooter />
    </div>
  );
}
