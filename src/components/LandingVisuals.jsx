import {
  Check,
  Clock,
  CornerDownRight,
  Lock,
  Mail,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';

/**
 * Pure server-rendered CSS & inline SVG illustrations for the landing page (/).
 * Zero stock photos, zero heavy PNG screenshots, and all decorative SVG artwork
 * carries aria-hidden="true". Sample values are explicitly marked as Demo/Sample.
 */

export function HeroBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Subtle architectural grid with radial edge fade */}
      <div className="of-hero-grid absolute inset-0" />

      {/* Soft brand gradient glows (pure multi-stop radial gradients — zero filter:blur raster cost) */}
      <div
        className="of-landing-ambient-a absolute -top-36 right-[-4%] h-[540px] w-[540px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(37, 99, 235, 0.14) 0%, rgba(56, 189, 248, 0.08) 38%, rgba(37, 99, 235, 0.02) 62%, rgba(255, 255, 255, 0) 76%)',
        }}
      />
      <div
        className="absolute -bottom-32 left-[-8%] h-[440px] w-[440px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(79, 70, 229, 0.08) 0%, rgba(21, 94, 239, 0.04) 40%, rgba(255, 255, 255, 0) 74%)',
        }}
      />

      {/* Faint radial spotlight behind the product preview column */}
      <div
        className="hidden lg:block absolute top-1/2 right-[6%] -translate-y-1/2 h-[560px] w-[680px] rounded-full"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(21, 94, 239, 0.1) 0%, rgba(56, 189, 248, 0.045) 42%, transparent 74%)',
        }}
      />

      {/* Email-themed background SVG strictly framing the right-hand preview zone (never overlaps hero copy) */}
      <svg
        className="hidden lg:block absolute inset-0 h-full w-full opacity-90"
        viewBox="0 0 1440 720"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="of-hero-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#155EEF" stopOpacity="0.12" />
            <stop offset="50%" stopColor="#155EEF" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.38" />
          </linearGradient>
        </defs>
        {/* Top-right sequence arc feeding into preview */}
        <path
          d="M 670 68 C 745 68, 765 118, 835 118"
          stroke="url(#of-hero-line)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        {/* Far-right outgoing sequence connector */}
        <path
          d="M 1295 148 C 1355 148, 1355 268, 1410 268"
          stroke="url(#of-hero-line)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        {/* Bottom-right reply confirmation arc */}
        <path
          d="M 695 636 C 770 636, 795 588, 865 588"
          stroke="url(#of-hero-line)"
          strokeWidth="1.5"
        />
        {/* Floating minimal mail badge outlines outside left text column */}
        <g opacity="0.72">
          <rect x="626" y="48" width="44" height="32" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
          <path d="M634 58L648 68L662 58" stroke="#155EEF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="668" cy="50" r="4" fill="#155EEF" />
        </g>
        <g opacity="0.72">
          <rect x="650" y="618" width="44" height="32" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
          <path d="M658 628L672 638L686 628" stroke="#059669" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="692" cy="620" r="4" fill="#10B981" />
        </g>
        {/* Status dots along sequence path */}
        <circle cx="752" cy="94" r="3.5" fill="#3B82F6" fillOpacity="0.55" />
        <circle cx="780" cy="612" r="3.5" fill="#10B981" fillOpacity="0.6" />
        <circle cx="1355" cy="208" r="3.5" fill="#38BDF8" fillOpacity="0.6" />
      </svg>
    </div>
  );
}

export function HeroSequenceShowcase() {
  const sampleCampaigns = [
    {
      name: 'Northwind Logistics Intro',
      meta: '3 steps · 2 inboxes · Mon–Fri 09:00–17:00',
      status: 'Running',
      tone: 'green',
      sent: 84,
      replied: 9,
      bounced: 1,
    },
    {
      name: 'Harborline Ops Follow-ups',
      meta: '2 steps · Same-thread Re: headers',
      status: 'Running',
      tone: 'green',
      sent: 62,
      replied: 7,
      bounced: 0,
    },
    {
      name: 'Brightleaf Studio Q2',
      meta: 'Scheduled · Monday 09:00 UTC',
      status: 'Scheduled',
      tone: 'blue',
      sent: 0,
      replied: 0,
      bounced: 0,
    },
  ];

  return (
    <div className="relative">
      {/* Subtle glow halo directly behind the preview window (pure radial gradient, no filter:blur) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[28px]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 48%, rgba(21, 94, 239, 0.13) 0%, rgba(56, 189, 248, 0.06) 44%, transparent 74%)',
        }}
      />

      <div className="relative overflow-hidden rounded-[16px] border border-[#cbd5e1]/90 bg-white shadow-[0_24px_60px_-20px_rgba(15,23,42,0.18),0_4px_14px_-4px_rgba(15,23,42,0.06)]">
        {/* Window Top Chrome */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#cbd5e1]" aria-hidden="true" />
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#cbd5e1]" aria-hidden="true" />
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#cbd5e1]" aria-hidden="true" />
            <span className="ml-1.5 truncate text-[12px] font-semibold text-[#334155]">
              Campaigns
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#c7d7fe] bg-[#eff4ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#155eef]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#155eef]" aria-hidden="true" />
            Demo · Sample
          </span>
        </div>

        {/* Inline SVG Follow-Up Sequence Strip (Email -> Follow-up -> Reply Stopped) */}
        <div className="border-b border-[#e2e8f0] bg-gradient-to-b from-[#fbfdff] to-white px-4 py-4 sm:px-5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#475569]">
            <span>Threaded follow-up sequence</span>
            <span className="font-mono text-[#047857]">Stop-on-reply active</span>
          </div>

          <div className="relative mt-3 grid grid-cols-3 gap-2 sm:gap-3">
            {/* Connecting thread SVG line behind the 3 sequence mini-cards */}
            <svg
              className="pointer-events-none absolute top-1/2 left-4 right-4 -translate-y-1/2 h-4 w-[calc(100%-32px)]"
              viewBox="0 0 400 16"
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <line x1="0" y1="8" x2="200" y2="8" stroke="#93C5FD" strokeWidth="2" strokeDasharray="4 4" />
              <line x1="200" y1="8" x2="400" y2="8" stroke="#34D399" strokeWidth="2" />
              <circle cx="132" cy="8" r="3.5" fill="#155EEF" />
              <circle cx="268" cy="8" r="3.5" fill="#059669" />
            </svg>

            <div className="relative z-10 rounded-[10px] border border-[#dbeafe] bg-white p-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#155eef]">
                  <Send className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                  Email 1
                </span>
                <span className="h-2 w-2 rounded-full bg-[#155eef]" aria-hidden="true" />
              </div>
              <div className="mt-1 truncate text-[11px] text-[#334155]">Mon 09:42 · Sent</div>
            </div>

            <div className="relative z-10 rounded-[10px] border border-[#cbd5e1] bg-white p-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f172a]">
                  <CornerDownRight className="h-3 w-3 text-[#155eef]" strokeWidth={2} aria-hidden="true" />
                  Follow-up
                </span>
                <span className="h-2 w-2 rounded-full bg-[#38bdf8]" aria-hidden="true" />
              </div>
              <div className="mt-1 truncate text-[11px] text-[#334155]">+3d · Re: thread</div>
            </div>

            <div className="relative z-10 rounded-[10px] border border-[#a7f3d0] bg-[#ecfdf5] p-2.5 shadow-[0_2px_8px_rgba(5,150,105,0.08)]">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#065f46]">
                  <MessageSquare className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                  Reply
                </span>
                <span className="h-2 w-2 rounded-full bg-[#059669]" aria-hidden="true" />
              </div>
              <div className="mt-1 truncate text-[11px] font-medium text-[#065f46]">Stopped · Warm</div>
            </div>
          </div>
        </div>

        {/* Sample Campaigns Table */}
        <div className="divide-y divide-[#f1f5f9] px-4 sm:px-5">
          {sampleCampaigns.map((camp) => (
            <div key={camp.name} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-semibold text-[#0f172a]">
                    {camp.name}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      camp.tone === 'green'
                        ? 'bg-[#ecfdf5] text-[#065f46]'
                        : 'bg-[#eff4ff] text-[#155eef]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        camp.tone === 'green' ? 'bg-[#059669]' : 'bg-[#155eef]'
                      }`}
                      aria-hidden="true"
                    />
                    {camp.status}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[12px] text-[#475569]">{camp.meta}</div>
              </div>

              <div className="flex items-center gap-4 text-right tabular-nums">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">Sent</div>
                  <div className="text-[13px] font-bold text-[#0f172a]">{camp.sent}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">Replies</div>
                  <div className="text-[13px] font-bold text-[#047857]">{camp.replied}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">Bounces</div>
                  <div className="text-[13px] font-bold text-[#334155]">{camp.bounced}</div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Status Footer Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5 text-[12px] text-[#475569] sm:px-5">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#334155]">
            <span className="h-2 w-2 rounded-full bg-[#059669]" aria-hidden="true" />
            PostgreSQL delivery journals active
          </span>
          <span className="font-mono text-[11px] text-[#475569]">
            No tracking pixels · RFC 8058
          </span>
        </div>
      </div>
    </div>
  );
}

export function BentoCampaignsVisual() {
  const tiles = [
    { label: 'Sent (sample)', value: '187', tone: 'text-[#0f172a]' },
    { label: 'Replies', value: '20', tone: 'text-[#047857]' },
    { label: 'Bounces', value: '2', tone: 'text-[#be123c]' },
    { label: 'Unsubscribed', value: '2', tone: 'text-[#b45309]' },
  ];

  return (
    <div className="mt-6 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#475569]">
        <span>Sample campaign outcomes</span>
        <span className="rounded-full border border-[#dbeafe] bg-white px-2 py-0.5 text-[#155eef]">
          No vanity open rates
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-[10px] border border-[#e2e8f0] bg-white p-3">
            <div className="text-[11px] font-medium text-[#475569]">{tile.label}</div>
            <div className={`mt-1 font-[family-name:var(--font-heading)] text-[22px] font-bold tabular-nums ${tile.tone}`}>
              {tile.value}
            </div>
          </div>
        ))}
      </div>

      {/* Inline SVG activity sparkline */}
      <div className="mt-4 rounded-[10px] border border-[#e2e8f0] bg-white p-3.5">
        <div className="mb-2 flex items-center justify-between text-[11px] text-[#475569]">
          <span className="font-semibold text-[#0f172a]">Sends vs replies (sample 7-day curve)</span>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#155eef]" aria-hidden="true" />
              Sent
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#059669]" aria-hidden="true" />
              Replies
            </span>
          </div>
        </div>
        <svg viewBox="0 0 420 96" className="h-[92px] w-full" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="of-bento-sent-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#155EEF" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#155EEF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="0" y1="24" x2="420" y2="24" stroke="#F1F5F9" strokeWidth="1" />
          <line x1="0" y1="54" x2="420" y2="54" stroke="#F1F5F9" strokeWidth="1" />
          <line x1="0" y1="84" x2="420" y2="84" stroke="#E2E8F0" strokeWidth="1" />
          <path
            d="M 8 68 C 56 64, 88 44, 140 42 C 192 40, 232 22, 286 24 C 336 26, 376 14, 412 18 L 412 84 L 8 84 Z"
            fill="url(#of-bento-sent-fill)"
          />
          <path
            d="M 8 68 C 56 64, 88 44, 140 42 C 192 40, 232 22, 286 24 C 336 26, 376 14, 412 18"
            stroke="#155EEF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M 8 80 C 66 78, 108 70, 152 69 C 204 68, 250 60, 300 58 C 350 56, 382 52, 412 49"
            stroke="#059669"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="286" cy="24" r="3.5" fill="#155EEF" />
          <circle cx="412" cy="18" r="3.5" fill="#155EEF" />
          <circle cx="412" cy="49" r="3.5" fill="#059669" />
        </svg>
      </div>
    </div>
  );
}

export function BentoFollowUpVisual() {
  return (
    <div className="mt-4 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
      <div className="relative pl-6 space-y-2.5">
        <svg
          className="pointer-events-none absolute top-3 bottom-3 left-2 w-2 h-[calc(100%-24px)]"
          viewBox="0 0 8 90"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line x1="4" y1="0" x2="4" y2="90" stroke="#93C5FD" strokeWidth="2" strokeDasharray="3 3" />
        </svg>
        <div className="relative rounded-[9px] border border-[#e2e8f0] bg-white px-3 py-2 text-[12px]">
          <span className="absolute -left-[21px] top-3 h-2.5 w-2.5 rounded-full bg-[#155eef] ring-2 ring-[#eff4ff]" aria-hidden="true" />
          <div className="font-semibold text-[#0f172a]">
            Step 1 · Quick question for <span className="rounded bg-[#eff4ff] px-1 font-mono text-[11px] text-[#155eef]">{'{{company|your team}}'}</span>
          </div>
        </div>
        <div className="relative rounded-[9px] border border-[#dbeafe] bg-white px-3 py-2 text-[12px]">
          <span className="absolute -left-[21px] top-3 h-2.5 w-2.5 rounded-full bg-[#38bdf8] ring-2 ring-[#e0f2fe]" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#0f172a]">Step 2 · Re: same thread</span>
            <span className="font-mono text-[10px] text-[#155eef]">In-Reply-To ✓</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BentoMailboxVisual() {
  const boxes = [
    { label: 'alex@northwind.test', provider: 'Gmail OAuth2', used: 14, cap: 30, pct: 47 },
    { label: 'ops@northwind.test', provider: 'SMTP / IMAP', used: 9, cap: 20, pct: 45 },
  ];
  return (
    <div className="mt-4 space-y-2.5 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
      {boxes.map((box) => (
        <div key={box.label} className="rounded-[9px] border border-[#e2e8f0] bg-white px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="truncate font-semibold text-[#0f172a]">{box.label}</span>
            <span className="shrink-0 font-mono text-[11px] font-semibold text-[#155eef]">
              {box.used}/{box.cap}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
            <div className="h-full rounded-full bg-[#155eef]" style={{ width: `${box.pct}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function BentoReplySuppressionVisual() {
  const rows = [
    { email: 'maya@harborline.test', tag: 'warm_lead', tone: 'bg-[#ecfdf5] text-[#065f46] border-[#a7f3d0]' },
    { email: 'old-addr@acme.test', tag: 'hard_bounce', tone: 'bg-[#fff1f2] text-[#9f1239] border-[#fecdd3]' },
    { email: 'optout@studio.test', tag: 'unsubscribed', tone: 'bg-[#fffbeb] text-[#92400e] border-[#fde68a]' },
  ];
  return (
    <div className="mt-4 space-y-2 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
      {rows.map((row) => (
        <div key={row.email} className="flex items-center justify-between gap-2 rounded-[9px] border border-[#e2e8f0] bg-white px-3 py-2 text-[12px]">
          <span className="truncate font-medium text-[#0f172a]">{row.email}</span>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold ${row.tone}`}>
            {row.tag}
          </span>
        </div>
      ))}
    </div>
  );
}

export function BentoLeadsVisual() {
  const stats = [
    { label: 'Eligible (Valid)', count: '42', tone: 'text-[#047857]' },
    { label: 'Suppressed skipped', count: '3', tone: 'text-[#b45309]' },
    { label: 'Duplicates merged', count: '5', tone: 'text-[#155eef]' },
  ];
  return (
    <div className="mt-4 grid grid-cols-3 gap-2 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
      {stats.map((item) => (
        <div key={item.label} className="rounded-[9px] border border-[#e2e8f0] bg-white p-2.5">
          <div className={`font-[family-name:var(--font-heading)] text-[18px] font-bold tabular-nums ${item.tone}`}>
            {item.count}
          </div>
          <div className="mt-0.5 text-[11px] leading-4 text-[#475569]">{item.label}</div>
        </div>
      ))}
    </div>
  );
}

/* Dark-surface visuals for the Navy Feature Deep-Dive band */

export function DeepDiveSequenceVisual() {
  return (
    <div className="relative overflow-hidden rounded-[16px] border border-white/12 bg-[#111a2e]/90 p-5 sm:p-6 shadow-[0_24px_48px_-20px_rgba(0,0,0,0.6)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5 text-[12px]">
        <span className="font-semibold text-white">Threaded sequence composer</span>
        <span className="rounded-full border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-2.5 py-0.5 font-mono text-[11px] text-[#7dd3fc]">
          Sample · RFC 5322 headers
        </span>
      </div>

      <div className="relative mt-5 pl-7 space-y-4">
        <svg
          className="pointer-events-none absolute top-4 bottom-4 left-2.5 w-3 h-[calc(100%-32px)]"
          viewBox="0 0 12 180"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line x1="6" y1="0" x2="6" y2="180" stroke="#3B82F6" strokeOpacity="0.45" strokeWidth="2" strokeDasharray="4 4" />
        </svg>

        <div className="relative rounded-[12px] border border-white/10 bg-[#0b1220]/90 p-4">
          <span className="absolute -left-[25px] top-4 h-3 w-3 rounded-full bg-[#3b82f6] ring-4 ring-[#155eef]/25" aria-hidden="true" />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="font-semibold text-white">Email 1 · Initial outreach</span>
            <span className="font-mono text-[11px] text-[#93c5fd]">Message-ID: &lt;det-01@domain&gt;</span>
          </div>
          <p className="mt-2 text-[13px] leading-6 text-[#cbd5e1]">
            <span className="rounded bg-[#1d4ed8]/30 px-1.5 py-0.5 font-mono text-[12px] text-[#bfdbfe]">{'{Hi|Hello}'}</span>{' '}
            <span className="rounded bg-[#1d4ed8]/30 px-1.5 py-0.5 font-mono text-[12px] text-[#bfdbfe]">{'{{first_name|there}}'}</span>,
            quick note on how your team handles outbound follow-ups.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[12px] font-mono text-[#94a3b8]">
          <Clock className="h-3.5 w-3.5 text-[#38bdf8]" strokeWidth={1.75} aria-hidden="true" />
          <span>Wait 2–3 business days · Same assigned mailbox</span>
        </div>

        <div className="relative rounded-[12px] border border-[#3b82f6]/35 bg-[#15223d]/85 p-4">
          <span className="absolute -left-[25px] top-4 h-3 w-3 rounded-full bg-[#38bdf8] ring-4 ring-[#38bdf8]/20" aria-hidden="true" />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <CornerDownRight className="h-3.5 w-3.5 text-[#38bdf8]" strokeWidth={2} aria-hidden="true" />
              Follow-up 1 · Re: Initial outreach
            </span>
            <span className="font-mono text-[11px] text-[#7dd3fc]">In-Reply-To + References</span>
          </div>
          <p className="mt-2 text-[13px] leading-6 text-[#cbd5e1]">
            Circling back in the same thread in case Monday&apos;s note slipped past.
          </p>
        </div>
      </div>
    </div>
  );
}

export function DeepDiveReplyVisual() {
  const routes = [
    {
      title: 'Human reply detected',
      detail: 'Stops follow-ups immediately → logs warm_lead',
      badge: 'Stopped',
      dot: 'bg-[#34d399]',
      badgeCls: 'border-[#34d399]/30 bg-[#059669]/20 text-[#6ee7b7]',
    },
    {
      title: 'Out-of-office auto-reply',
      detail: 'Delays next step automatically instead of stopping',
      badge: 'Delayed +3d',
      dot: 'bg-[#fbbf24]',
      badgeCls: 'border-[#fbbf24]/30 bg-[#d97706]/20 text-[#fcd34d]',
    },
    {
      title: 'Hard bounce (550 5.1.1)',
      detail: 'Marks lead Invalid → adds to Global Suppression',
      badge: 'Suppressed',
      dot: 'bg-[#fb7185]',
      badgeCls: 'border-[#fb7185]/30 bg-[#e11d48]/20 text-[#fda4af]',
    },
    {
      title: 'Soft bounce / policy 5xx',
      detail: 'Pauses lead without false suppression; safe retry available',
      badge: 'Paused safely',
      dot: 'bg-[#94a3b8]',
      badgeCls: 'border-white/15 bg-white/5 text-[#cbd5e1]',
    },
  ];

  return (
    <div className="relative overflow-hidden rounded-[16px] border border-white/12 bg-[#111a2e]/90 p-5 sm:p-6 shadow-[0_24px_48px_-20px_rgba(0,0,0,0.6)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5 text-[12px]">
        <span className="font-semibold text-white">Inbound IMAP &amp; Gmail classification</span>
        <span className="font-mono text-[11px] text-[#94a3b8]">Sample rules</span>
      </div>

      <div className="mt-4 space-y-3">
        {routes.map((route) => (
          <div
            key={route.title}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-white/10 bg-[#0b1220]/85 px-4 py-3"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${route.dot}`} aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-white">{route.title}</div>
                <div className="text-[12px] text-[#94a3b8]">{route.detail}</div>
              </div>
            </div>
            <span className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${route.badgeCls}`}>
              {route.badge}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DeepDiveMailboxVisual() {
  const inboxes = [
    { email: 'alex@northwind-sample.test', type: 'Gmail OAuth2', sent: 14, cap: 30, ramp: 'Ramp day 4', pct: 47 },
    { email: 'maya@northwind-sample.test', type: 'SMTP / IMAP', sent: 11, cap: 20, ramp: 'Ramp day 3', pct: 55 },
    { email: 'team@harborline-sample.test', type: 'SMTP / IMAP', sent: 18, cap: 30, ramp: 'Steady cap', pct: 60 },
  ];

  return (
    <div className="relative overflow-hidden rounded-[16px] border border-white/12 bg-[#111a2e]/90 p-5 sm:p-6 shadow-[0_24px_48px_-20px_rgba(0,0,0,0.6)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5 text-[12px]">
        <span className="font-semibold text-white">Round-robin mailbox pool</span>
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#6ee7b7]">
          <Lock className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
          AES-256-GCM at rest
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {inboxes.map((box) => (
          <div key={box.email} className="rounded-[12px] border border-white/10 bg-[#0b1220]/85 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <div className="flex items-center gap-2 min-w-0">
                <Mail className="h-4 w-4 shrink-0 text-[#60a5fa]" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate font-semibold text-white">{box.email}</span>
              </div>
              <span className="font-mono text-[12px] font-semibold text-[#93c5fd]">
                {box.sent} / {box.cap} today
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2563eb] to-[#38bdf8]"
                style={{ width: `${box.pct}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-[#94a3b8]">
              <span>{box.type}</span>
              <span>{box.ramp} · Randomized pacing</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DeliverabilityDiagramVisual() {
  const checks = [
    { label: 'SPF + DKIM + DMARC', note: 'Domain DNS auth check' },
    { label: 'RFC 8058 One-Click', note: 'Signed HTTPS unsubscribe' },
    { label: 'No pixels or redirects', note: 'Clean plain-text & HTML' },
    { label: 'PG delivery journals', note: 'Zero blind resends' },
  ];

  return (
    <div className="relative overflow-hidden rounded-[16px] border border-[#1e293b] bg-[#0b1220] p-5 sm:p-6 text-white shadow-[0_20px_44px_-16px_rgba(15,23,42,0.3)]">
      <div className="of-dark-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 right-[-10%] h-64 w-64 rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(37, 99, 235, 0.24) 0%, rgba(37, 99, 235, 0.06) 45%, transparent 72%)',
        }}
      />

      <div className="relative z-10 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#93c5fd]">
            <ShieldCheck className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Deliverability pipeline
          </span>
          <span className="font-mono text-[11px] text-[#94a3b8]">Direct delivery</span>
        </div>

        {/* Clean SVG flow diagram */}
        <svg viewBox="0 0 380 74" className="w-full h-auto" fill="none" aria-hidden="true">
          <line x1="68" y1="36" x2="178" y2="36" stroke="#3B82F6" strokeWidth="1.75" strokeDasharray="4 4" />
          <line x1="202" y1="36" x2="312" y2="36" stroke="#34D399" strokeWidth="1.75" />

          <rect x="4" y="14" width="92" height="44" rx="10" fill="#111A2E" stroke="#334155" />
          <text x="50" y="33" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">Mailbox</text>
          <text x="50" y="48" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">SMTP / Gmail</text>

          <rect x="136" y="14" width="108" height="44" rx="10" fill="#172554" stroke="#3B82F6" />
          <text x="190" y="33" textAnchor="middle" fill="#DBEAFE" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">Auth &amp; Rails</text>
          <text x="190" y="48" textAnchor="middle" fill="#93C5FD" fontSize="9.5" fontFamily="monospace">SPF·DKIM·DMARC</text>

          <rect x="284" y="14" width="92" height="44" rx="10" fill="#064E3B" stroke="#34D399" />
          <text x="330" y="33" textAnchor="middle" fill="#ECFDF5" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">Inbox</text>
          <text x="330" y="48" textAnchor="middle" fill="#6EE7B7" fontSize="9.5" fontFamily="monospace">Clean thread</text>

          <circle cx="116" cy="36" r="3" fill="#60A5FA" />
          <circle cx="264" cy="36" r="3" fill="#34D399" />
        </svg>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {checks.map((item) => (
            <div key={item.label} className="flex items-start gap-2.5 rounded-[10px] border border-white/10 bg-white/[0.04] px-3 py-2.5">
              <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#059669]/25 text-[#34d399]">
                <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-white">{item.label}</div>
                <div className="text-[11px] text-[#94a3b8]">{item.note}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
