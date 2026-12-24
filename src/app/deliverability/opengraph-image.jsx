import { renderOgCard } from '@/lib/og-card';

export const alt = 'OutreachFlow — Cold email deliverability and compliance';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function DeliverabilityOpenGraphImage() {
  return renderOgCard({
    kicker: 'DELIVERABILITY & COMPLIANCE',
    title: 'Cold email deliverability without tracking pixels.',
    subtitle:
      'SPF, DKIM, and DMARC guidance, RFC 8058 signed one-click unsubscribes, global suppression, bounce-rate auto-pause, and PostgreSQL delivery journals.',
    tags: ['SPF / DKIM / DMARC', 'RFC 8058 Unsubscribe', 'Bounce Auto-Pause'],
  });
}
