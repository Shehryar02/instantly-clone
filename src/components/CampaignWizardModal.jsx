'use client';
import { useConfirm } from './ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch, requestJson } from '@/lib/api/client';

import RequestError from './RequestError';
import EnrollmentReport from './EnrollmentReport';
import { formatEnrollmentResult } from '@/lib/campaigns/enrollment-summary';
import React, { useState, useEffect, useMemo, useRef } from 'react';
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

export default function CampaignWizardModal({
  isOpen,
  onClose,
  editingCampaignId = null,
  onCompleted,
  onNotify,
}) {
  const confirm = useConfirm();
  const [wizardStep, setWizardStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const notify = (type, text) => { if (type === 'err') setActionError(text); onNotify?.(type, text); };
  const [retry, setRetry] = useState(0);
  const [savedCampaignId, setSavedCampaignId] = useState(editingCampaignId);
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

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
  const [enrollmentPlan, setEnrollmentPlan] = useState(null);

  // Step 2: Preview & test send state
  const [previewStepNum, setPreviewStepNum] = useState(1);
  const [previewLeadId, setPreviewLeadId] = useState('');
  const [previewLeadQuery, setPreviewLeadQuery] = useState('');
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
      setLoadError('');
      setWizardStep(1);
      setPreviewResult(null);
      try {
        const [inbRes, leadsRes] = await Promise.all([fetch('/api/inboxes'), fetch('/api/leads')]);
        const [inbData, leadsData] = await Promise.all([inbRes.json(), leadsRes.json()]);
        if (!inbRes.ok || !leadsRes.ok) throw new Error(inbData.error || leadsData.error || 'Unable to load campaign setup');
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
          if (!campRes.ok || !clRes.ok) throw new Error(campData.error || clData.error || 'Unable to load campaign');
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
        if (existingCamp?.lead_filter_json?.lead_ids) {
          setTargetMode('manual');
          setSelectedLeadIds(new Set(existingCamp.lead_filter_json.lead_ids));
        } else setSelectedLeadIds(new Set());
        setAllowRisky(existingCamp?.lead_filter_json?.verification_allowed?.includes('Risky') || false);
        setLeadSearch('');
      } catch (err) {
        if (!cancelled) setLoadError(err.message || 'Failed to load wizard data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    Promise.resolve().then(() => { if (!cancelled) load(); });
    return () => {
      cancelled = true;
    };
  }, [isOpen, editingCampaignId, onNotify, retry]);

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
      if (targetMode === 'list') {
        return selectedLists.has(l.list_name);
      }
      if (targetMode === 'manual') {
        return selectedLeadIds.has(l.id);
      }
      return true;
    });
  }, [sheetLeads, allowRisky, targetMode, selectedLists, selectedLeadIds]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const verificationAllowed = allowRisky ? ['Valid', 'Risky'] : ['Valid'];
    const targeting = targetMode === 'list'
      ? { list_names: Array.from(selectedLists), verification_allowed: verificationAllowed }
      : targetMode === 'manual'
        ? { lead_ids: Array.from(selectedLeadIds), verification_allowed: verificationAllowed }
        : { verification_allowed: verificationAllowed };
    const handle = setTimeout(async () => {
      try {
        const res = await fetch('/api/campaigns/enrollment-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...targeting, campaign_id: savedCampaignId || '' }),
        });
        const data = await res.json();
        if (res.ok) setEnrollmentPlan(data);
      } catch {
        setEnrollmentPlan(null);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [isOpen, allowRisky, targetMode, selectedLists, selectedLeadIds, savedCampaignId, sheetLeads]);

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
    if (previewLoading) return;
    setPreviewResult(null);
    setPreviewLoading(true);
    try {
      const data = await requestJson('/api/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign: draft, steps, step_number: previewStepNum,
          lead: sheetLeads.find((lead) => lead.id === previewLeadId) || { first_name: 'Alex', business: 'Acme Labs', email: 'preview@example.com' } }),
      });
      setPreviewResult(data);

    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleTestSend = async () => {
    if (!testEmail.trim()) return;
    if (!savedCampaignId) {
      notify('err', 'Save as Draft first (at Step 4) to send a live test email.');
      return;
    }
    if (testSending) return;
    setActionError('');
    if (!await confirm({ title: 'Send test email?', description: `An actual test email will be sent to ${testEmail.trim()}.`, confirmLabel: 'Send test email' })) return;
    setTestSending(true);
    try {
      const activeStep = steps[previewStepNum - 1] || steps[0];
      const res = await fetch(`/api/campaigns/${savedCampaignId}/test-send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          to_email: testEmail.trim(),
          inbox_id: testInboxId || undefined,
          step_number: previewStepNum,
          lead_id: previewLeadId || undefined,
          subject: activeStep?.subject,
          first_subject: steps[0]?.subject,
          body: activeStep?.body,
          include_unsubscribe_footer: Boolean(draft?.include_unsubscribe_footer),
          physical_address: draft?.physical_address || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Test send failed'));
      onNotify?.('ok', `Test email sent from ${data.from} to ${data.to}`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Test send failed');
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

  const goToStep = (next) => {
    if (submitting || loading || loadError) return;
    setActionError('');
    if (next > wizardStep) {
      if (!draft?.name?.trim()) { setActionError('Enter a campaign name before continuing.'); setWizardStep(1); return; }
      if (targetMode === 'list' && !selectedLists.size) { setActionError('Select at least one lead list.'); setWizardStep(1); return; }
      if (targetMode === 'manual' && !selectedLeadIds.size && !existingEnrolledCount) { setActionError('Select at least one lead.'); setWizardStep(1); return; }
      if (next > 2 && (!steps[0]?.subject?.trim() || steps.some((step) => !step.body?.trim()))) { setActionError('Add a subject to the first email and a body to every email.'); setWizardStep(2); return; }
      if (next > 3 && (!(draft.sending_days_json || []).length || draft.window_end <= draft.window_start || Number(draft.max_delay_sec) < Number(draft.min_delay_sec))) { setActionError('Check sending days, hours and delay range.'); setWizardStep(3); return; }
    }
    setWizardStep(next);
  };

  const handleFinish = async (shouldLaunch, keepOpen = false) => {
    setActionError('');
    if (submittingRef.current || testSending) return;
    if (targetMode === 'list' && !selectedLists.size) { notify('err', 'Select at least one lead list.'); setWizardStep(1); return; }
    if (!draft?.name?.trim()) {
      notify('err', 'Please enter a campaign name in Step 1.');
      setWizardStep(1);
      return;
    }
    if (!steps[0]?.subject?.trim() || !steps[0]?.body?.trim()) {
      notify('err', 'Step 1 needs both a subject and an email body.');
      setWizardStep(2);
      return;
    }
    if (shouldLaunch) {
      if ((draft.inbox_ids_json || []).length === 0) {
        notify('err', 'Select at least one active sender inbox in Step 3 before launching.');
        setWizardStep(3);
        return;
      }
      if (!draft.physical_address?.trim()) {
        notify('err', 'Enter your physical mailing address in Step 3 for compliance.');
        setWizardStep(3);
        return;
      }
    }

    if (shouldLaunch && eligibleLeadsPreview.length === 0 && existingEnrolledCount === 0) {
      notify('err', 'No eligible leads to email. Mark leads Valid, or include Risky, before launch.');
      setWizardStep(1);
      return;
    }

    const previewText = formatEnrollmentResult(enrollmentPlan || { added: eligibleLeadsPreview.length, skipped: {} });
    if (!await confirm({ title: shouldLaunch ? (scheduledAt ? 'Schedule campaign?' : 'Launch campaign?') : 'Save campaign?', description: shouldLaunch ? `Save and ${scheduledAt ? 'schedule' : 'launch'} "${draft.name}"? ${previewText.added} leads will be enrolled and ${previewText.total} will be skipped. Emails send only while the worker is running and inside the sending window.` : `Save "${draft.name}". ${previewText.added} leads will be enrolled and ${previewText.total} will be skipped.`, confirmLabel: shouldLaunch ? (scheduledAt ? 'Schedule campaign' : 'Launch campaign') : 'Save campaign' })) return;
    submittingRef.current = true;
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
          delay_days_min: idx === 0 || s.delay_unit === 'hours' ? 0 : Number(s.delay_days_min ?? 2),
          delay_days_max: idx === 0 || s.delay_unit === 'hours' ? 0 : Number(s.delay_days_max ?? 4),
          delay_hours_min: idx === 0 || s.delay_unit !== 'hours' ? 0 : Number(s.delay_days_min ?? 2),
          delay_hours_max: idx === 0 || s.delay_unit !== 'hours' ? 0 : Number(s.delay_days_max ?? 4),
          subject: idx === 0 ? s.subject : '',
          body: s.body,
          variants: s.variants_json || [],
        })),
      };

      let campId = savedCampaignId;
      if (campId) {
        const res = await fetch(`/api/campaigns/${campId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(errorText(data, 'Failed to update campaign'));
      } else {
        const res = await fetch('/api/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(errorText(data, 'Failed to create campaign'));
        campId = data.campaign.id;
        setSavedCampaignId(campId);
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
        if (!assignRes.ok) throw new Error(errorText(assignData, 'Campaign saved, but enrollment failed. Retry to finish.'));
        if (assignRes.ok) {
          setEnrollmentPlan(assignData);
          const summary = formatEnrollmentResult(assignData);
          assignSummary = ` (${summary.added} enrolled, ${summary.total} skipped${summary.names.length ? `: ${summary.names.join(', ')}` : ''})`;
        }
      }

      if (shouldLaunch) {
        const launchRes = await fetch(`/api/campaigns/${campId}/launch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(scheduledAt ? { scheduled_at: new Date(scheduledAt).toISOString() } : {}),
        });
        const launchData = await launchRes.json();
        if (!launchRes.ok && launchRes.status === 422 && launchData.error?.code === 'preflight') {
          const skip = await confirm({
            title: 'Skip leads with missing variables?',
            description: errorText(launchData, 'Some leads are missing template variables.'),
            confirmLabel: 'Skip those leads and launch',
          });
          if (!skip) throw new Error(errorText(launchData, 'Failed to launch campaign'));
          const retry = await fetch(`/api/campaigns/${campId}/launch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...(scheduledAt ? { scheduled_at: new Date(scheduledAt).toISOString() } : {}), skip_problem_leads: true }),
          });
          const retryData = await retry.json();
          if (!retry.ok) throw new Error(errorText(retryData, 'Failed to launch campaign'));
        } else if (!launchRes.ok) throw new Error(errorText(launchData, 'Failed to launch campaign'));
        onNotify?.('ok', `Campaign "${draft.name}" ${scheduledAt ? 'scheduled' : 'launched'}${assignSummary}!`);
      } else {
        onNotify?.('ok', `Campaign "${draft.name}" saved${assignSummary}.`);
      }

      await onCompleted?.();
      if (!keepOpen) onClose();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save campaign');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Campaign setup" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm p-4">
      <div className="campaign-dialog w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl border border-[#eaecf0] bg-[#ffffff] shadow-2xl overflow-hidden">
        {/* Top Modal Bar */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-[#eaecf0]/80 bg-[#ffffff]">
          <div>
            <h2 className="text-sm font-semibold text-[#182230]">
              {editingCampaignId ? `Edit Campaign · ${draft?.name || ''}` : 'Create New Campaign'}
            </h2>
            <p className="text-[11px] text-[#667085]">
              Follow the 4 steps: target leads, write sequence &amp; follow-ups, set schedule, and launch.
            </p>
          </div>
          <button
            disabled={submitting || testSending}
            aria-label="Close campaign setup"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper Bar (Instantly / Apollo style) */}
        <div className="wizard-stepper shrink-0 px-3 py-2 sm:px-6 sm:py-3 border-b border-[#eaecf0]/80 bg-[#ffffff] flex gap-2 overflow-x-auto">
          {WIZARD_STEPS.map((s) => {
            const Icon = s.icon;
            const active = wizardStep === s.id;
            const passed = wizardStep > s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={submitting || loading || Boolean(loadError)}
                onClick={() => goToStep(s.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs border transition ${
                  active
                    ? 'border-blue-500/50 bg-blue-500/10 text-[#182230]'
                    : passed
                      ? 'border-[#eaecf0] bg-[#f2f4f7]/60 text-[#475467] hover:border-[#d0d5dd]'
                      : 'border-transparent text-[#98a2b3] hover:text-[#475467]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                    active
                      ? 'bg-blue-600 text-white'
                      : passed
                        ? 'bg-emerald-500/20 text-emerald-600'
                        : 'bg-[#eaecf0] text-[#667085]'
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
        <fieldset disabled={submitting || testSending} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {actionError && <div role="alert" className="mb-4 rounded border border-rose-900 bg-rose-100/30 p-3 text-xs text-rose-800">{actionError}</div>}
          {loadError ? <RequestError error={loadError} onRetry={() => setRetry((n) => n + 1)} /> : loading || !draft ? (
            <div className="py-16 text-center text-xs text-[#667085]">Loading campaign setup...</div>
          ) : (
            <>
              {wizardStep === 2 && !savedCampaignId && <button type="button" disabled={submitting} onClick={() => handleFinish(false, true)} className="mb-4 rounded border border-blue-700 px-3 py-2 text-xs text-blue-700">{submitting ? 'Saving draft…' : 'Save draft to enable test sending'}</button>}
              {/* STEP 1: CAMPAIGN NAME & LEAD TARGETING */}
              {wizardStep === 1 && (
                <div className="space-y-5 text-xs max-w-3xl mx-auto">
                  <div>
                    <label className="block text-[#475467] font-medium mb-1.5">Campaign Name *</label>
                    <input
                      aria-label="Campaign name" value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      placeholder="e.g. Q4 SaaS Founders Outbound"
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3.5 py-2.5 text-sm text-[#182230] focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-medium text-[#182230]">Which leads are you targeting?</h3>
                        <p className="text-[11px] text-[#667085]">
                          From your Google Sheet ({sheetLeads.length} total leads
                          {existingEnrolledCount > 0 ? ` · ${existingEnrolledCount} already enrolled` : ''})
                        </p>
                      </div>
                      <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-medium text-blue-700">
                        {targetMode === 'manual'
                          ? `${selectedLeadIds.size} selected`
                          : `${eligibleLeadsPreview.length} eligible`}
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
                              : 'border-[#eaecf0] bg-[#ffffff] hover:border-[#d0d5dd]'
                          }`}
                        >
                          <div className="font-semibold text-[#182230]">{opt.title}</div>
                          <div className="text-[11px] text-[#667085] mt-0.5">{opt.desc}</div>
                        </button>
                      ))}
                    </div>

                    {targetMode === 'list' && (
                      <div className="space-y-2 pt-1">
                        <div className="text-[11px] text-[#667085]">Select list tags:</div>
                        {availableLists.length === 0 ? (
                          <div className="rounded-lg border border-[#eaecf0] bg-[#ffffff] p-3 text-[#98a2b3]">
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
                                      ? 'border-blue-500 bg-blue-500/15 text-blue-700'
                                      : 'border-[#eaecf0] bg-[#ffffff] text-[#475467] hover:border-[#d0d5dd]'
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
                          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#98a2b3]" />
                          <input
                            value={leadSearch}
                            onChange={(e) => setLeadSearch(e.target.value)}
                            placeholder="Search leads by name, email, business..."
                            spellCheck={false}
                            autoComplete="off"
                            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#eaecf0] bg-[#ffffff] text-[#182230] focus:border-blue-500 focus:outline-none"
                          />
                        </div>
                        <div className="text-[11px] text-[#667085]">
                          {filteredManualLeads.length} match{filteredManualLeads.length === 1 ? '' : 'es'}
                          {filteredManualLeads.length > 50 ? ' · showing the first 50' : ''}
                        </div>
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-[#eaecf0] divide-y divide-[#eaecf0]/60 bg-[#ffffff]">
                          {filteredManualLeads.length === 0 ? (
                            <div className="p-4 text-center text-[#98a2b3]">
                              {sheetLeads.length === 0
                                ? 'No leads found in database. Import or add leads in the Leads tab first.'
                                : `No leads match “${leadSearch.trim()}”.`}
                            </div>
                          ) : (
                            filteredManualLeads.slice(0, 50).map((l, idx) => (
                              <label
                                key={`${l.id}-${idx}`}
                                className="flex items-center justify-between px-3 py-2 hover:bg-[#f2f4f7]/60 cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={selectedLeadIds.has(l.id)}
                                    onChange={() => toggleLeadId(l.id)}
                                    className="rounded border-[#d0d5dd] accent-blue-500"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-[#182230] font-medium truncate">
                                      {l.name}{' '}
                                      {l.business && (
                                        <span className="text-[#98a2b3] font-normal">· {l.business}</span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[11px] text-[#667085] truncate">
                                      {l.email}
                                    </div>
                                  </div>
                                </div>
                                <span className="text-[10px] rounded-full border border-[#d0d5dd] px-2 py-0.5 text-[#667085] shrink-0">
                                  {l.verification || 'Unverified'}
                                </span>
                              </label>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    <label className="flex items-center gap-2 pt-2 border-t border-[#eaecf0]/80 text-[#475467] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowRisky}
                        onChange={(e) => setAllowRisky(e.target.checked)}
                        className="rounded border-[#d0d5dd] accent-blue-500"
                      />
                      Include &quot;Risky&quot; emails (otherwise only Verified Valid leads are enrolled; Invalid &amp; Unverified are always skipped)
                    </label>
                    <EnrollmentReport result={enrollmentPlan} />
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
                        className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-[#eaecf0] px-2 py-0.5 text-[11px] font-semibold text-[#344054]">
                              Step {idx + 1}
                            </span>
                            {idx === 0 ? (
                              <span className="text-[11px] text-[#667085]">Initial email</span>
                            ) : (
                              <div className="flex items-center gap-1.5 text-[11px] text-[#667085]">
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
                                  className="w-12 rounded border border-[#eaecf0] bg-[#ffffff] px-1.5 py-0.5 text-center text-[#344054]"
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
                                  className="w-12 rounded border border-[#eaecf0] bg-[#ffffff] px-1.5 py-0.5 text-center text-[#344054]"
                                />
                                <span>days</span>
                                <select
                                  value={step.delay_unit || 'days'}
                                  onChange={(e) => setSteps((prev) => prev.map((s, i) => i === idx ? { ...s, delay_unit: e.target.value } : s))}
                                  className="rounded border border-[#eaecf0] bg-white px-1 py-0.5"
                                >
                                  <option value="days">days</option>
                                  <option value="hours">hours</option>
                                </select>
                                <span>· Same thread</span>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewStepNum(idx + 1)}
                              className="text-[11px] text-blue-600 hover:text-blue-700"
                            >
                              Preview
                            </button>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => removeStep(idx)}
                                className="p-1 text-[#98a2b3] hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {idx === 0 && (
                          <div>
                            <label className="block text-[11px] text-[#667085] mb-1">Subject *</label>
                            <input
                              value={step.subject || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSteps((prev) =>
                                  prev.map((s, i) => (i === idx ? { ...s, subject: val } : s))
                                );
                              }}
                              placeholder="Quick question for {{company|your team}}"
                              className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-xs text-[#182230] focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] text-[#667085] mb-1">Body *</label>
                          <textarea
                            rows={5}
                            value={step.body || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSteps((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, body: val } : s))
                              );
                            }}
                            className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] p-3 font-mono text-xs text-[#182230] focus:border-blue-500 focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#98a2b3]">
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
                              className="rounded border border-[#eaecf0] bg-[#ffffff] px-2 py-0.5 font-mono text-[#475467] hover:border-[#d0d5dd]"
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
                      className="w-full rounded-xl border border-dashed border-[#d0d5dd] bg-[#f9fafb]/60 py-2.5 text-xs font-medium text-[#475467] hover:border-[#d0d5dd] hover:bg-[#f9fafb] transition"
                    >
                      + Add Follow-up Email
                    </button>
                  </div>

                  {/* Preview + Test Send Column */}
                  <div className="lg:col-span-5 rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#182230] flex items-center gap-1.5">
                        <Eye className="h-3.5 w-3.5 text-blue-600" />
                        Preview (Step {previewStepNum})
                      </span>
                      <button
                        type="button"
                        onClick={handlePreview}
                        disabled={previewLoading}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                      >
                        {previewLoading ? 'Rendering...' : 'Render Preview'}
                      </button>
                    </div>

                    <select
                      value={previewLeadId}
                      onChange={(e) => setPreviewLeadId(e.target.value)}
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-xs text-[#344054]"
                    >
                      <option value="">Default Sample Lead (Alex Rivera)</option>
                      {sheetLeads
                        .filter((lead) => {
                          const query = previewLeadQuery.trim().toLowerCase();
                          if (!query) return true;
                          return `${lead.name} ${lead.email} ${lead.business}`.toLowerCase().includes(query);
                        })
                        .slice(0, 50)
                        .map((l, idx) => (
                        <option key={`${l.id}-${idx}`} value={l.id}>
                          {l.name} ({l.email})
                        </option>
                      ))}
                    </select>
                    <input
                      value={previewLeadQuery}
                      onChange={(e) => setPreviewLeadQuery(e.target.value)}
                      placeholder="Search all leads to preview"
                      className="w-full rounded-lg border border-[#eaecf0] bg-white px-2.5 py-2 text-xs"
                    />

                    {previewResult && (
                      <div className="rounded-lg border border-[#eaecf0] bg-[#ffffff] p-3 space-y-2 overflow-hidden">
                        {!previewResult.ok ? (
                          <div className="flex items-start gap-2 text-amber-700">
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
                            <div className="border-b border-[#eaecf0] pb-2 text-[#344054]">
                              <span className="text-[#98a2b3]">Subject: </span>
                              {previewResult.subject || '(threaded reply)'}
                            </div>
                            <pre className="whitespace-pre-wrap break-all font-sans text-xs text-[#475467] leading-relaxed">
                              {previewResult.text}
                            </pre>
                          </>
                        )}
                      </div>
                    )}

                    {/* Test Send */}
                    <div className="border-t border-[#eaecf0] pt-3 space-y-2">
                      <div className="text-[11px] font-medium text-[#667085]">
                        Test Send {editingCampaignId ? '' : '(save draft first to send)'}
                      </div>
                      {inboxes.filter((i) => i.status === 'active').length > 0 && (
                        <select
                          value={testInboxId}
                          onChange={(e) => setTestInboxId(e.target.value)}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-1.5 text-xs text-[#344054]"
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
                          className="flex-1 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-1.5 text-xs text-[#182230]"
                        />
                        <button
                          type="button"
                          onClick={handleTestSend}
                          disabled={testSending || !testEmail.trim() || !savedCampaignId}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#d0d5dd] bg-[#f2f4f7] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#eaecf0] disabled:opacity-40"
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
                  <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-[#182230]">Sender Inboxes</h3>
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {inboxes.length === 0 ? (
                        <p className="text-[#98a2b3]">
                          No inboxes connected yet. Connect one in the Inboxes tab.
                        </p>
                      ) : (
                        inboxes.map((inbox) => (
                          <label
                            key={inbox.id}
                            className="flex items-center justify-between rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 cursor-pointer"
                          >
                            <span className="flex items-center gap-2 text-[#344054]">
                              <input
                                type="checkbox"
                                checked={(draft.inbox_ids_json || []).includes(inbox.id)}
                                onChange={() => toggleInbox(inbox.id)}
                                className="rounded border-[#d0d5dd] accent-blue-500"
                              />
                              {inbox.email}
                            </span>
                            <span className="text-[11px] text-[#98a2b3]">
                              {inbox.provider === 'gmail_oauth' ? 'Gmail API' : 'SMTP'} · {inbox.status}
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[#667085] mb-1">Rotation Rule</label>
                        <select
                          value={draft.rotation_rule}
                          onChange={(e) => setDraft({ ...draft, rotation_rule: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-[#182230]"
                        >
                          <option value="round_robin">Round-Robin</option>
                          <option value="least_used">Least Used Today</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[#667085] mb-1">Per-Inbox Daily Cap</label>
                        <input
                          type="number"
                          min={1}
                          value={draft.per_inbox_daily_cap}
                          onChange={(e) =>
                            setDraft({ ...draft, per_inbox_daily_cap: e.target.value })
                          }
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-[#182230]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-[#182230]">Sending Schedule</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[#667085] mb-1">Timezone</label>
                        <select
                          value={draft.timezone}
                          onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-[#182230]"
                        >
                          {COMMON_TIMEZONES.map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[#667085] mb-1">Timezone Mode</label>
                        <select
                          value={draft.timezone_mode}
                          onChange={(e) => setDraft({ ...draft, timezone_mode: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-[#182230]"
                        >
                          <option value="fixed">Fixed (Campaign TZ)</option>
                          <option value="per_lead">Per-Lead TZ</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[#667085] mb-1">Sending Days</label>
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
                                  ? 'border-blue-500/40 bg-blue-500/15 text-blue-700'
                                  : 'border-[#eaecf0] bg-[#ffffff] text-[#98a2b3]'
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
                        <label className="block text-[#667085] mb-1">Start</label>
                        <input
                          type="time"
                          value={draft.window_start}
                          onChange={(e) => setDraft({ ...draft, window_start: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2 py-2 text-[#182230]"
                        />
                      </div>
                      <div>
                        <label className="block text-[#667085] mb-1">End</label>
                        <input
                          type="time"
                          value={draft.window_end}
                          onChange={(e) => setDraft({ ...draft, window_end: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2 py-2 text-[#182230]"
                        />
                      </div>
                      <div>
                        <label className="block text-[#667085] mb-1">Daily Limit</label>
                        <input
                          type="number"
                          min={1}
                          value={draft.daily_limit}
                          onChange={(e) => setDraft({ ...draft, daily_limit: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2 py-2 text-[#182230]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[#667085] mb-1">Min Delay (sec)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.min_delay_sec}
                          onChange={(e) => setDraft({ ...draft, min_delay_sec: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-[#182230]"
                        />
                      </div>
                      <div>
                        <label className="block text-[#667085] mb-1">Max Delay (sec)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.max_delay_sec}
                          onChange={(e) => setDraft({ ...draft, max_delay_sec: e.target.value })}
                          className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-2 text-[#182230]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold text-[#182230]">Stop Rules &amp; Safety</h3>
                    <label className="flex items-center gap-2 text-[#475467] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.stop_on_reply)}
                        onChange={(e) => setDraft({ ...draft, stop_on_reply: e.target.checked })}
                        className="rounded border-[#d0d5dd] accent-blue-500"
                      />
                      Stop on reply (OOO delays next step automatically)
                    </label>
                    <label className="flex items-center gap-2 text-[#475467] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.stop_on_bounce)}
                        onChange={(e) => setDraft({ ...draft, stop_on_bounce: e.target.checked })}
                        className="rounded border-[#d0d5dd] accent-blue-500"
                      />
                      Stop on bounce &amp; add to suppression list
                    </label>
                    <label className="flex items-center gap-2 text-[#475467] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.stop_on_unsubscribe)}
                        onChange={(e) =>
                          setDraft({ ...draft, stop_on_unsubscribe: e.target.checked })
                        }
                        className="rounded border-[#d0d5dd] accent-blue-500"
                      />
                      Stop on unsubscribe &amp; add to suppression list
                    </label>
                    <div className="pt-1 flex items-center gap-3">
                      <span className="text-[#667085]">Auto-pause bounce threshold (%):</span>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        value={draft.bounce_threshold_pct}
                        onChange={(e) =>
                          setDraft({ ...draft, bounce_threshold_pct: e.target.value })
                        }
                        className="w-20 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-1.5 text-[#182230]"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-[#182230]">Compliance Footer</h3>
                    <div>
                      <label className="block text-[#667085] mb-1">
                        Physical Mailing Address * (required to launch)
                      </label>
                      <input
                        value={draft.physical_address || ''}
                        onChange={(e) => setDraft({ ...draft, physical_address: e.target.value })}
                        placeholder="123 Market St, San Francisco, CA 94105"
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230]"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[#475467] cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.include_unsubscribe_footer)}
                        onChange={(e) =>
                          setDraft({ ...draft, include_unsubscribe_footer: e.target.checked })
                        }
                        className="rounded border-[#d0d5dd] accent-blue-500"
                      />
                      Include visible unsubscribe link in email body (List-Unsubscribe header is always sent)
                    </label>
                  </div>
                </div>
              )}

              {wizardStep === 4 && <label className="mb-5 block text-xs text-[#475467]">Start time (optional; your browser timezone)
                <input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className="mt-2 block rounded border border-[#d0d5dd] bg-[#f5f7ff] p-2" />
                <span className="mt-1 block text-[#98a2b3]">Leave empty to start now. Sending days and hours still apply.</span>
              </label>}
              {/* STEP 4: REVIEW & DONE */}
              {wizardStep === 4 && (
                <div className="max-w-2xl mx-auto space-y-4 text-xs">
                  <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] p-5 space-y-4">
                    <h3 className="text-sm font-semibold text-[#182230]">Ready to Launch Review</h3>

                    <div className="divide-y divide-[#eaecf0]/80">
                      <div className="py-2.5 flex justify-between">
                        <span className="text-[#667085]">Campaign Name</span>
                        <span className="font-medium text-[#182230]">
                          {draft.name || <span className="text-rose-600">Missing name</span>}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-[#667085]">Targeted Leads</span>
                        <span className="font-medium text-[#182230] text-right">
                          {eligibleLeadsPreview.length} matched
                          {existingEnrolledCount > 0 ? ` (+ ${existingEnrolledCount} existing)` : ''}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-[#667085]">Email Sequence</span>
                        <span className="font-medium text-[#182230]">
                          {steps.length} step{steps.length === 1 ? '' : 's'} (1 initial +{' '}
                          {Math.max(0, steps.length - 1)} follow-up)
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-[#667085]">Sender Inboxes</span>
                        <span
                          className={`font-medium ${
                            (draft.inbox_ids_json || []).length > 0
                              ? 'text-emerald-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {(draft.inbox_ids_json || []).length} selected
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-[#667085]">Sending Schedule</span>
                        <span className="font-medium text-[#182230]">
                          {(draft.sending_days_json || []).join(', ')} · {draft.window_start}–
                          {draft.window_end} ({draft.timezone})
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between">
                        <span className="text-[#667085]">Compliance Physical Address</span>
                        <span
                          className={`font-medium ${
                            draft.physical_address?.trim() ? 'text-emerald-600' : 'text-amber-600'
                          }`}
                        >
                          {draft.physical_address?.trim() || 'Required before launch'}
                        </span>
                      </div>
                    </div>
                    <EnrollmentReport result={enrollmentPlan} title="Enrollment before launch" />
                  </div>
                </div>
              )}
            </>
          )}
        </fieldset>

        {/* Footer Navigation */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-t border-[#eaecf0]/80 bg-[#ffffff]">
          <div>
            {wizardStep > 1 && (
              <button
                type="button"
                disabled={submitting || loading}
                onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-[#eaecf0]"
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
                disabled={submitting || loading || Boolean(loadError)}
                onClick={() => goToStep(Math.min(4, wizardStep + 1))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting || loading || Boolean(loadError)}
                  onClick={() => handleFinish(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-[#ffffff] px-4 py-2 text-xs font-medium text-[#182230] hover:bg-[#eaecf0] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {submitting ? 'Saving...' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  disabled={submitting || loading || Boolean(loadError)}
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
