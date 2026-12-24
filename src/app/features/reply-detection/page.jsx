import FeaturePageTemplate from '@/components/FeaturePageTemplate';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Stop Follow-ups When a Lead Replies | OutreachFlow',
  description:
    'Automatically stop follow-ups when a lead replies, delay on out-of-office notices, separate hard from soft bounces, and update global suppression.',
  path: '/features/reply-detection',
  ogImage: '/features/opengraph-image',
  ogAlt: 'OutreachFlow automatic reply, out-of-office, and bounce detection',
});

export default function ReplyDetectionPage() {
  return (
    <FeaturePageTemplate
      breadcrumbs={[
        { name: 'Home', href: '/' },
        { name: 'Features', href: '/features' },
        { name: 'Reply & Bounce Detection', href: '/features/reply-detection' },
      ]}
      h1="Stop follow-ups when a lead replies or bounces"
      intro="OutreachFlow polls your connected mailboxes in the background so you automatically stop follow-ups when a lead replies. It also detects out-of-office notices, separates hard bounces from temporary soft bounces, and updates your global suppression list without manual cleanup."
      screenshot={{
        src: '/images/screenshots/outreachflow-reply-suppression-list.png',
        alt: 'OutreachFlow Global Suppression List showing sample warm lead replies, hard bounces, signed one-click unsubscribes, and manual suppression entries',
        caption:
          'Illustrative sample workspace data: replies, hard bounces, and signed one-click unsubscribes recorded with reasons and timestamps in the global suppression list.',
      }}
      problemHeading="The cost of sending one follow-up too many"
      problemParagraphs={[
        'Nothing undermines a warm B2B conversation faster than an automated "Just bumping this up!" email arriving two hours after the prospect already replied. Manually pausing leads across multiple inboxes does not scale once several campaigns run in parallel.',
        'Equally damaging is treating every automated response the same way. An out-of-office auto-reply is not a real human reply, and a temporary "mailbox full" soft bounce is not the same as a permanent 550 invalid-address hard bounce. Accurate classification keeps conversations human and protects your domain reputation.',
      ]}
      howHeading="How OutreachFlow classifies replies, OOO, and bounces"
      howIntro="The standalone background worker polls every active SMTP/IMAP and Gmail OAuth2 inbox on a regular cycle and matches incoming messages against campaign threads and Message-IDs."
      howSteps={[
        {
          title: 'Stops follow-ups on human replies',
          description:
            'When a prospect replies to an active thread and stop-on-reply is enabled, OutreachFlow immediately halts remaining steps for that enrollment, logs the reply event for campaign analytics, and adds the address to suppression as a warm lead so other campaigns do not email them.',
        },
        {
          title: 'Delays follow-ups on out-of-office replies',
          description:
            'Out-of-office auto-responses are detected separately from human replies. Instead of falsely counting an OOO message as a positive reply or terminating the sequence, OutreachFlow delays the next follow-up step.',
        },
        {
          title: 'Separates hard bounces from soft bounces',
          description:
            'Delivery Status Notifications (DSNs) and SMTP codes are parsed to distinguish permanent hard bounces (such as 550 5.1.1 user unknown, which stop the lead and add it to global suppression) from temporary soft bounces (such as 450 mailbox full, which pause the lead after repeated failures without suppressing it).',
        },
        {
          title: 'Bounce-rate threshold auto-pause',
          description:
            'Each campaign defines a bounce threshold percentage (default 4%). If bounces exceed that threshold, OutreachFlow automatically pauses the campaign to protect your sending domain until you review the list.',
        },
      ]}
      limitsHeading="Honest limits and scope"
      limitsIntro="OutreachFlow automates sequence stop rules and logging, while keeping your actual email conversations in your normal mail client."
      limits={[
        {
          title: 'No unified inbox UI for reading or answering replies',
          detail:
            'OutreachFlow polls your inboxes to detect replies, OOO messages, and bounces and update campaign state. You read and answer prospect replies directly in Gmail, Outlook, or your IMAP mail client.',
        },
        {
          title: 'Polling interval rather than instant webhooks',
          detail:
            'The standalone worker polls inboxes on a recurring cycle (every 2 minutes by default) and also checks reply state before sending follow-up steps. If a reply check throws an error, OutreachFlow skips sending the follow-up rather than risking a duplicate.',
        },
        {
          title: 'Ambiguous references are never guessed',
          detail:
            'If an incoming message cannot be matched unambiguously to a specific enrollment thread, OutreachFlow does not attach it blindly to the first lead on file.',
        },
      ]}
      faqs={[
        {
          question: 'What if I want to turn off stop-on-reply for a specific campaign?',
          answer:
            'Stop-on-reply is enabled by default on new campaigns, and can be toggled per campaign. When disabled, follow-ups continue without adding the contact to global warm-lead suppression.',
        },
        {
          question: 'Do quoted unsubscribe footers inside a reply trigger an unsubscribe?',
          answer:
            'No. OutreachFlow inspects reply content carefully so quoted unsubscribe footers and prior out-of-office text do not falsely trigger a positive reply or unintended state change.',
        },
        {
          question: 'How does soft-bounce handling differ from hard-bounce handling?',
          answer:
            'A hard bounce immediately stops the lead and adds the email to the global suppression list. Soft bounces are counted per enrollment; on the third soft bounce, the lead is paused without being permanently suppressed.',
        },
      ]}
      relatedLinks={[
        {
          kind: 'Guide',
          title: 'Cold email bounce rate: thresholds and safeguards',
          description: 'Understand SMTP 550 vs 450 bounce codes, acceptable bounce rates, and list hygiene.',
          href: '/guides/cold-email-bounce-rate',
        },
        {
          kind: 'Feature',
          title: 'Automated email follow-ups',
          description: 'See how In-Reply-To and References headers keep follow-ups in one thread.',
          href: '/features/email-follow-ups',
        },
        {
          kind: 'Page',
          title: 'Cold email deliverability & compliance',
          description: 'Review global suppression, one-click unsubscribe, and domain authentication.',
          href: '/deliverability',
        },
      ]}
    />
  );
}
