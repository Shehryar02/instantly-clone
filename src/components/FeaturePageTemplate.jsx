import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check, ChevronDown, Info } from 'lucide-react';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumbs from '@/components/Breadcrumbs';

export default function FeaturePageTemplate({
  breadcrumbs,
  h1,
  intro,
  problemHeading,
  problemParagraphs,
  howHeading,
  howIntro,
  howSteps,
  screenshot,
  limitsHeading,
  limitsIntro,
  limits,
  faqs,
  relatedLinks,
}) {
  return (
    <div className="of-public-shell min-h-screen flex flex-col">
      <a href="#main-content" className="of-skip-link">
        Skip to main content
      </a>
      <SiteHeader />

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="border-b border-[#e2e8f0] bg-white py-16 lg:py-24">
          <div className="of-container max-w-[920px]">
            <Breadcrumbs items={breadcrumbs} />
            <h1 className="of-h1">{h1}</h1>
            <p className="of-body mt-6 max-w-3xl">{intro}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/login" className="of-btn-primary">
                Log in
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <Link href="/how-it-works" className="of-btn-secondary">
                See how it works
              </Link>
            </div>
          </div>
        </section>

        {/* Real Screenshot */}
        <section className="border-b border-[#e2e8f0] bg-[#f8fafc] py-16 lg:py-20">
          <div className="of-container space-y-4">
            <div className="of-media-frame">
              <Image
                src={screenshot.src}
                alt={screenshot.alt}
                width={1200}
                height={740}
                sizes="(max-width: 1200px) 100vw, 1200px"
                priority
                className="block h-auto w-full"
              />
            </div>
            <p className="of-small max-w-3xl">{screenshot.caption}</p>
          </div>
        </section>

        {/* The Problem */}
        <section className="of-section border-b border-[#e2e8f0] bg-white">
          <div className="of-container grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 className="of-h2">{problemHeading}</h2>
            </div>
            <div className="lg:col-span-8 space-y-5">
              {problemParagraphs.map((para) => (
                <p key={para.slice(0, 32)} className="of-body">
                  {para}
                </p>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container space-y-12">
            <div className="max-w-3xl space-y-4">
              <h2 className="of-h2">{howHeading}</h2>
              <p className="of-body">{howIntro}</p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              {howSteps.map((step) => (
                <article key={step.title} className="of-card p-6 sm:p-8 space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#eff4ff] text-[#155eef]">
                      <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <h3 className="of-h3">{step.title}</h3>
                  </div>
                  <p className="of-body text-[16px] leading-7">{step.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Honest Limits */}
        <section className="of-section border-b border-[#e2e8f0] bg-white">
          <div className="of-container grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4 space-y-3">
              <h2 className="of-h2">{limitsHeading}</h2>
              <p className="of-body text-[16px] leading-7">{limitsIntro}</p>
            </div>
            <div className="lg:col-span-8">
              <ul className="divide-y divide-[#e2e8f0] border-t border-b border-[#e2e8f0]">
                {limits.map((item) => (
                  <li key={item.title} className="flex items-start gap-4 py-5">
                    <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#f1f5f9] text-[#334155]">
                      <Info className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="space-y-1">
                      <h3 className="text-[17px] font-semibold leading-6 text-[#0f172a]">
                        {item.title}
                      </h3>
                      <p className="of-small text-[#334155] leading-6">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="of-section border-b border-[#e2e8f0] bg-[#f8fafc]">
          <div className="of-container max-w-[840px] space-y-8">
            <h2 className="of-h2">Frequently asked questions</h2>
            <div className="of-card divide-y divide-[#e2e8f0] overflow-hidden">
              {faqs.map((item) => (
                <details key={item.question} className="of-faq-item bg-white">
                  <summary className="flex cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left text-[17px] font-semibold leading-6 text-[#0f172a] hover:bg-[#f8fafc] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:-outline-offset-2">
                    <span>{item.question}</span>
                    <ChevronDown
                      className="of-faq-chevron h-5 w-5 shrink-0 text-[#475569] transition-transform duration-150"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </summary>
                  <div className="px-6 pb-6 pt-1 text-[16px] leading-7 text-[#334155]">
                    {item.answer}
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Related Pages */}
        <section className="of-section border-b border-[#e2e8f0] bg-white">
          <div className="of-container space-y-8">
            <h2 className="of-h2">Related features and guides</h2>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {relatedLinks.map((rel) => (
                <Link
                  key={rel.href}
                  href={rel.href}
                  className="of-card p-6 flex flex-col justify-between gap-4 hover:border-[#94a3b8] transition-colors"
                >
                  <div className="space-y-2">
                    <div className="text-[12px] font-semibold uppercase tracking-wider text-[#155eef]">
                      {rel.kind}
                    </div>
                    <h3 className="of-h3">{rel.title}</h3>
                    <p className="of-small text-[#334155] leading-6">{rel.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#155eef]">
                    Read more
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Navy CTA */}
        <section className="bg-[#0b1220] py-20 text-white">
          <div className="of-container flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-xl space-y-3">
              <h2 className="of-h2 !text-white">Open your OutreachFlow workspace</h2>
              <p className="text-[17px] leading-7 text-[#cbd5e1]">
                Log in with your administrator credentials to configure campaigns, sender inboxes, and suppression rules.
              </p>
            </div>
            <Link href="/login" className="of-btn-on-navy shrink-0">
              Log in
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
