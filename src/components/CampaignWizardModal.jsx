'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  Save,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { classifyTestSendFailure, generateUuid } from '@/lib/idempotency';
import { useWorkspaceStore } from '@/lib/store/workspace-store';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import { Field, Input, Select, Textarea } from '@/components/ui/FormControls';
import { notify, runWithToast } from '@/components/ui/Toast';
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
  outboundSendingEnabled = true,
  onCompleted,
}) {
  const confirm = useConfirm();
  const [step, setStep] = useState(1);
  const [stepDir, setStepDir] = useState('forward');
  const [loading, setLoading] = useState(false);

  const navigateToStep = (nextStep) => {
    setStep((prev) => {
      const target = typeof nextStep === 'function' ? nextStep(prev) : nextStep;
      const clamped = Math.max(1, Math.min(5, target));
      if (clamped !== prev) {
        setStepDir(clamped > prev ? 'forward' : 'backward');
      }
      return clamped;
    });
  };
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
  const [targetingDirty, setTargetingDirty] = useState(false);
  const [previewSummary, setPreviewSummary] = useState(null);

  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testOutcome, setTestOutcome] = useState(null);
  const [savedCampaignId, setSavedCampaignId] = useState(editingCampaignId || null);
  const pendingTestRequestIdRef = useRef(null);
  const submitBusyRef = useRef(false);

  const effectiveCampaignId = editingCampaignId || savedCampaignId;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError('');
      setStep(1);
      setStepDir('forward');
      setErrors({});
      setDirty(false);
      setTargetingDirty(false);
      setActiveStepIdx(0);
      setSeqTab('edit');
      setTestOutcome(null);
      pendingTestRequestIdRef.current = null;
      submitBusyRef.current = false;
      setSavedCampaignId(editingCampaignId || null);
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
          const loadedCampaign = payloads[2].campaign;
          setDraft({
            campaign: {
              ...defaultDraft(loadedInboxes).campaign,
              ...loadedCampaign,
              inbox_ids_json: loadedCampaign.inbox_ids_json || [],
              sending_days_json: loadedCampaign.sending_days_json || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            },
            steps: payloads[2].steps?.length ? payloads[2].steps : defaultDraft(loadedInboxes).steps,
          });
          // Restore saved lead targeting when editing an existing draft
          const savedFilter = loadedCampaign.lead_filter_json && typeof loadedCampaign.lead_filter_json === 'object'
            ? loadedCampaign.lead_filter_json
            : {};
          setSelectedLists(Array.isArray(savedFilter.list_names) ? savedFilter.list_names : []);
          if (Array.isArray(savedFilter.verification_allowed) && savedFilter.verification_allowed.length > 0) {
            const lower = savedFilter.verification_allowed.map((v) => String(v).toLowerCase());
            setVerifiedOnly(lower.length === 1 && lower[0] === 'valid');
          } else {
            setVerifiedOnly(true);
          }
        } else {
          const saved = useWorkspaceStore.getState().loadWizardDraft();
          if (saved?.draft?.campaign && Array.isArray(saved?.draft?.steps) && saved.draft.steps.length > 0) {
            setDraft(saved.draft);
            setStep(Number(saved.step) >= 1 && Number(saved.step) <= 5 ? Number(saved.step) : 1);
            if (saved.savedCampaignId) setSavedCampaignId(saved.savedCampaignId);
            if (Array.isArray(saved.selectedLists)) setSelectedLists(saved.selectedLists);
            if (typeof saved.verifiedOnly === 'boolean') setVerifiedOnly(saved.verifiedOnly);
            setDirty(true);
          } else {
            setDraft(defaultDraft(loadedInboxes));
            setSelectedLists([]);
            setVerifiedOnly(true);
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
    if (!isOpen || editingCampaignId || loading || (!dirty && !savedCampaignId)) return;
    useWorkspaceStore.getState().saveWizardDraft({
      draft,
      step,
      savedCampaignId,
      selectedLists,
      verifiedOnly,
    });
  }, [isOpen, editingCampaignId, loading, dirty, draft, step, savedCampaignId, selectedLists, verifiedOnly]);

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

  const focusFieldById = (fieldId) => {
    if (!fieldId || typeof document === 'undefined') return;
    setTimeout(() => {
      const el = document.getElementById(fieldId);
      if (el && typeof el.focus === 'function') {
        el.focus();
      }
    }, 30);
  };

  const checkStepErrors = (targetStep, { requirePhysicalAddress = false } = {}) => {
    const errs = {};
    let firstFieldId = '';
    if (targetStep === 1) {
      if (!draft.campaign.name.trim()) {
        errs.name = 'Give this campaign a name.';
        firstFieldId = firstFieldId || 'camp-name';
      }
      if (!draft.campaign.inbox_ids_json.length) {
        errs.inboxes = 'Select at least one sender mailbox.';
        firstFieldId = firstFieldId || 'camp-inboxes-list';
      }
      if (requirePhysicalAddress && !draft.campaign.physical_address?.trim()) {
        errs.physical_address = 'Physical mailing address is required before launching.';
        firstFieldId = firstFieldId || 'camp-address';
      }
    }
    if (targetStep === 2) {
      if (!draft.steps[0]?.subject?.trim()) {
        errs.subject = 'Step 1 requires a subject line.';
        firstFieldId = firstFieldId || 'step-subject';
      }
      if (draft.steps.some((s) => !s.body?.trim())) {
        errs.body = 'Every step needs an email body.';
        firstFieldId = firstFieldId || 'step-body';
      }
    }
    if (targetStep === 4) {
      if (!draft.campaign.sending_days_json.length) {
        errs.days = 'Pick at least one sending day.';
        firstFieldId = firstFieldId || 'sched-day-Mon';
      }
      if (Number(draft.campaign.daily_limit) < 1) {
        errs.daily_limit = 'Daily limit must be at least 1.';
        firstFieldId = firstFieldId || 'sched-limit';
      }
    }
    return { errs, firstFieldId };
  };

  const validateSteps = (stepList, { requirePhysicalAddress = false, announce = true } = {}) => {
    for (const target of stepList) {
      const { errs, firstFieldId } = checkStepErrors(target, { requirePhysicalAddress });
      const messages = Object.values(errs);
      if (messages.length > 0) {
        setErrors(errs);
        if (target !== step) navigateToStep(target);
        if (target === 2) {
          setSeqTab('edit');
          if (errs.subject) setActiveStepIdx(0);
          else if (errs.body) {
            const badIdx = draft.steps.findIndex((s) => !s.body?.trim());
            if (badIdx >= 0) setActiveStepIdx(badIdx);
          }
        }
        focusFieldById(firstFieldId);
        if (announce && target !== step) {
          notify('err', messages[0]);
        }
        return false;
      }
    }
    setErrors({});
    return true;
  };

  const validateCurrentStep = (targetStep) => validateSteps([targetStep], { announce: false });

  const goNext = () => {
    if (!validateCurrentStep(step)) return;
    navigateToStep((s) => s + 1);
  };

  const buildTargetingPayload = () => {
    const payload = {
      verification_allowed: verifiedOnly ? ['Valid'] : ['Valid', 'Risky', 'Unverified'],
    };
    if (selectedLists.length > 0) {
      payload.list_names = selectedLists;
    }
    if (effectiveCampaignId) {
      payload.campaign_id = effectiveCampaignId;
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

  const persistCampaign = async ({ enrollLeads = true } = {}) => {
    const url = effectiveCampaignId ? `/api/campaigns/${effectiveCampaignId}` : '/api/campaigns';
    const method = effectiveCampaignId ? 'PATCH' : 'POST';
    const payload = {
      ...draft.campaign,
      inbox_ids: draft.campaign.inbox_ids_json,
      sending_days: draft.campaign.sending_days_json,
      steps: draft.steps.map((s) => ({
        ...s,
        variants: s.variants_json || s.variants || [],
      })),
    };
    if (!editingCampaignId || targetingDirty) {
      payload.lead_filter = buildTargetingPayload();
    }

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(errorText(data, 'Could not save campaign.'));
    const campId = data.campaign?.id || effectiveCampaignId;

    if (campId && !editingCampaignId) {
      setSavedCampaignId(campId);
      useWorkspaceStore.getState().saveWizardDraft({
        draft,
        step,
        savedCampaignId: campId,
        selectedLists,
        verifiedOnly,
      });
    }

    // Only enroll leads for a new campaign or when the user explicitly edited Step 3 targeting
    const shouldEnroll = enrollLeads && campId && (!editingCampaignId || targetingDirty) && (selectedLists.length > 0 || leads.length > 0);
    if (shouldEnroll) {
      const enrollRes = await fetch(`/api/campaigns/${campId}/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTargetingPayload()),
      });
      const enrollData = await enrollRes.json().catch(() => ({}));
      if (!enrollRes.ok) {
        throw new Error(errorText(enrollData, 'Campaign draft was saved, but lead enrollment failed. Please retry.'));
      }
    }
    return campId;
  };

  const handleSaveDraft = async () => {
    if (submitBusyRef.current) return;
    if (!validateSteps([1, 2, 4])) return;
    submitBusyRef.current = true;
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
    } catch {
      // toast already shown by runWithToast
    } finally {
      submitBusyRef.current = false;
      setSaving(false);
    }
  };

  const handleLaunch = async () => {
    if (submitBusyRef.current) return;
    if (!validateSteps([1, 2, 4], { requirePhysicalAddress: true })) return;
    const approved = await confirm({
      title: 'Launch campaign?',
      description: outboundSendingEnabled
        ? `Enrolled leads in "${draft.campaign.name}" will begin receiving emails during your configured sending window.`
        : `Safe mode is active (outbound sending is disabled on the server). "${draft.campaign.name}" will be marked running, but no emails will be sent until outbound sending is enabled.`,
      confirmLabel: 'Launch campaign',
    });
    if (!approved) return;

    submitBusyRef.current = true;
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
        outboundSendingEnabled
          ? 'Campaign launched.'
          : 'Campaign set to running (safe mode: outbound sending is disabled on the server).'
      );
    } catch {
      // toast already shown by runWithToast; savedCampaignId is preserved for retry
    } finally {
      submitBusyRef.current = false;
      setLaunching(false);
    }
  };

  const handleSendTest = async () => {
    const cleaned = testEmail.trim();
    if (!cleaned || !cleaned.includes('@')) {
      setTestOutcome({ ok: false, message: 'Enter a valid recipient email address.' });
      return;
    }
    setSendingTest(true);
    setTestOutcome(null);
    const requestId = pendingTestRequestIdRef.current || generateUuid();
    pendingTestRequestIdRef.current = requestId;
    try {
      await runWithToast(
        'Sending test email…',
        async () => {
          const campId = await persistCampaign();
          const res = await fetch(`/api/campaigns/${campId}/test-send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to_email: cleaned,
              request_id: requestId,
              step_number: 1,
              inbox_id: draft.campaign.inbox_ids_json?.[0] || undefined,
              subject: draft.steps[0]?.subject,
              body: draft.steps[0]?.body,
              physical_address: draft.campaign.physical_address,
              include_unsubscribe_footer: Boolean(draft.campaign.include_unsubscribe_footer),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const { message, shouldResetRequestId } = classifyTestSendFailure(res.status, data);
            if (shouldResetRequestId) pendingTestRequestIdRef.current = null;
            setTestOutcome({ ok: false, message });
            throw new Error(message);
          }
          pendingTestRequestIdRef.current = null;
          setTestOutcome({ ok: true, message: `Sent [TEST] email to ${cleaned}.` });
        },
        `Sent [TEST] email to ${cleaned}.`
      );
    } catch {
      // toast and inline testOutcome already updated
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
      warnings.push({
        text: 'No physical mailing address is set for the compliance footer.',
        actionLabel: 'Fix in Details',
        step: 1,
        fieldId: 'camp-address',
      });
    }
    if (!draft.campaign.include_unsubscribe_footer) {
      warnings.push({
        text: 'Visible one-click unsubscribe footer is turned off.',
        actionLabel: 'Review Details',
        step: 1,
        fieldId: 'camp-unsub',
      });
    }
    if (totalCampaignLeads === 0 && !editingCampaignId) {
      warnings.push({
        text: '0 eligible leads match your current filter. Import or adjust lead filters before launching.',
        actionLabel: 'Review Leads',
        step: 3,
      });
    }
    return warnings;
  }, [draft.campaign.physical_address, draft.campaign.include_unsubscribe_footer, totalCampaignLeads, editingCampaignId]);

  const skipBreakdown = useMemo(() => {
    const s = previewSummary?.skipped;
    if (!s || typeof s !== 'object') return [];
    const items = [];
    if (Number(s.unverified_or_invalid || 0) > 0) {
      items.push(`${s.unverified_or_invalid} unverified or invalid`);
    }
    if (Number(s.suppressed || 0) > 0) {
      items.push(`${s.suppressed} on suppression list`);
    }
    if (Number(s.active_in_other_campaign || 0) > 0) {
      items.push(`${s.active_in_other_campaign} already in another active campaign`);
    }
    return items;
  }, [previewSummary]);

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
                if (ws.id <= step) {
                  navigateToStep(ws.id);
                  return;
                }
                const stepsToCheck = [];
                for (let s = step; s < ws.id; s += 1) stepsToCheck.push(s);
                if (validateSteps(stepsToCheck)) navigateToStep(ws.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-semibold transition-colors duration-[var(--of-dur-fast)] ${
                isCurrent
                  ? 'bg-[#eff4ff] text-[#155eef]'
                  : isDone
                    ? 'text-[#047857] hover:bg-[#f8fafc]'
                    : 'text-[#64748b] hover:bg-[#f8fafc]'
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold transition-colors duration-[var(--of-dur-fast)] ${
                  isCurrent
                    ? 'bg-[#155eef] text-white'
                    : isDone
                      ? 'bg-[#047857] text-white of-check-pop'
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
      discardDescription={
        !editingCampaignId && savedCampaignId
          ? 'Unsaved edits will be discarded, but the draft already saved by Send test will remain in Campaigns.'
          : 'Your unsaved campaign setup will be lost.'
      }
      footerClassName="justify-between"
      footer={
        <>
          <div>
            {step > 1 ? (
              <Button variant="secondary" onClick={() => navigateToStep((s) => s - 1)} disabled={saving || launching}>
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
        <div className="of-content-reveal">
          <div key={step} className={stepDir === 'backward' ? 'of-step-backward' : 'of-step-forward'}>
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
                  error={errors.physical_address}
                  help="Required before launch; shown in the email footer for compliance."
                >
                  <Input
                    id="camp-address"
                    placeholder="100 Main St, Austin, TX 78701"
                    value={draft.campaign.physical_address}
                    error={Boolean(errors.physical_address)}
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
                  <div id="camp-inboxes-list" tabIndex={-1} className="divide-y divide-[#f1f5f9] rounded-[10px] border border-[#e2e8f0]">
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
                  <Tabs
                    items={[
                      { value: 'edit', label: 'Write' },
                      { value: 'preview', label: 'Live preview' },
                    ]}
                    value={seqTab}
                    onChange={setSeqTab}
                    ariaLabel="Email editor mode"
                  />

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

                    {activeStepIdx === 0 ? (
                      <Field
                        label="Subject line"
                        htmlFor="step-subject"
                        error={errors.subject}
                        required
                      >
                        <Input
                          id="step-subject"
                          value={currentSeqStep.subject}
                          error={Boolean(errors.subject)}
                          placeholder="Quick question for {{company|your team}}"
                          onChange={(e) => updateStepItem(activeStepIdx, { subject: e.target.value })}
                        />
                      </Field>
                    ) : (
                      <Field
                        label="Subject line (same-thread follow-up)"
                        htmlFor="step-subject"
                        hint="Follow-ups always reply in the same thread using Email 1's subject so replies stay grouped."
                      >
                        <Input
                          id="step-subject"
                          value={`Re: ${draft.steps[0]?.subject || 'Email 1 subject'}`}
                          readOnly
                          disabled
                        />
                      </Field>
                    )}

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
                  onChange={(e) => {
                    setVerifiedOnly(e.target.checked);
                    setTargetingDirty(true);
                    setDirty(true);
                  }}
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
                          onClick={() => {
                            setSelectedLists((prev) =>
                              checked ? prev.filter((x) => x !== list) : [...prev, list]
                            );
                            setTargetingDirty(true);
                            setDirty(true);
                          }}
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
                <div className="space-y-2.5 border-t border-[#e2e8f0] pt-4 text-[13px]">
                  <div className="flex flex-wrap items-center gap-6">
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
                  {skipBreakdown.length > 0 ? (
                    <p className="text-[12px] text-[#64748b]">
                      Skipped reasons: {skipBreakdown.join(' · ')}.
                    </p>
                  ) : null}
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
                        id={`sched-day-${day}`}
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
              {!outboundSendingEnabled ? (
                <div role="status" className="rounded-[10px] border border-[#fde68a] bg-[#fffbeb] p-3.5 text-[13px] text-[#92400e]">
                  <strong>Safe mode is active:</strong> Outbound sending is disabled on the server. Launching will mark this campaign as running, but no emails will be sent until outbound sending is enabled.
                </div>
              ) : null}

              {reviewWarnings.length > 0 ? (
                <div className="rounded-[10px] border border-[#fde68a] bg-[#fffbeb] p-3.5 space-y-2 text-[13px] text-[#92400e]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    Before launching
                  </div>
                  <ul className="space-y-1.5">
                    {reviewWarnings.map((w) => (
                      <li key={w.text} className="flex flex-wrap items-center justify-between gap-2">
                        <span>• {w.text}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigateToStep(w.step);
                            if (w.fieldId) focusFieldById(w.fieldId);
                          }}
                          className="shrink-0 font-semibold text-[#155eef] hover:underline"
                        >
                          {w.actionLabel} →
                        </button>
                      </li>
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
                    onChange={(e) => {
                      setTestEmail(e.target.value);
                      pendingTestRequestIdRef.current = null;
                      if (testOutcome) setTestOutcome(null);
                    }}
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
                {testOutcome ? (
                  <div
                    role="status"
                    className={`of-feedback-in flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-[13px] ${
                      testOutcome.ok
                        ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]'
                        : 'border-[#fecdd3] bg-[#fff1f2] text-[#9f1239]'
                    }`}
                  >
                    {testOutcome.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{testOutcome.message}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          </div>
        </div>
      )}
    </Modal>
  );
}
