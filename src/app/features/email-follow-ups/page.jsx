import FeaturePageTemplate from '@/components/FeaturePageTemplate';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Automated Email Follow-up Software | OutreachFlow',
  description:
    'Send automated email follow-ups in the same thread with day or hour delays, fallback variables, spintax, and live test previews before launch.',
  path: '/features/email-follow-ups',
  ogImage: '/features/opengraph-image',
  ogAlt: 'OutreachFlow automated email follow-up software and sequence builder',
});

export default function EmailFollowUpsPage() {
  return (
    <FeaturePageTemplate
      breadcrumbs={[
        { name: 'Home', href: '/' },
        { name: 'Features', href: '/features' },
        { name: 'Automated Email Follow-ups', href: '/features/email-follow-ups' },
      ]}
      h1="Automated email follow-up software that keeps one thread"
      intro="OutreachFlow is automated email follow-up software designed for multi-step cold outreach that reads like a real one-to-one conversation. Write initial outreach and timed follow-ups, personalize with fallback variables and spintax, preview rendered messages, and send every follow-up in the exact same email thread."
      screenshot={{
        src: '/images/screenshots/outreachflow-follow-up-sequence-builder.png',
        alt: 'OutreachFlow sequence builder showing Step 1 initial email, Step 2 threaded follow-up with Re: subject, template variables, and live rendered sample preview',
        caption:
          'Illustrative sample workspace data: Step 1 and Step 2 templates with {{variable|fallback}} tags, {spin|tax} groups, and rendered preview before launch.',
      }}
      problemHeading="Why manual follow-ups break down"
      problemParagraphs={[
        'Most B2B prospects do not answer the first cold email—not because they are uninterested, but because they saw it between meetings or while traveling. Following up manually from spreadsheets quickly leads to missed dates, broken email threads, or worse: sending a follow-up from a different mailbox or after the prospect has already replied.',
        'At the same time, poorly built automation creates its own risks. Broken merge fields like "Hi {{first_name}}," hurt credibility immediately, and identical copy blasted on rigid 24-hour intervals triggers spam filters. Automated follow-up software needs strict template validation, natural spacing, and real RFC email threading.',
      ]}
      howHeading="How OutreachFlow runs multi-step follow-ups"
      howIntro="Every campaign sequence is stored in PostgreSQL and executed by a standalone worker that tracks each enrolled lead's current step, assigned sender inbox, thread ID, and Message-ID."
      howSteps={[
        {
          title: 'Configurable min/max day and hour delays',
          description:
            'Each follow-up step defines a minimum and maximum delay in days or hours after the previous step. OutreachFlow schedules the next send inside that range and only delivers during your campaign sending days and hours.',
        },
        {
          title: 'True same-thread reply headers',
          description:
            'Step 1 records a stable Message-ID and thread ID. Follow-up steps automatically send from the same assigned inbox with In-Reply-To and References headers and a Re: <Step 1 Subject> subject line so mail clients group the conversation cleanly.',
        },
        {
          title: 'Fallback variables, spintax & step variants',
          description:
            'Use {{variable|fallback}} tags backed by standard and custom lead columns, plus nested {Hi|Hello|Hey} spintax without corrupting double-brace variables. Add multiple variants per step to vary phrasing across sends.',
        },
        {
          title: 'Preflight validation, live preview & [TEST] sends',
          description:
            'Before launching, preview rendered templates against real leads and send a live [TEST] email (subject to caps and suppression). Launch preflight checks required variables and names any lead missing a field with no fallback.',
        },
      ]}
      limitsHeading="Honest limits and scope"
      limitsIntro="OutreachFlow focuses on reliable text-based email sequences rather than complex marketing automation."
      limits={[
        {
          title: 'No open-based or click-based branching',
          detail:
            'Because OutreachFlow intentionally omits open-tracking pixels and click-tracking redirects, follow-up steps cannot branch on "if opened" or "if clicked." Progression is based on time delays, replies, out-of-office notices, bounces, and unsubscribes.',
        },
        {
          title: 'Email-only channel',
          detail:
            'Sequences send email via SMTP/IMAP or Gmail OAuth2. LinkedIn messaging, SMS, and cold-calling tasks are not part of OutreachFlow.',
        },
        {
          title: 'Pause preserves progress; stop is permanent',
          detail:
            'Pausing a campaign holds pending follow-ups while keeping every lead’s step number and thread state intact so you can resume later. Stopping a campaign permanently cancels remaining steps.',
        },
      ]}
      faqs={[
        {
          question: 'What happens if a lead is missing a template variable?',
          answer:
            'If a variable includes a fallback (such as {{company|your team}}), the fallback value is rendered. If a variable has no fallback and the lead record is empty, launch preflight flags the exact lead and variable name, and the scheduler skips sending a broken email.',
        },
        {
          question: 'Can I edit sequence steps after creating a campaign?',
          answer:
            'Yes. You can add, edit, or remove follow-up steps in the campaign wizard. Removed steps are deleted from the campaign sequence so they do not continue firing for active enrollments.',
        },
        {
          question: 'Will a follow-up ever be sent from a different inbox than Step 1?',
          answer:
            'No. Once a lead is assigned an inbox for Step 1, all subsequent follow-ups for that enrollment stay pinned to the same inbox to preserve thread continuity.',
        },
      ]}
      relatedLinks={[
        {
          kind: 'Feature',
          title: 'Stop follow-ups when a lead replies',
          description: 'See how background IMAP and Gmail polling halts sequences on replies and handles bounces.',
          href: '/features/reply-detection',
        },
        {
          kind: 'Guide',
          title: 'Cold email follow-up timing',
          description: 'Practical guidance on spacing delays between steps and respecting recipient timezones.',
          href: '/guides/follow-up-email-timing',
        },
        {
          kind: 'Guide',
          title: 'Follow-up sequence structure',
          description: 'How to structure a 3-to-4-step sequence that adds context without nagging.',
          href: '/guides/follow-up-sequence-structure',
        },
      ]}
    />
  );
}
