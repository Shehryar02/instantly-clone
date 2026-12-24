export const GUIDES = [
  {
    slug: 'follow-up-email-timing',
    title: 'Cold Email Follow-up Timing Guide | OutreachFlow',
    h1: 'Cold email follow-up timing: how long to wait between steps',
    description:
      'Practical spacing for cold email follow-up timing: how many days to wait between steps, timezone windows, and handling out-of-office replies.',
    primaryKeyword: 'cold email follow-up timing',
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24',
    readingTime: '5 min read',
    relatedFeature: {
      href: '/features/email-follow-ups',
      label: 'Automated email follow-up software',
      summary: 'Configure min/max day or hour delays, timezone windows, and same-thread follow-ups in OutreachFlow.',
    },
    intro:
      'Cold email follow-up timing is a balance between staying visible in a busy inbox and avoiding the pattern of an automated nag. Waiting too little feels pushy and spikes spam complaints; waiting too long loses the context of your first note. This guide outlines practical spacing intervals, sending windows, and out-of-office handling.',
    sections: [
      {
        heading: 'Use a widening cadence instead of fixed daily pings',
        paragraphs: [
          'Sending follow-ups every 24 hours rarely helps. Busy decision-makers often clear external email in batches two or three times a week. A widening schedule gives them room to respond on their own cycle while keeping your thread near the top of their inbox.',
          'A reliable starting baseline for B2B outreach is 3 business days after Step 1, 4–5 business days after Step 2, and 6–7 business days before a final short close-out note. In OutreachFlow, you can express each step with a minimum and maximum delay window (for example, 3 to 4 days) so sends do not land on rigid mechanical intervals.',
        ],
      },
      {
        heading: 'Send inside the recipient’s business hours',
        paragraphs: [
          'An email sent at 2:00 AM local time gets buried under overnight notifications before your prospect opens their laptop. Restricting delivery to Monday through Friday between 09:00 and 17:00—ideally in the lead’s own timezone when known—improves the odds that your message is seen during normal inbox triage.',
          'If your list spans multiple regions, store each contact’s IANA timezone (such as America/New_York or Europe/London) during CSV import and switch your campaign schedule to per-lead timezone mode.',
        ],
      },
      {
        heading: 'Do not treat out-of-office replies as human replies',
        paragraphs: [
          'When a prospect is traveling or on leave, their mail server often returns an automatic out-of-office reply. Continuing the sequence on schedule wastes a follow-up while they are away, while stopping the sequence permanently drops a reachable contact.',
          'Instead, detect out-of-office responses separately and push the next step out by several days so your follow-up arrives after they return. OutreachFlow handles this automatically during background inbox polling.',
        ],
      },
      {
        heading: 'Pace sends across the hour instead of bursting',
        paragraphs: [
          'Even with good multi-day spacing, sending 30 emails in 30 seconds at 09:00 sharp looks automated to receiving filters. Pair your weekday window with randomized delays between sends (for example, 2 to 9 minutes) and strict hourly inbox caps.',
        ],
      },
    ],
    sources: [
      {
        label: 'Google Workspace — Email sender guidelines (steady sending volume and pacing)',
        url: 'https://support.google.com/a/answer/81126',
      },
      {
        label: 'IETF RFC 5322 — Internet Message Format (In-Reply-To and References threading headers)',
        url: 'https://datatracker.ietf.org/doc/html/rfc5322',
      },
    ],
  },
  {
    slug: 'follow-up-sequence-structure',
    title: 'Cold Email Follow-up Sequence Structure | OutreachFlow',
    h1: 'Cold email follow-up sequence structure that earns replies',
    description:
      'Structure a 3-to-4-step cold email follow-up sequence that stays in one thread, adds context without nagging, and stops cleanly on a reply.',
    primaryKeyword: 'cold email follow-up sequence structure',
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24',
    readingTime: '5 min read',
    relatedFeature: {
      href: '/features/email-follow-ups',
      label: 'Multi-step threaded follow-ups',
      summary: 'Build 3-to-4-step sequences with fallback variables, spintax, step variants, and Re: threading.',
    },
    intro:
      'A disciplined cold email follow-up sequence structure keeps every message short, adds a clear reason to reply, and knows when to stop. Most outbound sequences underperform not because of the tool, but because they send five repetitive "just checking in" emails in separate threads.',
    sections: [
      {
        heading: 'Keep sequences to 3 or 4 focused steps',
        paragraphs: [
          'Each additional unanswered email increases the chance of a spam complaint. In practice, three to four well-spaced emails are enough to reach an interested prospect without exhausting goodwill:',
          'Step 1 (Day 0): One specific observation about the prospect’s company, the concrete problem you help solve, and one low-friction question. Step 2 (Day 3–4): Reply in the same thread with one sentence of additional context or a concrete example. Step 3 (Day 8–10): Offer a different angle or ask if someone else on the team owns the topic. Step 4 (Optional, Day 15–17): A brief, polite close-out that makes it easy to say "not now."',
        ],
      },
      {
        heading: 'Always follow up in the same email thread',
        paragraphs: [
          'Follow-ups work best when the recipient can glance at the original context immediately. Sending Step 2 with a brand-new subject line forces them to guess who you are—and if it comes from a different mailbox, it looks disorganized.',
          'Use proper RFC 5322 threading headers (In-Reply-To and References), prefix the subject with Re:, and keep every step pinned to the same sender inbox that sent Step 1.',
        ],
      },
      {
        heading: 'Guard against broken personalization',
        paragraphs: [
          'Merge fields only help when every row in your list has clean data. Always pair variables with sensible fallbacks—such as {{first_name|there}} and {{company|your team}}—and run a rendered preview plus a [TEST] send before launching.',
        ],
      },
      {
        heading: 'Stop the moment a prospect responds',
        paragraphs: [
          'A sequence’s job ends the second a human replies, bounces, or unsubscribes. Pair your sequence structure with automatic reply detection so positive replies transition immediately to a real human conversation.',
        ],
      },
    ],
    sources: [
      {
        label: 'IETF RFC 5322 — Internet Message Format (Section 3.6.4 Identification Fields)',
        url: 'https://datatracker.ietf.org/doc/html/rfc5322#section-3.6.4',
      },
      {
        label: 'FTC — CAN-SPAM Act: A Compliance Guide for Business',
        url: 'https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business',
      },
    ],
  },
  {
    slug: 'spf-dkim-dmarc-setup',
    title: 'SPF, DKIM, and DMARC Setup for Cold Email | OutreachFlow',
    h1: 'SPF, DKIM, and DMARC setup for cold email domains',
    description:
      'Step-by-step SPF, DKIM, and DMARC setup for cold email domains using official RFC and Google/Microsoft sender requirements before launching.',
    primaryKeyword: 'SPF DKIM DMARC setup for cold email',
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24',
    readingTime: '6 min read',
    relatedFeature: {
      href: '/deliverability',
      label: 'Deliverability & DNS controls',
      summary: 'See what DNS records you must publish and which headers OutreachFlow enforces automatically.',
    },
    intro:
      'Proper SPF, DKIM, and DMARC setup for cold email is mandatory before you send a single campaign. Both Google and Microsoft enforce authentication requirements for senders delivering to their networks, and missing or misaligned records route even well-written outreach straight to spam.',
    sections: [
      {
        heading: 'Start with dedicated secondary sending domains',
        paragraphs: [
          'Never run cold outreach from your primary corporate domain (for example, company.com). Register dedicated secondary domains (such as trycompany.com or mailcompany.co) so your core operational email, password resets, and customer invoices remain isolated from outbound reputation.',
        ],
      },
      {
        heading: '1. Publish a single SPF TXT record (RFC 7208)',
        paragraphs: [
          'Sender Policy Framework (SPF) specifies which mail servers are authorized to send email on behalf of your domain. Per RFC 7208, a domain must publish only one v=spf1 TXT record at the root (@) and keep total DNS lookups at or under 10.',
          'For Google Workspace: v=spf1 include:_spf.google.com ~all. For Microsoft 365: v=spf1 include:spf.protection.outlook.com ~all. Publishing two separate v=spf1 records causes a PermError that fails SPF checks.',
        ],
      },
      {
        heading: '2. Enable 2048-bit DKIM signing (RFC 6376)',
        paragraphs: [
          'DomainKeys Identified Mail (DKIM) attaches a cryptographic signature to every outgoing message header and body. Receiving servers verify the signature against the public key published under <selector>._domainkey.yourdomain.com.',
          'In Google Workspace, generate a 2048-bit key under Apps → Google Workspace → Gmail → Authenticate email, publish the TXT record, and click Start authentication. In Microsoft 365, publish both selector1 and selector2 CNAME records before enabling signing.',
        ],
      },
      {
        heading: '3. Publish a DMARC policy at _dmarc (RFC 7489)',
        paragraphs: [
          'DMARC builds on SPF and DKIM by checking domain alignment with the visible From: header and telling receivers what to do on failure. Begin with monitoring mode: v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com; adkim=r; aspf=r; pct=100.',
          'Once aggregate reports confirm 100% SPF/DKIM alignment across your legitimate senders, graduate to p=quarantine and eventually p=reject.',
        ],
      },
    ],
    sources: [
      {
        label: 'IETF RFC 7208 — Sender Policy Framework (SPF)',
        url: 'https://datatracker.ietf.org/doc/html/rfc7208',
      },
      {
        label: 'IETF RFC 6376 — DomainKeys Identified Mail (DKIM) Signatures',
        url: 'https://datatracker.ietf.org/doc/html/rfc6376',
      },
      {
        label: 'IETF RFC 7489 — Domain-based Message Authentication, Reporting, and Conformance (DMARC)',
        url: 'https://datatracker.ietf.org/doc/html/rfc7489',
      },
      {
        label: 'Google Workspace — Email sender guidelines',
        url: 'https://support.google.com/a/answer/81126',
      },
    ],
  },
  {
    slug: 'cold-email-bounce-rate',
    title: 'Cold Email Bounce Rate Benchmarks & Fixes | OutreachFlow',
    h1: 'Cold email bounce rate: thresholds, causes, and safeguards',
    description:
      'Understand hard vs. soft bounces, safe cold email bounce rate thresholds, SMTP status codes, and how auto-pause and suppression protect domains.',
    primaryKeyword: 'cold email bounce rate',
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24',
    readingTime: '5 min read',
    relatedFeature: {
      href: '/features/reply-detection',
      label: 'Automatic bounce detection & auto-pause',
      summary: 'OutreachFlow separates hard and soft bounces, suppresses hard bounces globally, and pauses campaigns at your bounce threshold.',
    },
    intro:
      'Your cold email bounce rate is one of the fastest signals mailbox providers use to judge list quality. Repeatedly emailing nonexistent addresses signals scraped or stale data and can degrade inbox placement across an entire sending domain within days.',
    sections: [
      {
        heading: 'Hard bounces (5xx) vs. soft bounces (4xx)',
        paragraphs: [
          'Under RFC 5321 SMTP status codes, permanent failures begin with 5xx (such as 550 5.1.1 User Unknown). A hard bounce means the mailbox does not exist or permanently rejects mail—you must stop emailing that address immediately and add it to a global suppression list.',
          'Temporary failures begin with 4xx (such as 450 4.2.2 Mailbox Full or temporary rate deferral). A soft bounce should not permanently blacklist a valid contact on the first occurrence, but repeated soft bounces should pause the lead rather than retrying indefinitely.',
        ],
      },
      {
        heading: 'Safe bounce-rate thresholds to enforce',
        paragraphs: [
          'Aim to keep your cold email bounce rate below 2% per campaign. Crossing 4–5% is a clear warning sign that the list needs cleaning before another email goes out.',
          'OutreachFlow defaults every campaign’s automatic bounce-threshold pause to 4%. If hard bounces cross that limit, the campaign pauses automatically so you can inspect the source list instead of burning your domain.',
        ],
      },
      {
        heading: 'How to prevent bounces before launching',
        paragraphs: [
          '1. Clean lists externally before importing: OutreachFlow does not run its own email verification service, so run new CSVs through a dedicated verifier first and enroll only leads marked Valid. 2. Deduplicate addresses case-insensitively and keep a global suppression list active across all campaigns. 3. Avoid role accounts (info@, support@) and catch-all domains where delivery risk is higher.',
        ],
      },
    ],
    sources: [
      {
        label: 'IETF RFC 5321 — Simple Mail Transfer Protocol (Section 4.2 SMTP Replies)',
        url: 'https://datatracker.ietf.org/doc/html/rfc5321#section-4.2',
      },
      {
        label: 'IETF RFC 3463 — Enhanced Mail System Status Codes',
        url: 'https://datatracker.ietf.org/doc/html/rfc3463',
      },
    ],
  },
  {
    slug: 'stop-landing-in-spam',
    title: 'How to Stop Cold Emails Going to Spam | OutreachFlow',
    h1: 'How to stop cold emails going to spam',
    description:
      'Fix the technical causes behind spam placement: domain auth, daily inbox caps, removing tracking pixels, one-click unsubscribe, and list hygiene.',
    primaryKeyword: 'how to stop cold emails going to spam',
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24',
    readingTime: '6 min read',
    relatedFeature: {
      href: '/deliverability',
      label: 'Cold email deliverability controls',
      summary: 'Review OutreachFlow’s zero-tracking architecture, RFC 8058 one-click unsubscribe, and global suppression.',
    },
    intro:
      'Learning how to stop cold emails going to spam starts with eliminating the technical red flags that modern spam filters score heavily. There is no secret trick—inbox placement comes from clean domain authentication, conservative per-inbox volume, plain un-tracked messages, easy opt-out, and relevant targeting.',
    sections: [
      {
        heading: '1. Authenticate your domain with SPF, DKIM, and DMARC',
        paragraphs: [
          'Before troubleshooting copy, verify raw message headers in a test send to confirm SPF: PASS, DKIM: PASS, and DMARC: PASS with aligned domains. Send from dedicated secondary domains rather than your main corporate domain.',
        ],
      },
      {
        heading: '2. Remove open-tracking pixels and click-tracking redirects',
        paragraphs: [
          'Invisible 1×1 tracking images and wrapped redirect links are classic bulk-marketing signatures. Worse, automated security scanners pre-fetch pixels and links, making open rates unreliable anyway. Sending clean text without tracking pixels removes an unnecessary deliverability liability.',
        ],
      },
      {
        heading: '3. Ramp volume gradually and cap every mailbox',
        paragraphs: [
          'Never jump from zero to 100 emails a day on a fresh mailbox. Keep daily limits conservative (typically 20–30 emails per inbox once established), enforce hourly caps, space sends with randomized delays, and rotate across multiple inboxes instead of overloading one.',
        ],
      },
      {
        heading: '4. Make unsubscribing effortless and honor it globally',
        paragraphs: [
          'When an uninterested recipient cannot find a quick way to opt out, they click "Report spam"—which hurts your domain far more than an unsubscribe. Include RFC 8058 signed List-Unsubscribe and List-Unsubscribe-Post headers plus a clear footer opt-out, and enforce a global suppression list across every campaign.',
        ],
      },
      {
        heading: '5. Keep lists clean and stop on replies',
        paragraphs: [
          'Verify lists externally before import to keep bounces below 2%, keep sequences concise (3–4 steps), and stop follow-ups automatically the moment a prospect replies.',
        ],
      },
    ],
    sources: [
      {
        label: 'Google Workspace — Email sender guidelines (spam rate threshold and one-click unsubscribe)',
        url: 'https://support.google.com/a/answer/81126',
      },
      {
        label: 'IETF RFC 8058 — Signaling One-Click Functionality for List Email Headers',
        url: 'https://datatracker.ietf.org/doc/html/rfc8058',
      },
      {
        label: 'Microsoft Learn — Policies, practices, and guidelines for sending to Outlook.com / Microsoft 365',
        url: 'https://learn.microsoft.com/en-us/defender-office-365/outbound-spam-policies-external-email-forwarding',
      },
    ],
  },
];

export function getGuideBySlug(slug) {
  return GUIDES.find((g) => g.slug === slug) || null;
}
