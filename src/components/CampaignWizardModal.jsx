'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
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
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { Field, Input, Select, Textarea } from '@/components/ui/FormControls';
import { runWithToast } from '@/components/ui/Toast';
import RequestError from '@/components/RequestError';
import { TableSkeleton } from '@/components/ui/Skeleton';

const WIZARD_STEPS = [
  { id: 1, title: 'Details' },
  { id: 2, title: 'Sequence' },
  { id: 3, title: 'Leads' },
  { id: 4, title: 'Schedule' },
  { id: 5, title: 'Review' },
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
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [dirty, setDirty] = useState(false);

  const [inboxes, setInboxes] = useState([]);
  const [leads, setLeads] = useState([]);
  const [draft, setDraft] = useState(() => defaultDraft([]));
  const [errors, setErrors] = useState({});

  // Sequence editor mobile tab ('edit' | 'preview') & active step index
  const [seqMode, setSeqMode] = useState('edit');
  const [activeStepIdx, setActiveStepIdx] = useState(0);

  // Lead selection filter
  const [selectedLists, setSelectedLists] = useState([]);
  const [verifiedOnly, setVerifiedOnly] = useState(true);
  const [previewSummary, setPreviewSummary] = useState(null);

  // Test send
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
          setDraft(defaultDraft(loadedInboxes));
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
    setDraft((prev) => ({
      ...prev,
      steps: prev.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const addFollowUpStep = () => {
    setDirty(true);
    setDraft((prev) => {
      const nextNum = prev.steps.length + 1;
      return {
        ...prev,
        steps: [
          ...prev.steps,
          {
            step_number: nextNum,
            delay_days_min: 3,
            delay_days_max: 4,
            subject: '',
            body: '{Hi|Hello} {{first_name|there}},\n\nBumping this up in case it slipped past your inbox.',
            variants_json: [],
          },
        ],
      };
    });
    setActiveStepIdx(draft.steps.length);
  };

  const removeStep = (idx) => {
    if (draft.steps.length <= 1) return;
    setDirty(true);
    setDraft((prev) => ({
      ...prev,
      steps: prev.steps
        .filter((_, i) => i !== idx)
        .map((s, i) => ({ ...s, step_number: i + 1 })),
    }));
    setActiveStepIdx((prev) => Math.max(0, Math.min(prev, draft.steps.length - 2)));
  };

  const validateCurrentStep = (targetStep = step) => {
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

  const runEnrollmentPreview = async () => {
    try {
      const res = await fetch('/api/campaigns/enrollment-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          list_names: selectedLists,
          verification_filter: verifiedOnly ? ['Valid'] : [],
        }),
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
        steps: draft.steps,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(errorText(data, 'Could not save campaign.'));
    const campId = data.campaign?.id || editingCampaignId;

    if (!editingCampaignId && campId && (selectedLists.length > 0 || leads.length > 0)) {
      await fetch(`/api/campaigns/${campId}/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          list_names: selectedLists,
          verification_filter: verifiedOnly ? ['Valid'] : [],
        }),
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
      description: `Launch "${draft.campaign.name}"? Enrolled leads will start receiving emails during your configured sending window.`,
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

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={editingCampaignId ? 'Edit campaign' : 'New campaign'}
      description="Follow the five steps below. Your progress stays saved when moving back and forth."
      size="xl"
      dirty={dirty}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div>
            {step > 1 ? (
              <Button variant="secondary" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={saving || launching}>
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Back
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={handleSaveDraft} loading={saving} disabled={launching}>
              <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Save draft
            </Button>
            {step < 5 ? (
              <Button variant="primary" onClick={goNext} disabled={saving || launching}>
                Next
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ) : (
              <Button variant="primary" onClick={handleLaunch} loading={launching} disabled={saving}>
                <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Launch campaign
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Visible 5-step Progress Bar */}
        <ol className="grid grid-cols-5 gap-1.5 sm:gap-2" aria-label="Campaign setup progress">
          {WIZARD_STEPS.map((ws) => {
            const isCurrent = ws.id === step;
            const isDone = ws.id < step;
            return (
              <li key={ws.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (ws.id < step || validateCurrentStep(step)) setStep(ws.id);
                  }}
                  className={`flex w-full items-center justify-center sm:justify-start gap-2 rounded-[8px] border px-2 py-2 text-[12px] sm:text-[13px] font-semibold transition-colors ${
                    isCurrent
                      ? 'border-[#155eef] bg-[#eff4ff] text-[#155eef]'
                      : isDone
                        ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]'
                        : 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]'
                  }`}
                >
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold">
                    {isDone ? <Check className="h-3 w-3" strokeWidth={2.2} /> : ws.id}
                  </span>
                  <span className="hidden sm:inline truncate">{ws.title}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {loadError ? (
          <RequestError error={loadError} />
        ) : loading ? (
          <TableSkeleton rows={4} />
        ) : (
          <>
            {/* STEP 1: DETAILS */}
            {step === 1 ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Field label="Campaign name" htmlFor="camp-name" error={errors.name} required className="md:col-span-2">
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
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {inboxes.map((inbox) => {
                        const checked = draft.campaign.inbox_ids_json.includes(inbox.id);
                        return (
                          <label
                            key={inbox.id}
                            className={`flex items-center justify-between gap-2 rounded-[8px] border p-3 cursor-pointer ${
                              checked ? 'border-[#155eef] bg-[#eff4ff]' : 'border-[#e2e8f0] bg-white'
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

            {/* STEP 2: SEQUENCE (Live preview beside editor on desktop, tab on mobile) */}
            {step === 2 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {draft.steps.map((s, idx) => (
                      <button
                        key={s.step_number}
                        type="button"
                        onClick={() => setActiveStepIdx(idx)}
                        className={`min-h-[34px] rounded-[8px] border px-3 text-[13px] font-semibold ${
                          idx === activeStepIdx
                            ? 'border-[#155eef] bg-[#eff4ff] text-[#155eef]'
                            : 'border-[#e2e8f0] bg-white text-[#334155]'
                        }`}
                      >
                        Step {s.step_number}
                      </button>
                    ))}
                    <Button size="sm" variant="secondary" onClick={addFollowUpStep}>
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Add follow-up
                    </Button>
                  </div>

                  {/* Mobile Edit/Preview switch */}
                  <div className="inline-flex rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] p-0.5 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setSeqMode('edit')}
                      className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-semibold ${
                        seqMode === 'edit' ? 'bg-white text-[#0f172a] shadow-2xs' : 'text-[#475569]'
                      }`}
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setSeqMode('preview')}
                      className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-semibold ${
                        seqMode === 'preview' ? 'bg-white text-[#0f172a] shadow-2xs' : 'text-[#475569]'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Preview
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  {/* Editor Pane */}
                  <div className={`space-y-4 ${seqMode === 'preview' ? 'hidden lg:block' : ''}`}>
                    {activeStepIdx > 0 ? (
                      <div className="flex flex-wrap items-end justify-between gap-3 rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
                        <div className="grid grid-cols-2 gap-3 flex-1 min-w-[200px]">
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
                        <Button size="sm" variant="danger-outline" onClick={() => removeStep(activeStepIdx)}>
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Remove
                        </Button>
                      </div>
                    ) : null}

                    <Field
                      label={activeStepIdx === 0 ? 'Subject line' : 'Subject line (leave blank to reply in same thread)'}
                      htmlFor="step-subject"
                      error={activeStepIdx === 0 ? errors.subject : ''}
                      required={activeStepIdx === 0}
                    >
                      <Input
                        id="step-subject"
                        value={currentSeqStep.subject}
                        error={activeStepIdx === 0 && Boolean(errors.subject)}
                        placeholder={activeStepIdx === 0 ? 'Quick question for {{company|your team}}' : `Re: ${draft.steps[0]?.subject || 'Step 1 subject'}`}
                        onChange={(e) => updateStepItem(activeStepIdx, { subject: e.target.value })}
                      />
                    </Field>

                    <Field
                      label="Email body"
                      htmlFor="step-body"
                      error={errors.body}
                      help="Supports {{first_name|there}}, {{company|your team}}, and {Hi|Hello|Hey} spintax."
                      required
                    >
                      <Textarea
                        id="step-body"
                        rows={8}
                        value={currentSeqStep.body}
                        error={Boolean(errors.body)}
                        onChange={(e) => updateStepItem(activeStepIdx, { body: e.target.value })}
                      />
                    </Field>
                  </div>

                  {/* Live Preview Pane */}
                  <div className={`rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4 space-y-3 ${seqMode === 'edit' ? 'hidden lg:block' : ''}`}>
                    <div className="flex items-center justify-between text-[12px] font-semibold text-[#475569]">
                      <span>Live preview</span>
                      <span>Sample: {sampleLead?.name || 'Maya Chen'}</span>
                    </div>
                    <div className="rounded-[10px] border border-[#e2e8f0] bg-white p-4 space-y-3 text-[14px]">
                      <div className="border-b border-[#f1f5f9] pb-2.5 text-[13px] text-[#475569] space-y-1">
                        <div>
                          <strong className="text-[#0f172a]">Subject:</strong>{' '}
                          {activeStepIdx === 0
                            ? renderLocalPreview(currentSeqStep.subject, sampleLead)
                            : currentSeqStep.subject?.trim()
                              ? renderLocalPreview(currentSeqStep.subject, sampleLead)
                              : `Re: ${renderLocalPreview(draft.steps[0]?.subject, sampleLead)}`}
                        </div>
                      </div>
                      <div className="whitespace-pre-wrap leading-6 text-[#0f172a]">
                        {renderLocalPreview(currentSeqStep.body, sampleLead)}
                      </div>
                      {draft.campaign.include_unsubscribe_footer || draft.campaign.physical_address ? (
                        <div className="border-t border-[#f1f5f9] pt-3 text-[12px] text-[#64748b] space-y-0.5">
                          {draft.campaign.physical_address ? <div>{draft.campaign.physical_address}</div> : null}
                          {draft.campaign.include_unsubscribe_footer ? (
                            <div className="underline">{draft.campaign.unsubscribe_text || 'Unsubscribe'}</div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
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
                  <div className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-4 grid grid-cols-2 gap-3 sm:grid-cols-3 text-[13px]">
                    <div>
                      <div className="text-[#475569]">Eligible to enroll</div>
                      <div className="text-[20px] font-bold tabular-nums text-[#047857]">
                        {previewSummary.eligible_count ?? previewSummary.enrolled_count ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#475569]">Will be skipped</div>
                      <div className="text-[20px] font-bold tabular-nums text-[#b45309]">
                        {previewSummary.skipped_count ?? 0}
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
                          className={`min-h-[38px] min-w-[52px] rounded-[8px] border px-3 text-[13px] font-semibold ${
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

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
                  <Field label="Timezone mode" htmlFor="sched-tz-mode">
                    <Select
                      id="sched-tz-mode"
                      value={draft.campaign.timezone_mode}
                      onChange={(e) => updateCampaign({ timezone_mode: e.target.value })}
                    >
                      <option value="fixed">Fixed campaign timezone</option>
                      <option value="lead">Use each lead’s timezone when set</option>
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
                  <Field label="Auto-pause bounce threshold (%)" htmlFor="sched-bounce">
                    <Input
                      id="sched-bounce"
                      type="number"
                      min={1}
                      max={50}
                      value={draft.campaign.bounce_threshold_pct}
                      onChange={(e) => updateCampaign({ bounce_threshold_pct: Number(e.target.value) })}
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
                <dl className="grid grid-cols-1 gap-4 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-5 sm:grid-cols-2 text-[14px]">
                  <div>
                    <dt className="text-[12px] font-semibold uppercase tracking-wider text-[#64748b]">Campaign</dt>
                    <dd className="mt-1 font-semibold text-[#0f172a]">{draft.campaign.name || 'Untitled'}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] font-semibold uppercase tracking-wider text-[#64748b]">Sender inboxes</dt>
                    <dd className="mt-1 font-semibold text-[#0f172a]">{draft.campaign.inbox_ids_json.length} selected</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] font-semibold uppercase tracking-wider text-[#64748b]">Sequence steps</dt>
                    <dd className="mt-1 font-semibold text-[#0f172a]">{draft.steps.length} step(s)</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] font-semibold uppercase tracking-wider text-[#64748b]">Schedule</dt>
                    <dd className="mt-1 text-[#0f172a]">
                      {draft.campaign.sending_days_json.join(', ')} · {draft.campaign.window_start}–{draft.campaign.window_end} ({draft.campaign.timezone})
                    </dd>
                  </div>
                </dl>

                <div className="rounded-[12px] border border-[#e2e8f0] bg-white p-4 space-y-3">
                  <div className="text-[14px] font-semibold text-[#0f172a]">Send a [TEST] email before launching</div>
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
      </div>
    </Modal>
  );
}
