import FeaturePageTemplate from '@/components/FeaturePageTemplate';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Inbox Rotation for Cold Email | OutreachFlow',
  description:
    'Rotate cold email campaigns across SMTP/IMAP and Gmail OAuth2 mailboxes with daily caps, hourly limits, gradual ramps, and timezone windows.',
  path: '/features/multiple-inboxes',
  ogImage: '/features/opengraph-image',
  ogAlt: 'OutreachFlow inbox rotation for cold email with daily and hourly limits',
});

export default function MultipleInboxesPage() {
  return (
    <FeaturePageTemplate
      breadcrumbs={[
        { name: 'Home', href: '/' },
        { name: 'Features', href: '/features' },
        { name: 'Inbox Rotation & Limits', href: '/features/multiple-inboxes' },
      ]}
      h1="Inbox rotation for cold email with strict sending limits"
      intro="Inbox rotation for cold email lets you distribute outbound volume across multiple SMTP/IMAP and Gmail OAuth2 mailboxes instead of overloading a single address. OutreachFlow enforces per-inbox daily caps, hourly caps, optional gradual daily ramps, and randomized delays between sends."
      screenshot={{
        src: '/images/screenshots/outreachflow-inbox-rotation-limits.png',
        alt: 'OutreachFlow Sender Inboxes screen showing sample Gmail OAuth2 and SMTP/IMAP mailboxes with daily send cap progress bars, gradual ramp status, and connection test buttons',
        caption:
          'Illustrative sample workspace data: multiple SMTP/IMAP and Gmail OAuth2 mailboxes with daily caps, hourly limits, gradual ramp indicators, and auto-pause status.',
      }}
      problemHeading="Why single-inbox sending damages deliverability"
      problemParagraphs={[
        'Sending hundreds of cold emails a day from one mailbox—especially a newly created domain—quickly triggers provider rate limits and spam filtering. Even when your copy is relevant, sudden volume spikes from one account look like automated bulk blasts to receiving mail servers.',
        'Scaling cold outreach safely requires horizontal distribution across dedicated secondary domains and mailboxes, keeping each inbox well within conservative daily and hourly limits while ensuring every prospect still receives follow-ups from the same sender.',
      ]}
      howHeading="How OutreachFlow manages inbox rotation and pacing"
      howIntro="Connect your sender accounts once, verify credentials without sending mail, and select which active inboxes participate in each campaign."
      howSteps={[
        {
          title: 'SMTP/IMAP and Gmail OAuth2 support',
          description:
            'Connect standard SMTP/IMAP accounts from any mail host alongside Gmail OAuth2 mailboxes. Test connectivity on saved or unsaved credentials without sending an email. Stored credentials are encrypted at rest with AES-256-GCM.',
        },
        {
          title: 'Round-robin rotation with sticky lead assignment',
          description:
            'Campaigns distribute new Step 1 sends across selected active inboxes using a persisted round-robin cursor. Once a lead is sent Step 1 from an inbox, later follow-ups stay pinned to that same mailbox.',
        },
        {
          title: 'Daily caps, hourly caps & gradual daily ramp',
          description:
            'Each inbox enforces both a daily send cap (resetting on a consistent UTC/inbox schedule) and an hourly cap. For new mailboxes, enable the gradual daily cap ramp (configurable start cap and daily increment) to raise volume steadily up to your target cap.',
        },
        {
          title: 'Randomized delays, timezone windows & error auto-pause',
          description:
            'Configure minimum and maximum delays between sends, allowed weekdays, and sending hours in either a fixed campaign timezone or each lead’s own timezone. Inboxes automatically pause after consecutive authentication or send errors.',
        },
      ]}
      limitsHeading="Honest limits and scope"
      limitsIntro="OutreachFlow controls how your mailboxes send, but it does not replace domain reputation fundamentals."
      limits={[
        {
          title: 'Gradual daily cap ramp is not a peer-to-peer warmup network',
          detail:
            'OutreachFlow does not run a warmup pool that exchanges fake emails with other users’ accounts. Its warmup setting is a gradual daily send-cap ramp (for example, starting at 5 emails/day and increasing by 3/day up to your daily cap).',
        },
        {
          title: 'You manage DNS records and secondary domains',
          detail:
            'You must purchase your own secondary sending domains and configure SPF, DKIM, and DMARC at your DNS provider before connecting those mailboxes.',
        },
        {
          title: 'Shared inbox caps apply across campaigns',
          detail:
            'If one inbox is assigned to multiple running campaigns, its daily and hourly caps are shared across all of them so total mailbox volume never exceeds your configured limit.',
        },
      ]}
      faqs={[
        {
          question: 'How are mailbox passwords and OAuth tokens stored?',
          answer:
            'Inbox credentials are encrypted on write using AES-256-GCM with your server’s CREDENTIALS_ENCRYPTION_KEY and decrypted only when needed for sending, polling, or connection tests.',
        },
        {
          question: 'What happens if an inbox password expires or SMTP auth fails?',
          answer:
            'OutreachFlow tracks consecutive errors per inbox and automatically pauses the failing inbox with a clear pause reason so campaigns stop attempting broken logins while healthy inboxes continue.',
        },
        {
          question: 'Can I test an inbox before launching a campaign?',
          answer:
            'Yes. The Test connection button verifies SMTP/IMAP or Gmail OAuth2 authentication without sending any email.',
        },
      ]}
      relatedLinks={[
        {
          kind: 'Page',
          title: 'Cold email deliverability & DNS setup',
          description: 'Review SPF, DKIM, and DMARC requirements before connecting new sending domains.',
          href: '/deliverability',
        },
        {
          kind: 'Feature',
          title: 'Automated email follow-ups',
          description: 'See how follow-ups stay threaded on the same assigned inbox.',
          href: '/features/email-follow-ups',
        },
        {
          kind: 'Guide',
          title: 'SPF, DKIM, and DMARC setup for cold email',
          description: 'Step-by-step DNS authentication checklist citing official RFC and provider guidelines.',
          href: '/guides/spf-dkim-dmarc-setup',
        },
      ]}
    />
  );
}
