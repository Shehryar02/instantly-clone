'use client';

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import {
  CheckCircle2,
  Clock,
  CornerDownRight,
  MessageSquare,
  Pause,
  Play,
  Send,
  ShieldCheck,
} from 'lucide-react';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const STORY_STAGES = [
  {
    id: 'email-sent',
    stepLabel: '01',
    shortLabel: 'Email sent',
    detail: 'Step 1 dispatched from alex@northwind-sample.test with a durable PostgreSQL Message-ID.',
    statusText: 'Step 1 sent · Mailbox 14/30 today',
    statusTone: 'blue',
    nextAction: 'Waiting 3 business days',
    suppressionStatus: 'Not suppressed',
    icon: Send,
  },
  {
    id: 'waiting',
    stepLabel: '02',
    shortLabel: 'Waiting',
    detail: 'Paced 3-day delay inside the America/New_York business window (09:00–17:00).',
    statusText: 'Waiting · Scheduled Thu 10:15 AM',
    statusTone: 'slate',
    nextAction: 'Step 2 queued in same thread',
    suppressionStatus: 'Not suppressed',
    icon: Clock,
  },
  {
    id: 'followup-sent',
    stepLabel: '03',
    shortLabel: 'Follow-up sent in same thread',
    detail: 'Step 2 sent from the same mailbox with Re: subject plus In-Reply-To and References headers.',
    statusText: 'Step 2 sent · Threaded reply',
    statusTone: 'blue',
    nextAction: 'Step 3 scheduled in 4 days',
    suppressionStatus: 'Not suppressed',
    icon: CornerDownRight,
  },
  {
    id: 'reply-received',
    stepLabel: '04',
    shortLabel: 'Reply received',
    detail: 'Background IMAP/Gmail polling matched a human reply in the active thread.',
    statusText: 'Human reply detected',
    statusTone: 'green',
    nextAction: 'Stopping remaining follow-ups',
    suppressionStatus: 'Classifying as warm_lead',
    icon: MessageSquare,
  },
  {
    id: 'stopped-warm',
    stepLabel: '05',
    shortLabel: 'Follow-ups stopped, lead marked warm',
    detail: 'Step 3 cancelled automatically and maya.chen@harborline-sample.test added to Global Suppression as warm_lead.',
    statusText: 'Sequence stopped · Warm lead',
    statusTone: 'green',
    nextAction: 'Step 3 cancelled automatically',
    suppressionStatus: 'Global suppression: warm_lead',
    icon: ShieldCheck,
  },
];

const STAGE_HOLD_SECONDS = 2.6;

function badgeClasses(tone) {
  if (tone === 'green') return 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]';
  if (tone === 'blue') return 'border-[#c7d7fe] bg-[#eff4ff] text-[#155eef]';
  return 'border-[#cbd5e1] bg-[#f8fafc] text-[#334155]';
}

export default function LandingProductPreview() {
  const containerRef = useRef(null);
  const progressBarRef = useRef(null);
  const timelineRef = useRef(null);
  const inViewRef = useRef(false);
  const userPausedRef = useRef(false);
  const reducedMotionRef = useRef(false);

  // Default to Stage 5 (finished story) so SSR / JS-disabled / prefers-reduced-motion
  // all render the full completed sequence with zero layout shift.
  const [activeIndex, setActiveIndex] = useState(STORY_STAGES.length - 1);
  const [userPaused, setUserPaused] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const syncPlayback = () => {
    const tl = timelineRef.current;
    if (!tl) return;
    const shouldPlay =
      !reducedMotionRef.current &&
      !userPausedRef.current &&
      inViewRef.current &&
      (typeof document === 'undefined' || !document.hidden);
    if (shouldPlay) tl.play();
    else tl.pause();
  };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add(
        {
          isDesktop: '(min-width: 768px)',
          isMobile: '(max-width: 767px)',
          reduceMotion: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          const { reduceMotion, isMobile } = context.conditions;
          reducedMotionRef.current = Boolean(reduceMotion);
          setReducedMotion(Boolean(reduceMotion));

          if (reduceMotion) {
            setActiveIndex(STORY_STAGES.length - 1);
            if (progressBarRef.current) {
              gsap.set(progressBarRef.current, { scaleX: 1 });
            }
            return undefined;
          }

          const tl = gsap.timeline({
            repeat: -1,
            paused: true,
          });

          STORY_STAGES.forEach((_, idx) => {
            const label = `stage-${idx}`;
            tl.addLabel(label);
            tl.call(() => setActiveIndex(idx));
            if (progressBarRef.current) {
              tl.fromTo(
                progressBarRef.current,
                { scaleX: idx / STORY_STAGES.length },
                {
                  scaleX: (idx + 1) / STORY_STAGES.length,
                  duration: idx === STORY_STAGES.length - 1 ? STAGE_HOLD_SECONDS + 0.8 : STAGE_HOLD_SECONDS,
                  ease: 'none',
                }
              );
            } else {
              tl.to({}, { duration: STAGE_HOLD_SECONDS });
            }
          });

          timelineRef.current = tl;

          // Subtle gentle entrance of stage cards inside the thread on active change is driven by CSS
          // transforms (lighter distance on mobile).
          if (containerRef.current) {
            containerRef.current.dataset.motionScale = isMobile ? 'mobile' : 'desktop';
          }

          const trigger = ScrollTrigger.create({
            trigger: containerRef.current,
            start: 'top 85%',
            end: 'bottom 15%',
            onEnter: () => {
              inViewRef.current = true;
              setIsInView(true);
              if (tl.totalTime() === 0) tl.seek('stage-0', false);
              syncPlayback();
            },
            onEnterBack: () => {
              inViewRef.current = true;
              setIsInView(true);
              syncPlayback();
            },
            onLeave: () => {
              inViewRef.current = false;
              setIsInView(false);
              syncPlayback();
            },
            onLeaveBack: () => {
              inViewRef.current = false;
              setIsInView(false);
              syncPlayback();
            },
          });

          return () => {
            trigger.kill();
            tl.kill();
            timelineRef.current = null;
          };
        }
      );

      return () => mm.revert();
    },
    { scope: containerRef }
  );

  useEffect(() => {
    const onVisibility = () => syncPlayback();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const handleTogglePlay = () => {
    if (reducedMotionRef.current) return;
    const nextPaused = !userPausedRef.current;
    userPausedRef.current = nextPaused;
    setUserPaused(nextPaused);
    syncPlayback();
  };

  const handleSelectStage = (idx) => {
    setActiveIndex(idx);
    if (reducedMotionRef.current) return;
    const tl = timelineRef.current;
    if (tl) {
      tl.seek(`stage-${idx}`, false);
      if (progressBarRef.current) {
        gsap.set(progressBarRef.current, { scaleX: (idx + 1) / STORY_STAGES.length });
      }
      if (!userPausedRef.current && inViewRef.current) {
        tl.play();
      }
    }
  };

  const activeStage = STORY_STAGES[activeIndex] || STORY_STAGES[STORY_STAGES.length - 1];
  const isPlaying = !reducedMotion && !userPaused && isInView;

  return (
    <div
      ref={containerRef}
      data-testid="landing-story-demo"
      data-stage={activeStage.id}
      data-playing={isPlaying ? 'true' : 'false'}
      className="overflow-hidden rounded-[16px] border border-[#cbd5e1]/90 bg-white shadow-[var(--of-shadow-md)]"
    >
      {/* Top Demo Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center rounded-full border border-[#c7d7fe] bg-[#eff4ff] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#155eef]">
            Demo
          </span>
          <span className="text-[14px] font-semibold text-[#0f172a]">
            Automated thread lifecycle
          </span>
          <span className="hidden sm:inline text-[13px] text-[#475569]">
            · Sample data only
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {reducedMotion ? (
            <span className="text-[12px] font-medium text-[#475569]">
              Static view (reduced motion)
            </span>
          ) : (
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-pressed={userPaused}
              aria-label={userPaused ? 'Play demo sequence' : 'Pause demo sequence'}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[#cbd5e1] bg-white px-4 text-[13px] font-semibold text-[#0f172a] hover:bg-[#f1f5f9] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2 transition-[transform,opacity] duration-[var(--of-dur-fast)] ease-[var(--of-ease-out)] active:scale-[0.985]"
            >
              {userPaused ? (
                <>
                  <Play className="h-3.5 w-3.5 text-[#155eef]" strokeWidth={2} aria-hidden="true" />
                  Play
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5 text-[#155eef]" strokeWidth={2} aria-hidden="true" />
                  Pause
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Progress Hairline (transform: scaleX only) */}
      <div className="h-[3px] w-full bg-[#e2e8f0]" aria-hidden="true">
        <div
          ref={progressBarRef}
          className="h-full w-full origin-left bg-[#155eef]"
          style={{ transform: `scaleX(${(activeIndex + 1) / STORY_STAGES.length})` }}
        />
      </div>

      {/* Main Split Story Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: 5-Stage Story Rail */}
        <div className="border-b border-[#e2e8f0] bg-[#fcfdff] p-4 sm:p-6 lg:col-span-5 lg:border-b-0 lg:border-r">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-[#475569]">
            Sequence stages
          </p>
          <ol className="mt-4 space-y-2" aria-label="Outreach sequence stages">
            {STORY_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const isCurrent = idx === activeIndex;
              const isReached = idx <= activeIndex;
              return (
                <li key={stage.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectStage(idx)}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`w-full rounded-[12px] border px-3.5 py-3 text-left transition-[transform,opacity] duration-[var(--of-dur-base)] ease-[var(--of-ease-out)] focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2 ${
                      isCurrent
                        ? 'border-[#155eef] bg-[#eff4ff]/70 shadow-[0_1px_3px_rgba(21,94,239,0.12)]'
                        : isReached
                          ? 'border-[#e2e8f0] bg-white hover:border-[#cbd5e1]'
                          : 'border-transparent bg-transparent hover:bg-[#f8fafc]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-[12px] font-semibold transition-colors ${
                          isCurrent
                            ? 'border-[#155eef] bg-[#155eef] text-white'
                            : isReached
                              ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]'
                              : 'border-[#cbd5e1] bg-white text-[#475569]'
                        }`}
                      >
                        {isReached && !isCurrent ? (
                          <CheckCircle2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-semibold leading-5 text-[#0f172a]">
                            {stage.shortLabel}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-[#475569]">
                            {stage.stepLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] leading-5 text-[#334155]">
                          {stage.detail}
                        </p>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Right: Live Thread & Real-Time Engine Status (all items in DOM for zero CLS + no-JS readability) */}
        <div className="flex flex-col justify-between p-4 sm:p-6 lg:col-span-7">
          <div className="space-y-4">
            {/* Lead & Thread Metadata Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#0f172a]">
                  Maya Chen · Harborline Ops
                </div>
                <div className="text-[12px] text-[#475569] [overflow-wrap:anywhere]">
                  maya.chen@harborline-sample.test · Sender: alex@northwind-sample.test
                </div>
              </div>
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[12px] font-semibold ${badgeClasses(activeStage.statusTone)}`}
              >
                {activeStage.statusText}
              </span>
            </div>

            {/* Thread Timeline Items (opacity + transform transitions only; never collapses height) */}
            <div className="space-y-3" aria-live="polite">
              {/* Stage 1: Initial Email Sent */}
              <article
                className={`rounded-[10px] border p-4 transition-[transform,opacity] duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
                  activeIndex === 0
                    ? 'border-[#155eef] bg-white opacity-100 translate-y-0'
                    : 'border-[#e2e8f0] bg-white opacity-100 translate-y-0'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[#0f172a]">
                    Step 1 · Quick question for Harborline Ops
                  </span>
                  <span className="font-mono text-[#475569]">Mon 09:42 AM · No tracking pixels</span>
                </div>
                <p className="mt-2 text-[14px] leading-6 text-[#334155]">
                  Hi Maya, noticed Harborline Ops opened two new regional freight lanes this quarter. Would a quick look at dispatch routing save your team time?
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-[#475569]">
                  <span>Signed one-click Unsubscribe</span>
                  <span>·</span>
                  <span>100 Main St, Austin, TX</span>
                </div>
              </article>

              {/* Stage 2: Waiting Delay */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed px-4 py-2.5 text-[13px] transition-[transform,opacity] duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
                  activeIndex >= 1
                    ? activeIndex === 1
                      ? 'border-[#155eef] bg-[#eff4ff]/50 text-[#0f172a] opacity-100 translate-y-0'
                      : 'border-[#cbd5e1] bg-[#f8fafc] text-[#1e293b] opacity-100 translate-y-0'
                    : 'border-[#cbd5e1] bg-[#f8fafc] text-[#1e293b] opacity-80 translate-y-[2px]'
                }`}
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <Clock className="h-4 w-4 shrink-0 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
                  Waiting 3 business days · Respects America/New_York sending window
                </span>
                <span className="font-mono text-[12px] text-[#334155]">
                  {activeIndex >= 2 ? 'Elapsed' : activeIndex === 1 ? 'Active wait' : 'Upcoming'}
                </span>
              </div>

              {/* Stage 3: Same-Thread Follow-Up */}
              <article
                className={`rounded-[10px] border p-4 transition-[transform,opacity] duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
                  activeIndex >= 2
                    ? activeIndex === 2
                      ? 'border-[#155eef] bg-white opacity-100 translate-y-0'
                      : 'border-[#e2e8f0] bg-white opacity-100 translate-y-0'
                    : 'border-[#e2e8f0] bg-[#fcfdff] opacity-80 translate-y-[2px]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f172a]">
                    <CornerDownRight className="h-3.5 w-3.5 text-[#155eef]" strokeWidth={2} aria-hidden="true" />
                    Step 2 · Re: Quick question for Harborline Ops
                  </span>
                  <span className="font-mono text-[#334155]">Thu 10:15 AM · In-Reply-To matched</span>
                </div>
                <p className="mt-2 text-[14px] leading-6 text-[#1e293b]">
                  Hi Maya — circling back in the same thread in case my note from Monday got buried. Happy to send a two-minute summary if useful.
                </p>
              </article>

              {/* Stage 4: Reply Received */}
              <article
                className={`rounded-[10px] border p-4 transition-[transform,opacity] duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
                  activeIndex >= 3
                    ? activeIndex === 3
                      ? 'border-[#047857] bg-[#ecfdf5]/70 opacity-100 translate-y-0'
                      : 'border-[#a7f3d0] bg-[#ecfdf5]/50 opacity-100 translate-y-0'
                    : 'border-[#e2e8f0] bg-[#fcfdff] opacity-80 translate-y-[2px]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#065f46]">
                    <MessageSquare className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                    Reply from Maya Chen
                  </span>
                  <span className="font-mono text-[#065f46]">Thu 11:04 AM · IMAP poll match</span>
                </div>
                <p className="mt-2 text-[14px] leading-6 text-[#0f172a]">
                  &ldquo;Thanks Alex — Thursday afternoon works for a quick 15-minute call.&rdquo;
                </p>
              </article>

              {/* Stage 5: Follow-ups Stopped, Lead Marked Warm */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-4 py-3.5 transition-[transform,opacity] duration-[var(--of-dur-overlay)] ease-[var(--of-ease-out)] ${
                  activeIndex >= 4
                    ? 'border-[#047857] bg-[#0b1220] text-white opacity-100 translate-y-0'
                    : 'border-[#cbd5e1] bg-[#f8fafc] text-[#0f172a] opacity-80 translate-y-[2px]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <ShieldCheck
                    className={`mt-0.5 h-4 w-4 shrink-0 ${activeIndex >= 4 ? 'text-[#34d399]' : 'text-[#334155]'}`}
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <div className="text-[13px] leading-5">
                    <span className="font-semibold">Follow-ups stopped · Lead marked warm.</span>{' '}
                    <span className={activeIndex >= 4 ? 'text-[#cbd5e1]' : 'text-[#334155]'}>
                      Step 3 cancelled and address saved to global suppression (warm_lead).
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Engine State Summary */}
          <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-[#e2e8f0] pt-4 text-[13px] sm:grid-cols-2">
            <div className="rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                Scheduler state
              </dt>
              <dd className="mt-0.5 font-semibold text-[#0f172a]">{activeStage.nextAction}</dd>
            </div>
            <div className="rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                Global suppression
              </dt>
              <dd className="mt-0.5 font-semibold text-[#0f172a]">{activeStage.suppressionStatus}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
