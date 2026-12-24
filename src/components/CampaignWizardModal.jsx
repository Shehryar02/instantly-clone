'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Eye,
  Pencil,
  Play,
  Plus,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { useWorkspaceStore } from '@/lib/store/workspace-store';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { Field, Input, Select, Textarea } from '@/components/ui/FormControls';
import { runWithToast } from '@/components/ui/Toast';
import RequestError from '@/components/RequestError';
import { WizardSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';

const WIZARD_STEPS = [
  { id: 1, title: 'Details' },
  { id: 2, title: 'Sequence' },
  { id: 3, title: 'Leads' },
  { id: 4, title: 'Schedule' },
  { id: 5, title: 'Review' },
];

const VARIABLE_CHIPS = [
  { label: 'First name', token: '{{first_name|there}}' },
  { label: 'Company', token: '{{company|your team}}' },
  { label: 'Full name', token: '{{name}}' },
  { label: 'Email', token: '{{email}}' },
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

function defaultDraft(inboxes = []) {
  return {
    campaign: {
      name: '',
      status: 'draft',
      inbox_ids_json: inboxes.filter((i) => i.status === 'active').map((i) => i.id),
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
      include_unsubscribe_footer: true,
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

function renderLocalPreview(text, sampleLead) {
  const vars = {
    first_name: sampleLead?.first_name || (sampleLead?.name || '').split(' ')[0] || 'Maya',
    name: sampleLead?.name || 'Maya Chen',
    company: sampleLead?.business || 'Northwind Logistics',
    business: sampleLead?.business || 'Northwind Logistics',
    email: sampleLead?.email || 'maya@northwind.example',
  };
  return String(text || '')
    .replace(/\{\{([^}]+)\}\}/g, (_m, expr) => {
      const [key, fallback = ''] = expr.split('|').map((s) => s.trim());
      return vars[key.toLowerCase()] || fallback || '';
    })
    .replace(/\{([^{}|]+?\|[^{}]*?)\}/g, (_m, inner) => inner.split('|')[0]);
}

export default function CampaignWizardModal({
  isOpen,
  onClose,
  editingCampaignId = null,
  onCompleted,
}) {
  const confirm = useConfirm();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const showSkeleton = useDelayedLoading(loading, 150);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [dirty, setDirty] = useState(false);

  const [inboxes, setInboxes] = useState([]);
  const [leads, setLeads] = useState([]);
  const [draft, setDraft] = useState(() => defaultDraft([]));
  const [errors, setErrors] = useState({});

  const [seqTab, setSeqTab] = useState('edit');
  const [activeStepIdx, setActiveStepIdx] = useState(0);

  const [selectedLists, setSelectedLists] = useState([]);
  const [verifiedOnly, setVerifiedOnly] = useState(true);
  const [previewSummary, setPreviewSummary] = useState(null);

  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError('');
      setStep(1);
      setErrors({});
      setDirty(false);
      setActiveStepIdx(0);
      setSeqTab('edit');
      try {
        const requests = [fetch('/api/inboxes'), fetch('/api/leads')];
        if (editingCampaignId) requests.push(fetch(`/api/campaigns/${editingCampaignId}`));
        const responses = await Promise.all(requests);
        const payloads = await Promise.all(responses.map((r) => r.json().catch(() => ({}))));

        if (!responses[0].ok || !responses[1].ok) {
          throw new Error(errorText(payloads[0], '') || errorText(payloads[1], 'Unable to load workspace data.'));
        }
        if (cancelled) return;

        const loadedInboxes = payloads[0].inboxes || [];
        const loadedLeads = payloads[1].leads || [];
        setInboxes(loadedInboxes);
        setLeads(loadedLeads);

        if (editingCampaignId && responses[2]?.ok && payloads[2]?.campaign) {
          setDraft({
            campaign: {
              ...defaultDraft(loadedInboxes).campaign,
              ...payloads[2].campaign,
              inbox_ids_json: payloads[2].campaign.inbox_ids_json || [],
              sending_days_json: payloads[2].campaign.sending_days_json || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            },
            steps: payloads[2].steps?.length ? payloads[2].steps : defaultDraft(loadedInboxes).steps,
          });
        } else {
          const saved = useWorkspaceStore.getState().loadWizardDraft();
          if (saved?.draft?.campaign && Array.isArray(saved?.draft?.steps) && saved.draft.steps.length > 0) {
            setDraft(saved.draft);
            setStep(Number(saved.step) >= 1 && Number(saved.step) <= 5 ? Number(saved.step) : 1);
            setDirty(true);
          } else {
            setDraft(defaultDraft(loadedInboxes));
          }
        }
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Unable to load campaign setup.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, editingCampaignId]);

  useEffect(() => {
    if (!isOpen || editingCampaignId || loading || !dirty) return;
    useWorkspaceStore.getState().saveWizardDraft({ draft, step });
  }, [isOpen, editingCampaignId, loading, dirty, draft, step]);

  const availableLists = useMemo(() => {
    const set = new Set();
    for (const l of leads) {
      if (l.list_name) set.add(l.list_name);
    }
    return Array.from(set).sort();
  }, [leads]);

  const updateCampaign = (patch) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, campaign: { ...prev.campaign, ...patch } }));
  };

  const updateStepItem = (idx, patch) => {
    setDirty(true);
    setDraft((prev) => {
      const next = prev.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...prev, steps: next };
    });
  };

  const insertVariable = (token) => {
    const cur = draft.steps[activeStepIdx];
    if (!cur) return;
    updateStepItem(activeStepIdx, { body: `${cur.body || ''}${cur.body?.endsWith(' ') ? '' : ' '}${token}` });
  };

  const addFollowUpStep = () => {
    setDirty(true);
    setDraft((prev) => {
      const nextNum = prev.steps.length + 1;
      const next = [
        ...prev.steps,
        {
          step_number: nextNum,
          delay_days_min: 3,
          delay_days_max: 4,
          subject: '',
          body: 'Hi {{first_name|there}},\n\nJust following up on my previous note.\n\nBest,',
          variants_json: [],
        },
      ];
      setActiveStepIdx(next.length - 1);
      return { ...prev, steps: next };
    });
  };

  const removeStep = (idx) => {
    if (draft.steps.length <= 1) return;
    setDirty(true);
    setDraft((prev) => {
      const next = prev.steps
        .filter((_, i) => i !== idx)
        .map((s, i) => ({ ...s, step_number: i + 1 }));
      setActiveStepIdx(Math.max(0, idx - 1));
      return { ...prev, steps: next };
    });
  };

  const validateCurrentStep = (targetStep) => {
    const errs = {};
    if (targetStep === 1) {
      if (!draft.campaign.name.trim()) errs.name = 'Give this campaign a name.';
      if (!draft.campaign.inbox_ids_json.length) errs.inboxes = 'Select at least one sender mailbox.';
    }
    if (targetStep === 2) {
      if (!draft.steps[0]?.subject?.trim()) errs.subject = 'Step 1 requires a subject line.';
      if (draft.steps.some((s) => !s.body?.trim())) errs.body = 'Every step needs an email body.';
    }
    if (targetStep === 4) {
      if (!draft.campaign.sending_days_json.length) errs.days = 'Pick at least one sending day.';
      if (Number(draft.campaign.daily_limit) < 1) errs.daily_limit = 'Daily limit must be at least 1.';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const goNext = () => {
    if (!validateCurrentStep(step)) return;
    setStep((s) => Math.min(5, s + 1));
  };

  const buildTargetingPayload = () => {
    const payload = {
      verification_allowed: verifiedOnly ? ['Valid'] : ['Valid', 'Risky', 'Unverified'],
    };
    if (selectedLists.length > 0) {
      payload.list_names = selectedLists;
    }
    if (editingCampaignId) {
      payload.campaign_id = editingCampaignId;
    }
    return payload;
  };

  const runEnrollmentPreview = async () => {
    try {
      const res = await fetch('/api/campaigns/enrollment-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTargetingPayload()),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setPreviewSummary(data);
    } catch {
      // silent preview fallback
    }
  };

  useEffect(() => {
    if (isOpen && step === 3) {
      Promise.resolve().then(() => runEnrollmentPreview());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, step, selectedLists, verifiedOnly]);

  const persistCampaign = async () => {
    const url = editingCampaignId ? `/api/campaigns/${editingCampaignId}` : '/api/campaigns';
    const method = editingCampaignId ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...draft.campaign,
        inbox_ids: draft.campaign.inbox_ids_json,
        sending_days: draft.campaign.sending_days_json,
        lead_filter: buildTargetingPayload(),
        steps: draft.steps.map((s) => ({
          ...s,
          variants: s.variants_json || s.variants || [],
        })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(errorText(data, 'Could not save campaign.'));
    const campId = data.campaign?.id || editingCampaignId;

    if (campId && (selectedLists.length > 0 || leads.length > 0)) {
      await fetch(`/api/campaigns/${campId}/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTargetingPayload()),
      });
    }
    return campId;
  };

  const handleSaveDraft = async () => {
    if (!validateCurrentStep(1) || !validateCurrentStep(2)) return;
    setSaving(true);
    try {
      await runWithToast(
        'Saving campaign…',
        async () => {
          await persistCampaign();
          useWorkspaceStore.getState().clearWizardDraft();
          setDirty(false);
          onCompleted?.();
        },
        'Campaign saved.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleLaunch = async () => {
    if (!validateCurrentStep(1) || !validateCurrentStep(2) || !validateCurrentStep(4)) return;
    const approved = await confirm({
      title: 'Launch campaign?',
      description: `Enrolled leads in "${draft.campaign.name}" will begin receiving emails during your configured sending window.`,
      confirmLabel: 'Launch campaign',
    });
    if (!approved) return;

    setLaunching(true);
    try {
      await runWithToast(
        'Launching campaign…',
        async () => {
          const campId = await persistCampaign();
          const res = await fetch(`/api/campaigns/${campId}/launch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not launch campaign.'));
          useWorkspaceStore.getState().clearWizardDraft();
          setDirty(false);
          onCompleted?.();
        },
        'Campaign launched.'
      );
    } finally {
      setLaunching(false);
    }
  };

  const handleSendTest = async () => {
    if (!testEmail.trim() || !testEmail.includes('@')) return;
    setSendingTest(true);
    try {
      await runWithToast(
        'Sending test email…',
        async () => {
          const campId = await persistCampaign();
          const res = await fetch(`/api/campaigns/${campId}/test-send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: testEmail.trim(), step_number: 1 }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not send test email.'));
        },
        `Sent [TEST] email to ${testEmail.trim()}.`
      );
    } finally {
      setSendingTest(false);
    }
  };

  const currentSeqStep = draft.steps[activeStepIdx] || draft.steps[0];
  const sampleLead = leads[0] || null;

  const eligibleCount = previewSummary
    ? Number(previewSummary.added ?? previewSummary.eligible_count ?? previewSummary.enrolled_count ?? 0)
    : null;
  const alreadyEnrolledCount = Number(previewSummary?.skipped?.already_in_campaign || 0);
  const totalCampaignLeads = eligibleCount !== null ? alreadyEnrolledCount + eligibleCount : null;
  const skippedCount = previewSummary
    ? Math.max(0, Number(previewSummary.skipped_total ?? previewSummary.skipped_count ?? 0) - alreadyEnrolledCount)
    : null;

  const reviewWarnings = useMemo(() => {
    const warnings = [];
    if (!draft.campaign.physical_address?.trim()) {
      warnings.push('No physical mailing address is set for the compliance footer.');
    }
    if (!draft.campaign.include_unsubscribe_footer) {
      warnings.push('Visible one-click unsubscribe footer is turned off.');
    }
    if (eligibleCount === 0 && !editingCampaignId) {
      warnings.push('0 eligible leads match your current filter. Import or verify leads before launching.');
    }
    return warnings;
  }, [draft.campaign.physical_address, draft.campaign.include_unsubscribe_footer, eligibleCount, editingCampaignId]);

  const stepperHeader = (
    <ol className="flex items-center gap-1 overflow-x-auto" aria-label="Campaign setup progress">
      {WIZARD_STEPS.map((ws, index) => {
        const isCurrent = ws.id === step;
        const isDone = ws.id < step;
        return (
          <li key={ws.id} className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (ws.id < step || validateCurrentStep(step)) setStep(ws.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-semibold transition-colors ${
                isCurrent
                  ? 'bg-[#eff4ff] text-[#155eef]'
                  : isDone
                    ? 'text-[#047857] hover:bg-[#f8fafc]'
                    : 'text-[#64748b] hover:bg-[#f8fafc]'
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                  isCurrent
                    ? 'bg-[#155eef] text-white'
                    : isDone
                      ? 'bg-[#047857] text-white'
                      : 'bg-[#e2e8f0] text-[#475569]'
                }`}
              >
                {isDone ? <Check className="h-2.5 w-2.5" strokeWidth={2.5} /> : ws.id}
              </span>
              <span>{ws.title}</span>
            </button>
            {index < WIZARD_STEPS.length - 1 ? (
              <span className="h-px w-3 bg-[#cbd5e1] hidden sm:inline-block" aria-hidden="true" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) {
          useWorkspaceStore.getState().clearWizardDraft();
          onClose();
        }
      }}
      title={editingCampaignId ? 'Edit campaign' : 'New campaign'}
      headerContent={stepperHeader}
      size="wizard"
      dirty={dirty}
      discardTitle="Discard this campaign?"
      discardDescription="Your unsaved campaign setup will be lost."
      footerClassName="justify-between"
      footer={
        <>
          <div>
            {step > 1 ? (
              <Button variant="secondary" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={saving || launching}>
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Back
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={handleSaveDraft} loading={saving} disabled={loading || launching}>
              <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Save draft
            </Button>
            {step < 5 ? (
              <Button variant="primary" onClick={goNext} disabled={loading || saving || launching}>
                Next
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ) : (
              <Button variant="primary" onClick={handleLaunch} loading={launching} disabled={loading || saving}>
                <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Launch campaign
              </Button>
            )}
          </div>
        </>
      }
    >
      {loadError ? (
        <RequestError error={loadError} />
      ) : loading ? (
        showSkeleton ? <WizardSkeleton /> : <div className="min-h-[260px]" aria-busy="true" />
      ) : (
        <>
          {/* STEP 1: DETAILS */}
          {step === 1 ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Campaign name" htmlFor="camp-name" error={errors.name} required className="sm:col-span-2">
                  <Input
                    id="camp-name"
                    placeholder="e.g. Q1 Logistics Outreach"
                    value={draft.campaign.name}
                    error={Boolean(errors.name)}
                    onChange={(e) => updateCampaign({ name: e.target.value })}
                  />
                </Field>

                <Field
                  label="Physical mailing address"
                  htmlFor="camp-address"
                  help="Shown in the email footer for compliance."
                >
                  <Input
                    id="camp-address"
                    placeholder="100 Main St, Austin, TX 78701"
                    value={draft.campaign.physical_address}
                    onChange={(e) => updateCampaign({ physical_address: e.target.value })}
                  />
                </Field>

                <Field label="Unsubscribe link text" htmlFor="camp-unsub">
                  <Input
                    id="camp-unsub"
                    value={draft.campaign.unsubscribe_text}
                    onChange={(e) => updateCampaign({ unsubscribe_text: e.target.value })}
                  />
                </Field>
              </div>

              <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[#0f172a] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draft.campaign.include_unsubscribe_footer)}
                  onChange={(e) => updateCampaign({ include_unsubscribe_footer: e.target.checked })}
                  className="h-4 w-4 rounded border-[#cbd5e1]"
                />
                Include visible one-click unsubscribe link in footer
              </label>

              <Field label="Sender mailboxes" error={errors.inboxes} required>
                {inboxes.length === 0 ? (
                  <p className="rounded-[8px] border border-[#fde68a] bg-[#fffbeb] p-3 text-[13px] text-[#92400e]">
                    No sender mailboxes found. Connect a mailbox in the Inboxes tab first.
                  </p>
                ) : (
                  <div className="divide-y divide-[#f1f5f9] rounded-[10px] border border-[#e2e8f0]">
                    {inboxes.map((inbox) => {
                      const checked = draft.campaign.inbox_ids_json.includes(inbox.id);
                      return (
                        <label
                          key={inbox.id}
                          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors ${
                            checked ? 'bg-[#eff4ff]/60' : 'hover:bg-[#f8fafc]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? draft.campaign.inbox_ids_json.filter((id) => id !== inbox.id)
                                  : [...draft.campaign.inbox_ids_json, inbox.id];
                                updateCampaign({ inbox_ids_json: next });
                              }}
                              className="h-4 w-4 rounded border-[#cbd5e1]"
                            />
                            <span className="truncate text-[13px] font-medium text-[#0f172a]">
                              {inbox.email}
                            </span>
                          </span>
                          <Badge tone={inbox.status === 'active' ? 'green' : 'amber'}>
                            {inbox.status}
                          </Badge>
                        </label>
                      );
                    })}
                  </div>
                )}
              </Field>
            </div>
          ) : null}

          {/* STEP 2: SEQUENCE (Left step timeline + right editor with variable chips & preview tab) */}
          {step === 2 ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[190px_minmax(0,1fr)]">
              {/* Left Column: Steps List with Delays */}
              <div className="space-y-2 border-b border-[#e2e8f0] pb-4 md:border-b-0 md:border-r md:pb-0 md:pr-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                  Sequence steps
                </div>
                <div className="space-y-1.5">
                  {draft.steps.map((s, idx) => {
                    const active = idx === activeStepIdx;
                    return (
                      <React.Fragment key={s.step_number}>
                        {idx > 0 ? (
                          <div className="flex items-center gap-1.5 pl-3 text-[11px] text-[#64748b]">
                            <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>
                              Wait {s.delay_days_min}–{s.delay_days_max}d
                            </span>
                          </div>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setActiveStepIdx(idx)}
                          className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-[13px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#eff4ff] text-[#155eef]'
                              : 'text-[#334155] hover:bg-[#f8fafc]'
                          }`}
                        >
                          <span>{idx === 0 ? 'Email 1' : `Follow-up ${idx}`}</span>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={addFollowUpStep}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-[8px] border border-dashed border-[#cbd5e1] px-3 py-2 text-[12px] font-semibold text-[#334155] hover:border-[#155eef] hover:text-[#155eef]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Add follow-up
                </button>
              </div>

              {/* Right Column: Editor + Variable Chips + Live Preview Tab */}
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] p-0.5">
                    <button
                      type="button"
                      onClick={() => setSeqTab('edit')}
                      className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-semibold ${
                        seqTab === 'edit' ? 'bg-white text-[#0f172a] shadow-2xs' : 'text-[#475569]'
                      }`}
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Write
                    </button>
                    <button
                      type="button"
                      onClick={() => setSeqTab('preview')}
                      className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-semibold ${
                        seqTab === 'preview' ? 'bg-white text-[#0f172a] shadow-2xs' : 'text-[#475569]'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Live preview
                    </button>
                  </div>

                  {activeStepIdx > 0 ? (
                    <Button size="sm" variant="danger-outline" onClick={() => removeStep(activeStepIdx)}>
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Remove step
                    </Button>
                  ) : null}
                </div>

                {seqTab === 'edit' ? (
                  <div className="space-y-4">
                    {activeStepIdx > 0 ? (
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Wait min (days)" htmlFor="step-min-d">
                          <Input
                            id="step-min-d"
                            type="number"
                            min={0}
                            value={currentSeqStep.delay_days_min}
                            onChange={(e) => updateStepItem(activeStepIdx, { delay_days_min: Number(e.target.value) })}
                          />
                        </Field>
                        <Field label="Wait max (days)" htmlFor="step-max-d">
                          <Input
                            id="step-max-d"
                            type="number"
                            min={0}
                            value={currentSeqStep.delay_days_max}
                            onChange={(e) => updateStepItem(activeStepIdx, { delay_days_max: Number(e.target.value) })}
                          />
                        </Field>
                      </div>
                    ) : null}

                    <Field
                      label={activeStepIdx === 0 ? 'Subject line' : 'Subject line (leave blank to reply in thread)'}
                      htmlFor="step-subject"
                      error={activeStepIdx === 0 ? errors.subject : ''}
                      required={activeStepIdx === 0}
                    >
                      <Input
                        id="step-subject"
                        value={currentSeqStep.subject}
                        error={activeStepIdx === 0 && Boolean(errors.subject)}
                        placeholder={activeStepIdx === 0 ? 'Quick question for {{company|your team}}' : `Re: ${draft.steps[0]?.subject || 'Email 1 subject'}`}
                        onChange={(e) => updateStepItem(activeStepIdx, { subject: e.target.value })}
                      />
                    </Field>

                    <Field
                      label="Email body"
                      htmlFor="step-body"
                      error={errors.body}
                      required
                    >
                      <div className="mb-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-[#64748b] mr-1">Insert variable:</span>
                        {VARIABLE_CHIPS.map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => insertVariable(chip.token)}
                            className="rounded-full border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#334155] hover:border-[#155eef] hover:text-[#155eef]"
                          >
                            {chip.token.split('|')[0].replace('}}', '')}{'}}'}
                          </button>
                        ))}
                      </div>
                      <Textarea
                        id="step-body"
                        rows={8}
                        value={currentSeqStep.body}
                        error={Boolean(errors.body)}
                        onChange={(e) => updateStepItem(activeStepIdx, { body: e.target.value })}
                      />
                    </Field>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-4 text-[14px]">
                    <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-2.5 text-[12px] text-[#475569]">
                      <span>
                        <strong className="text-[#0f172a]">Subject:</strong>{' '}
                        {activeStepIdx === 0
                          ? renderLocalPreview(currentSeqStep.subject, sampleLead)
                          : currentSeqStep.subject?.trim()
                            ? renderLocalPreview(currentSeqStep.subject, sampleLead)
                            : `Re: ${renderLocalPreview(draft.steps[0]?.subject, sampleLead)}`}
                      </span>
                      <span className="shrink-0">Sample: {sampleLead?.name || 'Maya Chen'}</span>
                    </div>
                    <div className="whitespace-pre-wrap leading-6 text-[#0f172a]">
                      {renderLocalPreview(currentSeqStep.body, sampleLead)}
                    </div>
                    {draft.campaign.include_unsubscribe_footer || draft.campaign.physical_address ? (
                      <div className="border-t border-[#e2e8f0] pt-3 text-[12px] text-[#64748b] space-y-0.5">
                        {draft.campaign.physical_address ? <div>{draft.campaign.physical_address}</div> : null}
                        {draft.campaign.include_unsubscribe_footer ? (
                          <div className="underline">{draft.campaign.unsubscribe_text || 'Unsubscribe'}</div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* STEP 3: LEADS */}
          {step === 3 ? (
            <div className="space-y-5">
              <label className="flex items-center gap-2.5 text-[14px] font-semibold text-[#0f172a] cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifiedOnly}
                  onChange={(e) => setVerifiedOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cbd5e1]"
                />
                Only enroll leads marked as Valid
              </label>

              <Field
                label="Filter by lead lists (leave unchecked to include all lists)"
                help="Global suppression and active-campaign deduplication are always enforced."
              >
                {availableLists.length === 0 ? (
                  <p className="text-[13px] text-[#475569]">
                    No named lists yet. All eligible leads ({leads.length} total in workspace) will be evaluated.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {availableLists.map((list) => {
                      const checked = selectedLists.includes(list);
                      return (
                        <button
                          key={list}
                          type="button"
                          onClick={() =>
                            setSelectedLists((prev) =>
                              checked ? prev.filter((x) => x !== list) : [...prev, list]
                            )
                          }
                          className={`min-h-[36px] rounded-[8px] border px-3 text-[13px] font-medium ${
                            checked
                              ? 'border-[#155eef] bg-[#eff4ff] text-[#155eef]'
                              : 'border-[#cbd5e1] bg-white text-[#334155]'
                          }`}
                        >
                          {list}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Field>

              {previewSummary ? (
                <div className="flex flex-wrap items-center gap-6 border-t border-[#e2e8f0] pt-4 text-[13px]">
                  {alreadyEnrolledCount > 0 ? (
                    <div>
                      <div className="text-[#475569]">Already enrolled</div>
                      <div className="font-[family-name:var(--font-heading)] text-[22px] font-bold tabular-nums text-[#155eef]">
                        {alreadyEnrolledCount}
                      </div>
                    </div>
                  ) : null}
                  <div>
                    <div className="text-[#475569]">{alreadyEnrolledCount > 0 ? 'New to enroll' : 'Eligible to enroll'}</div>
                    <div className="font-[family-name:var(--font-heading)] text-[22px] font-bold tabular-nums text-[#047857]">
                      {eligibleCount ?? 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#475569]">Will be skipped</div>
                    <div className="font-[family-name:var(--font-heading)] text-[22px] font-bold tabular-nums text-[#b45309]">
                      {skippedCount ?? 0}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* STEP 4: SCHEDULE */}
          {step === 4 ? (
            <div className="space-y-5">
              <Field label="Sending days" error={errors.days} required>
                <div className="flex flex-wrap gap-2">
                  {DAYS_OF_WEEK.map((day) => {
                    const active = draft.campaign.sending_days_json.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? draft.campaign.sending_days_json.filter((d) => d !== day)
                            : [...draft.campaign.sending_days_json, day];
                          updateCampaign({ sending_days_json: next });
                        }}
                        className={`min-h-[38px] min-w-[52px] rounded-full border px-3 text-[13px] font-semibold transition-colors ${
                          active
                            ? 'border-[#155eef] bg-[#eff4ff] text-[#155eef]'
                            : 'border-[#cbd5e1] bg-white text-[#475569]'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Window start" htmlFor="sched-start">
                  <Input
                    id="sched-start"
                    type="time"
                    value={draft.campaign.window_start}
                    onChange={(e) => updateCampaign({ window_start: e.target.value })}
                  />
                </Field>
                <Field label="Window end" htmlFor="sched-end">
                  <Input
                    id="sched-end"
                    type="time"
                    value={draft.campaign.window_end}
                    onChange={(e) => updateCampaign({ window_end: e.target.value })}
                  />
                </Field>
                <Field label="Timezone" htmlFor="sched-tz">
                  <Select
                    id="sched-tz"
                    value={draft.campaign.timezone}
                    onChange={(e) => updateCampaign({ timezone: e.target.value })}
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>{tz}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Campaign daily limit" htmlFor="sched-limit" error={errors.daily_limit}>
                  <Input
                    id="sched-limit"
                    type="number"
                    min={1}
                    value={draft.campaign.daily_limit}
                    onChange={(e) => updateCampaign({ daily_limit: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Min delay between sends (sec)" htmlFor="sched-min-delay">
                  <Input
                    id="sched-min-delay"
                    type="number"
                    min={30}
                    value={draft.campaign.min_delay_sec}
                    onChange={(e) => updateCampaign({ min_delay_sec: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Max delay between sends (sec)" htmlFor="sched-max-delay">
                  <Input
                    id="sched-max-delay"
                    type="number"
                    min={60}
                    value={draft.campaign.max_delay_sec}
                    onChange={(e) => updateCampaign({ max_delay_sec: Number(e.target.value) })}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-[14px] text-[#0f172a]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.campaign.stop_on_reply)}
                    onChange={(e) => updateCampaign({ stop_on_reply: e.target.checked })}
                    className="h-4 w-4 rounded border-[#cbd5e1]"
                  />
                  Stop on human reply
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.campaign.stop_on_bounce)}
                    onChange={(e) => updateCampaign({ stop_on_bounce: e.target.checked })}
                    className="h-4 w-4 rounded border-[#cbd5e1]"
                  />
                  Stop on hard bounce
                </label>
              </div>
            </div>
          ) : null}

          {/* STEP 5: REVIEW */}
          {step === 5 ? (
            <div className="space-y-5">
              {reviewWarnings.length > 0 ? (
                <div className="rounded-[10px] border border-[#fde68a] bg-[#fffbeb] p-3.5 space-y-1.5 text-[13px] text-[#92400e]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    Before launching
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {reviewWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <dl className="divide-y divide-[#f1f5f9] text-[14px]">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#475569]">Campaign name</dt>
                  <dd className="font-semibold text-[#0f172a] text-right">{draft.campaign.name || 'Untitled'}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#475569]">Sender mailboxes</dt>
                  <dd className="font-semibold text-[#0f172a] text-right">{draft.campaign.inbox_ids_json.length} selected</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#475569]">Sequence</dt>
                  <dd className="font-semibold text-[#0f172a] text-right">{draft.steps.length} step(s)</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#475569]">Enrolled leads</dt>
                  <dd className="font-semibold text-[#0f172a] text-right">
                    {totalCampaignLeads !== null ? totalCampaignLeads : leads.length}
                    {alreadyEnrolledCount > 0 ? (
                      <span className="ml-1.5 text-[12px] font-normal text-[#64748b]">
                        ({alreadyEnrolledCount} already enrolled)
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#475569]">Schedule</dt>
                  <dd className="text-[#0f172a] text-right">
                    {draft.campaign.sending_days_json.join(', ')} · {draft.campaign.window_start}–{draft.campaign.window_end} ({draft.campaign.timezone})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#475569]">Daily cap &amp; pacing</dt>
                  <dd className="text-[#0f172a] text-right">
                    {draft.campaign.daily_limit}/day · {draft.campaign.min_delay_sec}–{draft.campaign.max_delay_sec}s delay
                  </dd>
                </div>
              </dl>

              <div className="border-t border-[#e2e8f0] pt-4 space-y-2.5">
                <div className="text-[13px] font-semibold text-[#0f172a]">Send a [TEST] email before launching</div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    type="email"
                    placeholder="you@yourdomain.com"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                  />
                  <Button
                    variant="secondary"
                    loading={sendingTest}
                    disabled={!testEmail.includes('@')}
                    onClick={handleSendTest}
                  >
                    <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    Send test
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
    </Modal>
  );
}
