'use client';

import { useState } from 'react';
import Image from 'next/image';

const TABS = [
  {
    id: 'campaigns',
    label: 'Campaigns',
    caption: 'Track active, scheduled, and paused sequences with real counts for sends, replies, bounces, and unsubscribes.',
    image: '/images/screenshots/outreachflow-campaigns-dashboard.png',
    alt: 'OutreachFlow Campaigns view showing sample outbound campaigns, statuses, sent counts, reply rates, bounces, and unsubscribes',
  },
  {
    id: 'leads',
    label: 'Leads',
    caption: 'Import CSV or Excel lists, deduplicate addresses automatically, and filter enrollments by list name or verification status.',
    image: '/images/screenshots/outreachflow-leads-import-deduplication.png',
    alt: 'OutreachFlow Leads view showing sample imported contacts, company names, lists, and verification status badges',
  },
  {
    id: 'inboxes',
    label: 'Inboxes',
    caption: 'Connect SMTP/IMAP or Gmail OAuth2 mailboxes with AES-256-GCM encrypted credentials, hourly caps, and gradual daily ramps.',
    image: '/images/screenshots/outreachflow-inbox-rotation-limits.png',
    alt: 'OutreachFlow Inboxes view showing sample Gmail OAuth2 and SMTP/IMAP sender accounts with daily cap progress bars and connection tests',
  },
  {
    id: 'suppression',
    label: 'Suppression',
    caption: 'Maintain one global suppression list for warm replies, hard bounces, unsubscribes, negative replies, and manual blocks.',
    image: '/images/screenshots/outreachflow-reply-suppression-list.png',
    alt: 'OutreachFlow Suppression view showing sample globally suppressed email addresses filtered by warm lead, bounce, unsubscribe, and manual reasons',
  },
];

export default function LandingProductPreview() {
  const [activeId, setActiveId] = useState('campaigns');
  const activeTab = TABS.find((t) => t.id === activeId) || TABS[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Workspace views"
          className="inline-flex flex-wrap gap-1 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-1"
        >
          {TABS.map((tab) => {
            const selected = tab.id === activeId;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`preview-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`preview-panel-${tab.id}`}
                onClick={() => setActiveId(tab.id)}
                className={`min-h-[38px] rounded-[6px] px-4 text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-1 ${
                  selected
                    ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                    : 'text-[#475569] hover:text-[#0f172a]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <p className="of-small">Illustrative screenshots with sample data</p>
      </div>

      <div
        role="tabpanel"
        id={`preview-panel-${activeTab.id}`}
        aria-labelledby={`preview-tab-${activeTab.id}`}
        className="of-media-frame"
      >
        <Image
          src={activeTab.image}
          alt={activeTab.alt}
          width={1200}
          height={740}
          sizes="(max-width: 1200px) 100vw, 1200px"
          className="block h-auto w-full"
        />
      </div>

      <p className="of-small max-w-2xl">{activeTab.caption}</p>
    </div>
  );
}
