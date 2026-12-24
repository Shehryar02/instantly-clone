import { renderOgCard } from '@/lib/og-card';

export const alt = 'OutreachFlow — Cold email outreach and deliverability guides';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function GuidesOpenGraphImage() {
  return renderOgCard({
    kicker: 'OUTREACHFLOW GUIDES',
    title: 'Practical cold email and deliverability guides.',
    subtitle:
      'Evidence-based reference guides on follow-up timing, sequence structure, SPF/DKIM/DMARC setup, bounce rates, and avoiding the spam folder.',
    tags: ['Follow-up Timing', 'SPF / DKIM / DMARC', 'Bounce Rate & Spam'],
  });
}
