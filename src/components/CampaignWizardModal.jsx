'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Users,
  Mail,
  CalendarClock,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Plus,
  Trash2,
  Eye,
  Send,
  AlertCircle,
  Search,
  Play,
  Save,
  Check,
} from 'lucide-react';

const WIZARD_STEPS = [
  { id: 1, title: 'Target Leads', icon: Users },
  { id: 2, title: 'Emails & Follow-ups', icon: Mail },
  { id: 3, title: 'Schedule & Senders', icon: CalendarClock },
  { id: 4, title: 'Review & Launch', icon: CheckCircle2 },
];

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Singapore',
  'Australia/Sydney',
];

function buildInitialDraft(existingCampaign, existingSteps, inboxes) {
  const activeInboxIds = inboxes.filter((i) => i.status === 'active').map((i) => i.id);

  if (existingCampaign) {
    return {
      campaign: {
        ...existingCampaign,
        inbox_ids_json: existingCampaign.inbox_ids_json || [],
        sending_days_json: existingCampaign.sending_days_json || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      },
      steps:
        existingSteps && existingSteps.length > 0
          ? existingSteps
          : [
              {
                step_number: 1,
                delay_days_min: 0,
                delay_days_max: 0,
                subject: '',
                body: '',
                variants_json: [],
              },
            ],
    };
  }

  return {
    campaign: {
      name: '',
      status: 'draft',
      inbox_ids_json: activeInboxIds, // Auto-select active inboxes to prevent launch friction
      per_inbox_daily_cap: 30,
      rotation_rule: 'round_robin',
      timezone: 'America/New_York',
      timezone_mode: 'fixed',
      sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      window_start: '09:00',
      window_end: '17:00',
      daily_limit: 50,
      min_delay_sec: 120,
      max_delay_sec: 540,
      stop_on_reply: true,
      stop_on_bounce: true,
      stop_on_unsubscribe: true,
      bounce_threshold_pct: 4,
      physical_address: '',
      unsubscribe_text: 'Unsubscribe',
      include_unsubscribe_footer: false,
    },
    steps: [
      {
        step_number: 1,
        delay_days_min: 0,
        delay_days_max: 0,
        subject: 'Quick question for {{company|your team}}',
        body: '{Hi|Hello|Hey} {{first_name|there}},\n\nNoticed {{company|your team}} is growing—would love to connect.\n\nBest,',
        variants_json: [],
      },
    ],
  };
}

export default function CampaignWizardModal({
  isOpen,
  onClose,
  editingCampaignId = null,
  onCompleted,
  onNotify,
}) {
  const [wizardStep, setWizardStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [inboxes, setInboxes] = useState([]);
  const [sheetLeads, setSheetLeads] = useState([]);
  const [existingEnrolledCount, setExistingEnrolledCount] = useState(0);

  const [draft, setDraft] = useState(null);
  const [steps, setSteps] = useState([]);

  // Step 1: Lead targeting state
  const [targetMode, setTargetMode] = useState('all'); // 'all' | 'list' | 'manual'
  const [selectedLists, setSelectedLists] = useState(() => new Set());
  const [selectedLeadIds, setSelectedLeadIds] = useState(() => new Set());
  const [allowRisky, setAllowRisky] = useState(false);
  const [leadSearch, setLeadSearch] = useState('');

  // Step 2: Preview & test send state
  const [previewStepNum, setPreviewStepNum] = useState(1);
  const [previewLeadId, setPreviewLeadId] = useState('');
  const [previewResult, setPreviewResult] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [testInboxId, setTestInboxId] = useState('');
  const [testSending, setTestSending] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setWizardStep(1);
      setPreviewResult(null);
      try {
        const [inbRes, leadsRes] = await Promise.all([fetch('/api/inboxes'), fetch('/api/leads')]);
        const [inbData, leadsData] = await Promise.all([inbRes.json(), leadsRes.json()]);
        const loadedInboxes = inbData.inboxes || [];
        const loadedLeads = leadsData.leads || [];

        let existingCamp = null;
        let existingSteps = [];
        let enrolledCount = 0;

        if (editingCampaignId) {
          const [campRes, clRes] = await Promise.all([
            fetch(`/api/campaigns/${editingCampaignId}`),
            fetch(`/api/campaigns/${editingCampaignId}/leads`),
          ]);
          const [campData, clData] = await Promise.all([campRes.json(), clRes.json()]);
          if (campRes.ok) {
            existingCamp = campData.campaign;
            existingSteps = campData.steps || [];
            enrolledCount = (clData.campaign_leads || []).length;
          }
        }

        if (cancelled) return;
        setInboxes(loadedInboxes);
        setSheetLeads(loadedLeads);
        setExistingEnrolledCount(enrolledCount);

        const initial = buildInitialDraft(existingCamp, existingSteps, loadedInboxes);
        setDraft(initial.campaign);
        setSteps(initial.steps);
        setPreviewStepNum(1);

        // Restore targeting hints if editing
        if (existingCamp?.lead_filter_json?.list_names?.length) {
          setTargetMode('list');
          setSelectedLists(new Set(existingCamp.lead_filter_json.list_names));
        } else {
          setTargetMode('all');
          setSelectedLists(new Set());
        }
        setSelectedLeadIds(new Set());
      } catch (err) {
        onNotify?.('err', err instanceof Error ? err.message : 'Failed to load wizard data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, editingCampaignId, onNotify]);

  const availableLists = useMemo(() => {
    const counts = new Map();
    for (const l of sheetLeads) {
      if (l.list_name) {
        counts.set(l.list_name, (counts.get(l.list_name) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [sheetLeads]);

  const eligibleLeadsPreview = useMemo(() => {
    const allowed = new Set(allowRisky ? ['valid', 'risky'] : ['valid']);
    return sheetLeads.filter((l) => {
      if (!l.email) return false;
      if (!allowed.has(String(l.verification || '').toLowerCase())) return false;
      if (targetMode === 'list' && selectedLists.size > 0) {
        return selectedLists.has(l.list_name);
      }
      if (targetMode === 'manual') {
        return selectedLeadIds.has(l.id);
      }
      return true;
    });
  }, [sheetLeads, allowRisky, targetMode, selectedLists, selectedLeadIds]);

  const filteredManualLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return sheetLeads.filter((l) => {
      if (!q) return true;
      return (
        String(l.name || '').toLowerCase().includes(q) ||
        String(l.business || '').toLowerCase().includes(q) ||
        String(l.email || '').toLowerCase().includes(q) ||
        String(l.list_name || '').toLowerCase().includes(q)
      );
    });
  }, [sheetLeads, leadSearch]);

  if (!isOpen) return null;

  const toggleList = (listName) => {
    setSelectedLists((prev) => {
      const next = new Set(prev);
      if (next.has(listName)) next.delete(listName);
      else next.add(listName);
      return next;
    });
  };

  const toggleLeadId = (id) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDay = (day) => {
    setDraft((prev) => {
      const next = new Set(prev.sending_days_json || []);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return { ...prev, sending_days_json: Array.from(next) };
    });
  };

  const toggleInbox = (id) => {
    setDraft((prev) => {
      const next = new Set(prev.inbox_ids_json || []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, inbox_ids_json: Array.from(next) };
    });
  };

  const addFollowUpStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        step_number: prev.length + 1,
        delay_days_min: 2,
        delay_days_max: 4,
        subject: '',
        body: 'Hi {{first_name|there}}, just following up on my previous note.',
        variants_json: [],
      },
    ]);
  };

  const removeStep = (index) => {
    if (index === 0) return;
    setSteps((prev) =>
      prev.filter((_, i) => i !== index).map((s, i) => ({ ...s, step_number: i + 1 }))
    );
  };

  const handlePreview = async () => {
    const activeStep = steps[previewStepNum - 1] || steps[0];
    if (!activeStep) return;
    setPreviewLoading(true);
    try {
      // If editing an existing campaign, use its preview endpoint; otherwise render locally via a lightweight payload if needed
      if (editingCampaignId) {
        const res = await fetch(`/api/campaigns/${editingCampaignId}/preview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            step_number: previewStepNum,
            lead_id: previewLeadId || undefined,
            subject: activeStep.subject,
            body: activeStep.body,
            include_unsubscribe_footer: Boolean(draft?.include_unsubscribe_footer),
            physical_address: draft?.physical_address || '',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Preview failed');
        setPreviewResult(data);
      } else {
        // Quick local preview for unsaved new campaign
        const lead =
          (previewLeadId ? sheetLeads.find((l) => l.id === previewLeadId) : null) || {
            name: 'Alex Rivera',
            first_name: 'Alex',
            business: 'Acme Labs',
            email: 'alex@acmelabs.io',
          };
        const replaceVars = (str) => {
          const missing = [];
          const spun = String(str || '').replace(/\{([^{}]+?\|[^{}]*?)\}/g, (_m, inner) => {
            const opts = inner.split('|');
            return opts[0] || '';
          });
          const out = spun.replace(/\{\{([^}]+)\}\}/g, (_m, expr) => {
            const pipe = expr.indexOf('|');
            const key = (pipe === -1 ? expr : expr.slice(0, pipe)).trim().toLowerCase();
            const fallback = pipe === -1 ? '' : expr.slice(pipe + 1).trim();
            const map = {
              first_name: lead.first_name || String(lead.name || '').split(' ')[0] || '',
              last_name: lead.last_name || '',
              name: lead.name || '',
              company: lead.business || lead.company || '',
              business: lead.business || lead.company || '',
              email: lead.email || '',
              ...(lead.custom_fields_json || {}),
            };
            if (map[key]) return map[key];
            if (pipe !== -1) return fallback;
            missing.push(key);
            return '';
          });
          return { text: out, missing };
        };
        const step1Subj = replaceVars(steps[0]?.subject || '').text;
        const subjRes =
          previewStepNum > 1
            ? { text: `Re: ${step1Subj}`, missing: [] }
            : replaceVars(activeStep.subject || '');
        const bodyRes = replaceVars(activeStep.body || '');
        const missing = Array.from(new Set([...subjRes.missing, ...bodyRes.missing]));
        const footerParts = [];
        if (draft?.physical_address?.trim() || draft?.include_unsubscribe_footer) {
          footerParts.push('---');
          if (draft?.physical_address?.trim()) footerParts.push(draft.physical_address.trim());
          if (draft?.include_unsubscribe_footer) footerParts.push('Unsubscribe');
        }
        setPreviewResult({
          ok: missing.length === 0,
          missingVariables: missing,
          subject: subjRes.text,
          text:
            footerParts.length > 0
              ? `${bodyRes.text.trimEnd()}\n\n${footerParts.join('\n')}`
              : bodyRes.text.trimEnd(),
        });
      }
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleTestSend = async () => {
    if (!testEmail.trim()) return;
    if (!editingCampaignId) {
      onNotify?.('err', 'Save as Draft first (at Step 4) to send a live test email.');
      return;
    }
    setTestSending(true);
    try {
      const activeStep = steps[previewStepNum - 1] || steps[0];
      const res = await fetch(`/api/campaigns/${editingCampaignId}/test-send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_email: testEmail.trim(),
          inbox_id: testInboxId || undefined,
          step_number: previewStepNum,
          lead_id: previewLeadId || undefined,
          subject: activeStep?.subject,
          body: activeStep?.body,
          include_unsubscribe_footer: Boolean(draft?.include_unsubscribe_footer),
          physical_address: draft?.physical_address || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test send failed');
      onNotify?.('ok', `Test email sent from ${data.from} to ${data.to}`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Test send failed');
    } finally {
      setTestSending(false);
    }
  };

  const buildTargetingPayload = () => {
    const verification_allowed = allowRisky ? ['Valid', 'Risky'] : ['Valid'];
    if (targetMode === 'list') {
      return { list_names: Array.from(selectedLists), verification_allowed };
    }
    if (targetMode === 'manual') {
      return { lead_ids: Array.from(selectedLeadIds), verification_allowed };
    }
    return { verification_allowed };
  };

  const handleFinish = async (shouldLaunch) => {
    if (!draft?.name?.trim()) {
      onNotify?.('err', 'Please enter a campaign name in Step 1.');
      setWizardStep(1);
      return;
    }
    if (!steps[0]?.subject?.trim() || !steps[0]?.body?.trim()) {
      onNotify?.('err', 'Step 1 needs both a subject and an email body.');
      setWizardStep(2);
      return;
    }
    if (shouldLaunch) {
      if ((draft.inbox_ids_json || []).length === 0) {
        onNotify?.('err', 'Select at least one active sender inbox in Step 3 before launching.');
        setWizardStep(3);
        return;
      }
      if (!draft.physical_address?.trim()) {
        onNotify?.('err', 'Enter your physical mailing address in Step 3 for compliance.');
        setWizardStep(3);
        return;
      }
    }

    setSubmitting(true);
    try {
      const targeting = buildTargetingPayload();
      const payload = {
        name: draft.name.trim(),
        lead_filter: targeting,
        inbox_ids: draft.inbox_ids_json || [],
        per_inbox_daily_cap: Number(draft.per_inbox_daily_cap),
        rotation_rule: draft.rotation_rule,
        timezone: draft.timezone,
        timezone_mode: draft.timezone_mode,
        sending_days: draft.sending_days_json || [],
        window_start: draft.window_start,
        window_end: draft.window_end,
        daily_limit: Number(draft.daily_limit),
        min_delay_sec: Number(draft.min_delay_sec),
        max_delay_sec: Number(draft.max_delay_sec),
        stop_on_reply: Boolean(draft.stop_on_reply),
        stop_on_bounce: Boolean(draft.stop_on_bounce),
        stop_on_unsubscribe: Boolean(draft.stop_on_unsubscribe),
        bounce_threshold_pct: Number(draft.bounce_threshold_pct),
        physical_address: (draft.physical_address || '').trim(),
        unsubscribe_text: (draft.unsubscribe_text || 'Unsubscribe').trim(),
        include_unsubscribe_footer: Boolean(draft.include_unsubscribe_footer),
        steps: steps.map((s, idx) => ({
          id: s.id,
          step_number: idx + 1,
          delay_days_min: idx === 0 ? 0 : Number(s.delay_days_min ?? 2),
          delay_days_max: idx === 0 ? 0 : Number(s.delay_days_max ?? 4),
          subject: idx === 0 ? s.subject : '',
          body: s.body,
          variants: s.variants_json || [],
        })),
      };

      let campId = editingCampaignId;
      if (campId) {
        const res = await fetch(`/api/campaigns/${campId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update campaign');
      } else {
        const res = await fetch('/api/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to create campaign');
        campId = data.campaign.id;
      }

      // Enroll targeted leads (when selecting manual leads with 0 checked on an edit, skip re-assign)
      const shouldAssign =
        !(editingCampaignId && targetMode === 'manual' && selectedLeadIds.size === 0) &&
        !(editingCampaignId && targetMode === 'all' && existingEnrolledCount > 0 && eligibleLeadsPreview.length === 0);

      let assignSummary = '';
      if (shouldAssign && !(targetMode === 'manual' && selectedLeadIds.size === 0)) {
        const assignRes = await fetch(`/api/campaigns/${campId}/leads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(targeting),
        });
        const assignData = await assignRes.json();
        if (assignRes.ok) {
          assignSummary = ` (${assignData.added} leads enrolled)`;
        }
      }

      if (shouldLaunch) {
        const launchRes = await fetch(`/api/campaigns/${campId}/launch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const launchData = await launchRes.json();
        if (!launchRes.ok) throw new Error(launchData.error || 'Failed to launch campaign');
        onNotify?.('ok', `Campaign "${draft.name}" launched${assignSummary}!`);
      } else {
        onNotify?.('ok', `Campaign "${draft.name}" saved${assignSummary}.`);
      }

      onCompleted?.();
      onClose();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Failed to save campaign');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl border border-zinc-800 bg-[#111318] shadow-2xl overflow-hidden">
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-[#0e1014]">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              {editingCampaignId ? `Edit Campaign · ${draft?.name || ''}` : 'Create New Campaign'}
            </h2>
            <p className="text-[11px] text-zinc-400">
              Follow the 4 steps: target leads, write sequence &amp; follow-ups, set schedule, and launch.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper Bar (Instantly / Apollo style) */}
        <div className="px-6 py-3 border-b border-zinc-800/80 bg-[#111318] grid grid-cols-2 sm:grid-cols-4 gap-2">
          {WIZARD_STEPS.map((s) => {
            const Icon = s.icon;
            const active = wizardStep === s.id;
            const passed = wizardStep > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setWizardStep(s.id)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs border transition ${
                  active
                    ? 'border-blue-500/50 bg-blue-500/10 text-zinc-100'
                    : passed
                      ? 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700'
                      : 'border-transparent text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                    active
                      ? 'bg-blue-600 text-white'
                      : passed
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {passed ? <Check className="h-3 w-3" /> : s.id}
                </span>
                <span className="font-medium truncate flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  {s.title}
                </span>
              </button>
            );
          })}
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading || !draft ? (
            <div className="py-16 text-center text-xs text-zinc-400">Loading campaign setup...</div>
          ) : (
            <>
              {/* STEP 1: CAMPAIGN NAME & LEAD TARGETING */}
              {wizardStep === 1 && (
                <div className="space-y-5 text-xs max-w-3xl mx-auto">
                  <div>
                    <label className="block text-zinc-300 font-medium mb-1.5">Campaign Name *</label>
                    <input
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      placeholder="e.g. Q4 SaaS Founders Outbound"
                      className="w-full rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-medium text-zinc-100">Which leads are you targeting?</h3>
                        <p className="text-[11px] text-zinc-400">
                          From your Google Sheet ({sheetLeads.length} total leads
                          {existingEnrolledCount > 0 ? ` · ${existingEnrolledCount} already enrolled` : ''})
                        </p>
                      </div>
                      <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-medium text-blue-300">
                        {eligibleLeadsPreview.length} eligible leads matched
                      </span>
                    </div>

                    {/* Targeting Mode Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {[
                        {
                          id: 'all',
                          title: 'All Verified Leads',
                          desc: 'Enroll every valid lead not in another active campaign',
                        },
                        {
                          id: 'list',
                          title: 'Filter by List Tag',
                          desc: 'Target specific uploaded CSV/Excel list segments',
                        },
                        {
                          id: 'manual',
                          title: 'Pick Individual Leads',
                          desc: 'Select exact contacts from your sheet',
                        },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTargetMode(opt.id)}
                          className={`rounded-lg border p-3 text-left transition ${
                            targetMode === opt.id
                              ? 'border-blue-500 bg-blue-500/10'
                              : 'border-zinc-800 bg-[#111318] hover:border-zinc-700'
                          }`}
                        >
                          <div className="font-semibold text-zinc-100">{opt.title}</div>
                          <div className="text-[11px] text-zinc-400 mt-0.5">{opt.desc}</div>
                        </button>
                      ))}
                    </div>

                    {targetMode === 'list' && (
                      <div className="space-y-2 pt-1">
                        <div className="text-[11px] text-zinc-400">Select list tags:</div>
                        {availableLists.length === 0 ? (
                          <div className="rounded-lg border border-zinc-800 bg-[#111318] p-3 text-zinc-500">
                            No list tags found on your synced leads yet. You can add list tags in the Leads &amp; Sheets tab, or switch to &quot;All Verified Leads&quot;.
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {availableLists.map((item) => {
                              const active = selectedLists.has(item.name);
                              return (
                                <button
                                  key={item.name}
                                  type="button"
                                  onClick={() => toggleList(item.name)}
                                  className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                                    active
                                      ? 'border-blue-500 bg-blue-500/15 text-blue-200'
                                      : 'border-zinc-800 bg-[#111318] text-zinc-300 hover:border-zinc-700'
                                  }`}
                                >
                                  {item.name} ({item.count})
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {targetMode === 'manual' && (
                      <div className="space-y-2.5 pt-1">
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                          <input
                            value={leadSearch}
                            onChange={(e) => setLeadSearch(e.target.value)}
                            placeholder="Search leads by name, email, business..."
                            className="w-full pl-9 pr-3 py-2 rounded-lg border border-zinc-800 bg-[#111318] text-zinc-100 focus:border-blue-500 focus:outline-none"
                          />
                        </div>
                        <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800/60 bg-[#111318]">
                          {filteredManualLeads.length === 0 ? (
                            <div className="p-4 text-center text-zinc-500">
                              No leads found in Google Sheets. Sync leads in the Leads &amp; Sheets tab first.
                            </div>
                          ) : (
                            filteredManualLeads.map((l, idx) => (
                              <label
                                key={`${l.id}-${idx}`}
                                className="flex items-center justify-between px-3 py-2 hover:bg-zinc-900/60 cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={selectedLeadIds.has(l.id)}
                                    onChange={() => toggleLeadId(l.id)}
                                    className="rounded border-zinc-700 accent-blue-500"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-zinc-100 font-medium truncate">
                                      {l.name}{' '}
                                      {l.business && (
                                        <span className="text-zinc-500 font-normal">· {l.business}</span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[11px] text-zinc-400 truncate">
                                      {l.email}
                                    </div>
                                  </div>
                                </div>
                                <span className="text-[10px] rounded-full border border-zinc-700 px-2 py-0.5 text-zinc-400 shrink-0">
                                  {l.verification || 'Unverified'}
                                </span>
                              </label>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    <label className="flex items-center gap-2 pt-2 border-t border-zinc-800/80 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowRisky}
                        onChange={(e) => setAllowRisky(e.target.checked)}
                        className="rounded border-zinc-700 accent-blue-500"
                      />
                      Include &quot;Risky&quot; emails (otherwise only Verified Valid leads are enrolled; Invalid &amp; Unverified are always skipped)
                    </label>
                  </div>
                </div>
              )}

              {/* STEP 2: EMAIL TEMPLATES & FOLLOW-UPS */}
              {wizardStep === 2 && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-4">
                    {steps.map((step, idx) => (
                      <div
                        key={step.id || idx}
                        className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
                              Step {idx + 1}
                            </span>
                            {idx === 0 ? (
                              <span className="text-[11px] text-zinc-400">Initial email</span>
                            ) : (
                              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                                <span>Wait</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={step.delay_days_min ?? 2}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSteps((prev) =>
                                      prev.map((s, i) =>
                                        i === idx ? { ...s, delay_days_min: val } : s
                                      )
                                    );
                                  }}
                                  className="w-12 rounded border border-zinc-800 bg-[#111318] px-1.5 py-0.5 text-center text-zinc-200"
                                />
                                <span>to</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={step.delay_days_max ?? 4}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSteps((prev) =>
                                      prev.map((s, i) =>
                                        i === idx ? { ...s, delay_days_max: val } : s
                                      )
                                    );
                                  }}
                                  className="w-12 rounded border border-zinc-800 bg-[#111318] px-1.5 py-0.5 text-center text-zinc-200"
                                />
                                <span>days · Same thread</span>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewStepNum(idx + 1)}
                              className="text-[11px] text-blue-400 hover:text-blue-300"
                            >
                              Preview
                            </button>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => removeStep(idx)}
                                className="p-1 text-zinc-500 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {idx === 0 && (
                          <div>
                            <label className="block text-[11px] text-zinc-400 mb-1">Subject *</label>
                            <input
                              value={step.subject || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSteps((prev) =>
                                  prev.map((s, i) => (i === idx ? { ...s, subject: val } : s))
                                );
                              }}
                              placeholder="Quick question for {{company|your team}}"
                              className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] text-zinc-400 mb-1">Body *</label>
                          <textarea
                            rows={5}
                            value={step.body || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSteps((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, body: val } : s))
                              );
                            }}
                            className="w-full rounded-lg border border-zinc-800 bg-[#111318] p-3 font-mono text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                          <span>Insert:</span>
                          {[
                            '{{first_name|there}}',
                            '{{company|your team}}',
                            '{Hi|Hello|Hey}',
                          ].map((token) => (
                            <button
                              key={token}
                              type="button"
                              onClick={() => {
                                setSteps((prev) =>
                                  prev.map((s, i) =>
                                    i === idx
                                      ? { ...s, body: `${s.body || ''}${s.body ? ' ' : ''}${token}` }
                                      : s
                                  )
                                );
                              }}
                              className="rounded border border-zinc-800 bg-[#111318] px-2 py-0.5 font-mono text-zinc-300 hover:border-zinc-600"
                            >
                              + {token}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={addFollowUpStep}
                      className="w-full rounded-xl border border-dashed border-zinc-700 bg-[#0b0c0f]/60 py-2.5 text-xs font-medium text-zinc-300 hover:border-zinc-600 hover:bg-[#0b0c0f] transition"
                    >
                      + Add Follow-up Email
                    </button>
                  </div>

                  {/* Preview + Test Send Column */}
                  <div className="lg:col-span-5 rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-100 flex items-center gap-1.5">
                        <Eye className="h-3.5 w-3.5 text-blue-400" />
                        Preview (Step {previewStepNum})
                      </span>
                      <button
                        type="button"
                        onClick={handlePreview}
                        disabled={previewLoading}
                        className="rounded-lg bg-zinc-100 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-white"
                      >
                        {previewLoading ? 'Rendering...' : 'Render Preview'}
                      </button>
                    </div>

                    <select
                      value={previewLeadId}
                      onChange={(e) => setPreviewLeadId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-xs text-zinc-200"
                    >
                      <option value="">Default Sample Lead (Alex Rivera)</option>
                      {sheetLeads.slice(0, 50).map((l, idx) => (
                        <option key={`${l.id}-${idx}`} value={l.id}>
                          {l.name} ({l.email})
                        </option>
                      ))}
                    </select>

                    {previewResult && (
                      <div className="rounded-lg border border-zinc-800 bg-[#111318] p-3 space-y-2 overflow-hidden">
                        {!previewResult.ok ? (
                          <div className="flex items-start gap-2 text-amber-300">
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>
                              Missing required variable:{' '}
                              <code className="font-mono">
                                {(previewResult.missingVariables || []).join(', ')}
                              </code>
                            </span>
                          </div>
                        ) : (
                          <>
                            <div className="border-b border-zinc-800 pb-2 text-zinc-200">
                              <span className="text-zinc-500">Subject: </span>
                              {previewResult.subject || '(threaded reply)'}
                            </div>
                            <pre className="whitespace-pre-wrap break-all font-sans text-xs text-zinc-300 leading-relaxed">
                              {previewResult.text}
                            </pre>
                          </>
                        )}
                      </div>
                    )}

                    {/* Test Send */}
                    <div className="border-t border-zinc-800 pt-3 space-y-2">
                      <div className="text-[11px] font-medium text-zinc-400">
                        Test Send {editingCampaignId ? '' : '(save draft first to send)'}
                      </div>
                      {inboxes.filter((i) => i.status === 'active').length > 0 && (
                        <select
                          value={testInboxId}
                          onChange={(e) => setTestInboxId(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-1.5 text-xs text-zinc-200"
                        >
                          <option value="">Auto-select active inbox</option>
                          {inboxes
                            .filter((i) => i.status === 'active')
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                From: {i.email} ({i.provider === 'gmail_oauth' ? 'Gmail API' : 'SMTP'})
                              </option>
                            ))}
                        </select>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="email"
                          value={testEmail}
                          onChange={(e) => setTestEmail(e.target.value)}
                          placeholder="you@yourdomain.com"
                          className="flex-1 rounded-lg border border-zinc-800 bg-[#111318] px-3 py-1.5 text-xs text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={handleTestSend}
                          disabled={testSending || !testEmail.trim() || !editingCampaignId}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-800 disabled:opacity-40"
                        >
                          <Send className="h-3 w-3" />
                          {testSending ? 'Sending...' : 'Send'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: SCHEDULE, SENDERS & COMPLIANCE */}
              {wizardStep === 3 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                  <div className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-zinc-100">Sender Inboxes</h3>
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {inboxes.length === 0 ? (
                        <p className="text-zinc-500">
                          No inboxes connected yet. Connect one in the Inboxes tab.
                        </p>
                      ) : (
                        inboxes.map((inbox) => (
                          <label
                            key={inbox.id}
                            className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 cursor-pointer"
                          >
                            <span className="flex items-center gap-2 text-zinc-200">
                              <input
                                type="checkbox"
                                checked={(draft.inbox_ids_json || []).includes(inbox.id)}
                                onChange={() => toggleInbox(inbox.id)}
                                className="rounded border-zinc-700 accent-blue-500"
                              />
                              {inbox.email}
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              {inbox.provider === 'gmail_oauth' ? 'Gmail API' : 'SMTP'} · {inbox.status}
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-zinc-400 mb-1">Rotation Rule</label>
                        <select
                          value={draft.rotation_rule}
                          onChange={(e) => setDraft({ ...draft, rotation_rule: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-zinc-100"
                        >
                          <option value="round_robin">Round-Robin</option>
                          <option value="least_used">Least Used Today</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Per-Inbox Daily Cap</label>
                        <input
                          type="number"
                          min={1}
                          value={draft.per_inbox_daily_cap}
                          onChange={(e) =>
                            setDraft({ ...draft, per_inbox_daily_cap: e.target.value })
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-zinc-100"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-zinc-100">Sending Schedule</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-zinc-400 mb-1">Timezone</label>
                        <select
                          value={draft.timezone}
                          onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-zinc-100"
                        >
                          {COMMON_TIMEZONES.map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Timezone Mode</label>
                        <select
                          value={draft.timezone_mode}
                          onChange={(e) => setDraft({ ...draft, timezone_mode: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-zinc-100"
                        >
                          <option value="fixed">Fixed (Campaign TZ)</option>
                          <option value="per_lead">Per-Lead TZ</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-zinc-400 mb-1">Sending Days</label>
                      <div className="flex flex-wrap gap-1.5">
                        {DAYS_OF_WEEK.map((d) => {
                          const active = (draft.sending_days_json || []).includes(d);
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => toggleDay(d)}
                              className={`px-2.5 py-1 rounded border text-[11px] font-medium ${
                                active
                                  ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                                  : 'border-zinc-800 bg-[#111318] text-zinc-500'
                              }`}
                            >
                              {d}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-zinc-400 mb-1">Start</label>
                        <input
                          type="time"
                          value={draft.window_start}
                          onChange={(e) => setDraft({ ...draft, window_start: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2 py-2 text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">End</label>
                        <input
                          type="time"
                          value={draft.window_end}
                          onChange={(e) => setDraft({ ...draft, window_end: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2 py-2 text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Daily Limit</label>
                        <input
                          type="number"
                          min={1}
                          value={draft.daily_limit}
                          onChange={(e) => setDraft({ ...draft, daily_limit: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2 py-2 text-zinc-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-zinc-400 mb-1">Min Delay (sec)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.min_delay_sec}
                          onChange={(e) => setDraft({ ...draft, min_delay_sec: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Max Delay (sec)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.max_delay_sec}
                          onChange={(e) => setDraft({ ...draft, max_delay_sec: e.target.value })}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-2 text-zinc-100"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold text-zinc-100">Stop Rules &amp; Safety</h3>
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.stop_on_reply)}
                        onChange={(e) => setDraft({ ...draft, stop_on_reply: e.target.checked })}
                        className="rounded border-zinc-700 accent-blue-500"
                      />
                      Stop on reply (OOO delays next step automatically)
                    </label>
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.stop_on_bounce)}
                        onChange={(e) => setDraft({ ...draft, stop_on_bounce: e.target.checked })}
                        className="rounded border-zinc-700 accent-blue-500"
                      />
                      Stop on bounce &amp; add to suppression list
                    </label>
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.stop_on_unsubscribe)}
                        onChange={(e) =>
                          setDraft({ ...draft, stop_on_unsubscribe: e.target.checked })
                        }
                        className="rounded border-zinc-700 accent-blue-500"
                      />
                      Stop on unsubscribe &amp; add to suppression list
                    </label>
                    <div className="pt-1 flex items-center gap-3">
                      <span className="text-zinc-400">Auto-pause bounce threshold (%):</span>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        value={draft.bounce_threshold_pct}
                        onChange={(e) =>
                          setDraft({ ...draft, bounce_threshold_pct: e.target.value })
                        }
                        className="w-20 rounded-lg border border-zinc-800 bg-[#111318] px-2.5 py-1.5 text-zinc-100"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-zinc-100">Compliance Footer</h3>
                    <div>
                      <label className="block text-zinc-400 mb-1">
                        Physical Mailing Address * (required to launch)
                      </label>
                      <input
                        value={draft.physical_address || ''}
                        onChange={(e) => setDraft({ ...draft, physical_address: e.target.value })}
                        placeholder="123 Market St, San Francisco, CA 94105"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.include_unsubscribe_footer)}
                        onChange={(e) =>
                          setDraft({ ...draft, include_unsubscribe_footer: e.target.checked })
                        }
                        className="rounded border-zinc-700 accent-blue-500"
                      />
                      Include visible unsubscribe link in email body (List-Unsubscribe header is always sent)
                    </label>
                  </div>
                </div>
              )}

              {/* STEP 4: REVIEW & DONE */}
              {wizardStep === 4 && (
                <div className="max-w-2xl mx-auto space-y-4 text-xs">
                  <div className="rounded-xl border border-zinc-800 bg-[#0b0c0f] p-5 space-y-4">
                    <h3 className="text-sm font-semibold text-zinc-100">Ready to Launch Review</h3>

                    <div className="divide-y divide-zinc-800/80">
                      <div className="py-2.5 flex justify-between">
                        <span className="text-zinc-400">Campaign Name</span>
                        <span className="font-medium text-zinc-100">
                          {draft.name || <span className="text-rose-400">Missing name</span>}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-zinc-400">Targeted Leads</span>
                        <span className="font-medium text-zinc-100">
                          {eligibleLeadsPreview.length} matched
                          {existingEnrolledCount > 0 ? ` (+ ${existingEnrolledCount} existing)` : ''}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-zinc-400">Email Sequence</span>
                        <span className="font-medium text-zinc-100">
                          {steps.length} step{steps.length === 1 ? '' : 's'} (1 initial +{' '}
                          {Math.max(0, steps.length - 1)} follow-up)
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-zinc-400">Sender Inboxes</span>
                        <span
                          className={`font-medium ${
                            (draft.inbox_ids_json || []).length > 0
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {(draft.inbox_ids_json || []).length} selected
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-zinc-400">Sending Schedule</span>
                        <span className="font-medium text-zinc-100">
                          {(draft.sending_days_json || []).join(', ')} · {draft.window_start}–
                          {draft.window_end} ({draft.timezone})
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-zinc-400">Compliance Physical Address</span>
                        <span
                          className={`font-medium ${
                            draft.physical_address?.trim() ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {draft.physical_address?.trim() || 'Required before launch'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-zinc-800/80 bg-[#0e1014]">
          <div>
            {wizardStep > 1 && (
              <button
                type="button"
                onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111318] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {wizardStep < 4 ? (
              <button
                type="button"
                onClick={() => setWizardStep((s) => Math.min(4, s + 1))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleFinish(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#111318] px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {submitting ? 'Saving...' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleFinish(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {submitting ? 'Launching...' : 'Save & Launch'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
