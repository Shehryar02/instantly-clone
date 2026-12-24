import { getSiteUrl } from '../lib/site.js';
import { GUIDES } from '../lib/guides.js';

const STATIC_PUBLIC_ROUTES = [
  { path: '/', changeFrequency: 'weekly', priority: 1.0 },
  { path: '/features', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/features/email-follow-ups', changeFrequency: 'monthly', priority: 0.85 },
  { path: '/features/multiple-inboxes', changeFrequency: 'monthly', priority: 0.85 },
  { path: '/features/reply-detection', changeFrequency: 'monthly', priority: 0.85 },
  { path: '/deliverability', changeFrequency: 'monthly', priority: 0.85 },
  { path: '/how-it-works', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/guides', changeFrequency: 'weekly', priority: 0.8 },
];

export default function sitemap() {
  const base = getSiteUrl();
  const now = new Date();

  const coreEntries = STATIC_PUBLIC_ROUTES.map((route) => ({
    url: `${base}${route.path}`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  const guideEntries = GUIDES.map((guide) => ({
    url: `${base}/guides/${guide.slug}`,
    lastModified: new Date(`${guide.updatedAt}T00:00:00Z`),
    changeFrequency: 'monthly',
    priority: 0.75,
  }));

  return [...coreEntries, ...guideEntries];
}
