import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, ExternalLink } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumbs from '@/components/Breadcrumbs';
import { getGuideBySlug, GUIDES } from '@/lib/guides';
import { articleSchema, buildPageMetadata } from '@/lib/seo';

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) return {};
  return buildPageMetadata({
    title: guide.title,
    description: guide.description,
    path: `/guides/${guide.slug}`,
    ogImage: '/guides/opengraph-image',
    ogAlt: guide.h1,
    type: 'article',
    publishedTime: guide.publishedAt,
    modifiedTime: guide.updatedAt,
  });
}

export default async function GuideArticlePage({ params }) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const jsonLd = articleSchema({
    headline: guide.h1,
    description: guide.description,
    path: `/guides/${guide.slug}`,
    image: '/guides/opengraph-image',
    datePublished: guide.publishedAt,
    dateModified: guide.updatedAt,
  });

  const otherGuides = GUIDES.filter((g) => g.slug !== guide.slug).slice(0, 3);

  return (
    <div className="of-public-shell min-h-screen flex flex-col">
      <a href="#main-content" className="of-skip-link">
        Skip to main content
      </a>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <SiteHeader />

      <main id="main-content" className="flex-1">
        <article>
          <header className="border-b border-[#e2e8f0] bg-white py-16 lg:py-20">
            <div className="of-container max-w-[820px]">
              <Breadcrumbs
                items={[
                  { name: 'Home', href: '/' },
                  { name: 'Guides', href: '/guides' },
                  { name: guide.h1, href: `/guides/${guide.slug}` },
                ]}
              />
              <h1 className="of-h1 !text-[34px] !leading-[40px] lg:!text-[48px] lg:!leading-[54px]">
                {guide.h1}
              </h1>
              <p className="of-body mt-6">{guide.intro}</p>
              <div className="mt-6 flex flex-wrap items-center gap-4 text-[14px] text-[#475569]">
                <span>Published by OutreachFlow</span>
                <span aria-hidden="true">·</span>
                <time dateTime={guide.publishedAt}>{guide.publishedAt}</time>
                <span aria-hidden="true">·</span>
                <span>{guide.readingTime}</span>
              </div>
            </div>
          </header>

          <div className="border-b border-[#e2e8f0] bg-[#f8fafc] py-14 lg:py-20">
            <div className="of-container max-w-[820px] space-y-12">
              {guide.sections.map((section) => (
                <section key={section.heading} className="space-y-4">
                  <h2 className="of-h2 !text-[26px] !leading-[34px] md:!text-[30px] md:!leading-[38px]">
                    {section.heading}
                  </h2>
                  {section.paragraphs.map((p) => (
                    <p key={p.slice(0, 32)} className="of-body">
                      {p}
                    </p>
                  ))}
                </section>
              ))}

              {/* Related Feature Callout */}
              <aside className="of-card p-6 sm:p-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5 max-w-xl">
                  <div className="text-[12px] font-semibold uppercase tracking-wider text-[#155eef]">
                    Related OutreachFlow feature
                  </div>
                  <h2 className="of-h3">{guide.relatedFeature.label}</h2>
                  <p className="of-small text-[#334155] leading-6">{guide.relatedFeature.summary}</p>
                </div>
                <Link
                  href={guide.relatedFeature.href}
                  className="of-btn-primary shrink-0"
                >
                  Explore feature
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </aside>

              {/* Cited Sources */}
              <section className="border-t border-[#e2e8f0] pt-8 space-y-3">
                <h2 className="text-[18px] font-semibold text-[#0f172a]">Sources &amp; references</h2>
                <ul className="space-y-2 text-[14px] text-[#334155]">
                  {guide.sources.map((src) => (
                    <li key={src.url}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[#155eef] hover:text-[#1048bc] underline underline-offset-2"
                      >
                        <span>{src.label}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </article>

        {/* More Guides */}
        <section className="of-section bg-white">
          <div className="of-container space-y-8">
            <h2 className="of-h2">More cold email guides</h2>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {otherGuides.map((other) => (
                <Link
                  key={other.slug}
                  href={`/guides/${other.slug}`}
                  className="of-card p-6 flex flex-col justify-between gap-4 hover:border-[#94a3b8] transition-colors"
                >
                  <div className="space-y-2">
                    <div className="text-[12px] font-semibold text-[#475569]">
                      {other.readingTime}
                    </div>
                    <h3 className="of-h3">{other.h1}</h3>
                    <p className="of-small text-[#334155] leading-6">{other.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#155eef]">
                    Read guide
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
