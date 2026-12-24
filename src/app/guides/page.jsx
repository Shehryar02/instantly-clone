import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumbs from '@/components/Breadcrumbs';
import { GUIDES } from '@/lib/guides';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Cold Email Outreach & Deliverability Guides | OutreachFlow',
  description:
    'Practical guides on cold email follow-up timing, sequence structure, SPF/DKIM/DMARC authentication, bounce rates, and avoiding the spam folder.',
  path: '/guides',
  ogImage: '/guides/opengraph-image',
  ogAlt: 'OutreachFlow cold email outreach and deliverability guides',
});

export default function GuidesIndexPage() {
  return (
    <div className="of-public-shell min-h-screen flex flex-col">
      <a href="#main-content" className="of-skip-link">
        Skip to main content
      </a>
      <SiteHeader />

      <main id="main-content" className="flex-1">
        <section className="border-b border-[#e2e8f0] bg-white py-16 lg:py-24">
          <div className="of-container max-w-[920px]">
            <Breadcrumbs
              items={[
                { name: 'Home', href: '/' },
                { name: 'Guides', href: '/guides' },
              ]}
            />
            <h1 className="of-h1">Cold email outreach and deliverability guides</h1>
            <p className="of-body mt-6 max-w-3xl">
              Practical, source-backed cold email outreach guides covering follow-up timing, sequence structure, DNS authentication (SPF, DKIM, DMARC), bounce rate hygiene, and avoiding the spam folder.
            </p>
          </div>
        </section>

        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container grid grid-cols-1 gap-6 md:grid-cols-2">
            {GUIDES.map((guide) => (
              <article
                key={guide.slug}
                className="of-card p-6 sm:p-8 flex flex-col justify-between gap-6 hover:border-[#94a3b8] transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-[#475569]">
                    <span>{guide.readingTime}</span>
                    <span>Draft for editorial review</span>
                  </div>
                  <h2 className="of-h3">
                    <Link
                      href={`/guides/${guide.slug}`}
                      className="hover:text-[#155eef] transition-colors"
                    >
                      {guide.h1}
                    </Link>
                  </h2>
                  <p className="of-small text-[#334155] leading-6">{guide.description}</p>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-[#f1f5f9] pt-4">
                  <Link
                    href={`/guides/${guide.slug}`}
                    className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#155eef] hover:text-[#1048bc]"
                  >
                    Read guide
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                  <Link
                    href={guide.relatedFeature.href}
                    className="text-[13px] font-medium text-[#475569] hover:text-[#0f172a]"
                  >
                    {guide.relatedFeature.label}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
