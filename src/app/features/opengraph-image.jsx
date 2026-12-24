import { renderOgCard } from '@/lib/og-card';

export const alt = 'OutreachFlow — Cold email automation tool features';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function FeaturesOpenGraphImage() {
  return renderOgCard({
    kicker: 'FEATURES',
    title: 'Cold email automation built for disciplined sequences.',
    subtitle:
      'Threaded multi-step follow-ups, multi-inbox rotation with daily and hourly caps, automatic reply and bounce handling, and global suppression.',
    tags: ['Threaded Follow-ups', 'Inbox Rotation', 'Reply & Bounce Polling'],
  });
}
