'use client';

import { useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger, useGSAP);

export default function LandingHowItWorks({ steps = [] }) {
  const containerRef = useRef(null);
  const desktopLineRef = useRef(null);
  const mobileLineRef = useRef(null);
  // Default to all steps highlighted so SSR, JS-disabled, and prefers-reduced-motion
  // always display complete, legible visual state.
  const [reachedCount, setReachedCount] = useState(steps.length);

  useGSAP(
    () => {
      if (!containerRef.current || steps.length === 0) return;

      const mm = gsap.matchMedia();

      mm.add(
        {
          isDesktop: '(min-width: 1024px)',
          isMobile: '(max-width: 1023px)',
          reduceMotion: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          const { isDesktop, reduceMotion } = context.conditions;

          if (reduceMotion) {
            setReachedCount(steps.length);
            if (desktopLineRef.current) gsap.set(desktopLineRef.current, { scaleX: 1 });
            if (mobileLineRef.current) gsap.set(mobileLineRef.current, { scaleY: 1 });
            return undefined;
          }

          const activeLine = isDesktop ? desktopLineRef.current : mobileLineRef.current;
          const prop = isDesktop ? 'scaleX' : 'scaleY';

          if (activeLine) {
            gsap.set(activeLine, { [prop]: 0 });
          }

          const tween = activeLine
            ? gsap.to(activeLine, {
                [prop]: 1,
                ease: 'none',
                scrollTrigger: {
                  trigger: containerRef.current,
                  start: isDesktop ? 'top 78%' : 'top 82%',
                  end: isDesktop ? 'bottom 60%' : 'bottom 58%',
                  scrub: isDesktop ? 0.35 : 0.25,
                  onUpdate: (self) => {
                    if (!self.isActive && self.progress === 0) return;
                    const count = Math.min(
                      steps.length,
                      Math.max(1, Math.floor(self.progress * steps.length) + 1)
                    );
                    setReachedCount((prev) => (prev === count ? prev : count));
                  },
                },
              })
            : null;

          return () => {
            tween?.scrollTrigger?.kill();
            tween?.kill();
          };
        }
      );

      return () => mm.revert();
    },
    { scope: containerRef, dependencies: [steps.length] }
  );

  return (
    <div ref={containerRef} data-testid="how-it-works-timeline" className="relative">
      {/* Desktop horizontal connecting track & scroll-drawn progress line */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden lg:block absolute top-5 left-5 right-5 h-[2px] rounded-full bg-[#e2e8f0]"
      >
        <div
          ref={desktopLineRef}
          data-testid="timeline-line-desktop"
          className="h-full w-full origin-left rounded-full bg-[#155eef]"
        />
      </div>

      {/* Mobile / tablet vertical connecting track & scroll-drawn progress line */}
      <div
        aria-hidden="true"
        className="pointer-events-none lg:hidden absolute top-5 bottom-5 left-5 w-[2px] rounded-full bg-[#e2e8f0]"
      >
        <div
          ref={mobileLineRef}
          data-testid="timeline-line-mobile"
          className="h-full w-full origin-top rounded-full bg-[#155eef]"
        />
      </div>

      <ol className="relative grid grid-cols-1 gap-6 lg:grid-cols-4 lg:gap-6">
        {steps.map((step, idx) => {
          const isReached = idx < reachedCount;
          const isCurrent = idx === reachedCount - 1;
          return (
            <li
              key={step.number}
              data-step-reached={isReached ? 'true' : 'false'}
              className="relative pl-14 lg:pl-0"
            >
              {/* Number node sitting on the track */}
              <div className="absolute left-0 top-0 lg:static lg:mb-5">
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border font-mono text-[14px] font-semibold transition-[transform,background-color,border-color,color] duration-[var(--of-dur-base)] ease-[var(--of-ease-out)] ${
                    isCurrent
                      ? 'border-[#155eef] bg-[#155eef] text-white scale-[1.04] shadow-[0_6px_16px_-4px_rgba(21,94,239,0.4)]'
                      : isReached
                        ? 'border-[#155eef] bg-[#eff4ff] text-[#155eef]'
                        : 'border-[#cbd5e1] bg-white text-[#334155]'
                  }`}
                >
                  {step.number}
                </span>
              </div>

              {/* Card body — ALWAYS 100% readable at full contrast */}
              <div
                className={`rounded-[12px] border bg-white p-5 transition-[border-color,box-shadow] duration-[var(--of-dur-base)] ease-[var(--of-ease-out)] ${
                  isCurrent
                    ? 'border-[#155eef]/60 shadow-[0_8px_24px_-12px_rgba(21,94,239,0.22)]'
                    : isReached
                      ? 'border-[#cbd5e1] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                      : 'border-[#e2e8f0]'
                }`}
              >
                <h3 className="of-h3">{step.title}</h3>
                <p className="mt-2 of-small text-[#334155] leading-6">{step.description}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
