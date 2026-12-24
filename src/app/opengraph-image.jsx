import { renderOgCard } from '@/lib/og-card';

export const alt = 'OutreachFlow — Cold email outreach software and automated follow-ups';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return renderOgCard({
    kicker: 'COLD EMAIL OUTREACH SOFTWARE',
    title: 'Cold email follow-ups that stop when someone replies.',
    subtitle:
      'Multi-step threaded sequences, SMTP/IMAP and Gmail OAuth rotation, automatic reply and bounce detection, and signed one-click unsubscribes.',
    tags: ['SMTP/IMAP & Gmail OAuth', 'Same-Thread Follow-ups', 'Zero Tracking Pixels'],
  });
}
