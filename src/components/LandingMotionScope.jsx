'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger, useGSAP);

/**
 * Scoped GSAP ScrollTrigger controller for below-the-fold sections on the landing page (/).
 * - Batches all DOM reads before any GSAP writes to avoid forced synchronous layout thrashing.
 * - Never hides or flashes content already inside the initial viewport.
 * - Uses gsap.matchMedia() for lighter motion on mobile and complete no-op on prefers-reduced-motion.
 * - Cleans up all triggers on unmount via useGSAP so navigating back never creates duplicates.
 */
export default function LandingMotionScope({ children }) {
  const rootRef = useRef(null);

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) return;

      const mm = gsap.matchMedia();

      mm.add(
        {
          isDesktop: '(min-width: 768px)',
          isMobile: '(max-width: 767px)',
          reduceMotion: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          const { isMobile, reduceMotion } = context.conditions;
          if (reduceMotion) return undefined;

          const yOffset = isMobile ? 10 : 16;
          const duration = isMobile ? 0.28 : 0.36;
          const stagger = isMobile ? 0.04 : 0.055;
          const foldY = window.innerHeight * 0.94;

          // Read phase first (single layout pass, zero interleaved read/write thrashing)
          const pendingGroups = [];
          for (const group of root.querySelectorAll('[data-reveal-group]')) {
            if (group.getBoundingClientRect().top > foldY) {
              const cards = group.querySelectorAll('[data-reveal-card]');
              if (cards.length) pendingGroups.push({ group, cards });
            }
          }

          const pendingItems = [];
          for (const item of root.querySelectorAll('[data-reveal-item]')) {
            if (item.getBoundingClientRect().top > foldY) {
              pendingItems.push(item);
            }
          }

          // Write phase second
          const triggers = [];

          for (const { group, cards } of pendingGroups) {
            gsap.set(cards, { opacity: 0, y: yOffset });
            triggers.push(
              ScrollTrigger.create({
                trigger: group,
                start: 'top 90%',
                once: true,
                onEnter: () => {
                  gsap.to(cards, {
                    opacity: 1,
                    y: 0,
                    duration,
                    stagger,
                    ease: 'power2.out',
                    clearProps: 'transform,opacity',
                  });
                },
              })
            );
          }

          for (const item of pendingItems) {
            gsap.set(item, { opacity: 0, y: yOffset });
            triggers.push(
              ScrollTrigger.create({
                trigger: item,
                start: 'top 90%',
                once: true,
                onEnter: () => {
                  gsap.to(item, {
                    opacity: 1,
                    y: 0,
                    duration,
                    ease: 'power2.out',
                    clearProps: 'transform,opacity',
                  });
                },
              })
            );
          }

          return () => {
            for (const st of triggers) st.kill();
            gsap.set(root.querySelectorAll('[data-reveal-card], [data-reveal-item]'), {
              clearProps: 'transform,opacity',
            });
          };
        }
      );

      return () => mm.revert();
    },
    { scope: rootRef }
  );

  return <div ref={rootRef}>{children}</div>;
}
