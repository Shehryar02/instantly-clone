'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Send, XCircle } from 'lucide-react';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { classifyTestSendFailure, generateUuid } from '@/lib/idempotency';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import { Field, Input, Select } from '@/components/ui/FormControls';
import RequestError from '@/components/RequestError';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { runWithToast } from '@/components/ui/Toast';

function HighlightedText({ text, lead }) {
  const raw = String(text || '');
  const highlights = [
    lead?.first_name,
    lead?.name,
    lead?.business,
    lead?.email,
  ].filter((v) => v && String(v).trim().length >= 2);

  if (highlights.length === 0) return raw;
  const escaped = highlights
    .sort((a, b) => b.length - a.length)
    .map((s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = raw.split(regex);

  return parts.map((part, idx) =>
    highlights.some((h) => String(h).toLowerCase() === part.toLowerCase()) ? (
      <mark key={idx} className="rounded bg-[#eff4ff] px-1 py-0.5 font-medium text-[#155eef]">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function CampaignPreviewModal({ isOpen, campaign, onClose }) {
  const [activeTab, setActiveTab] = useState('preview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [steps, setSteps] = useState([]);
  const [leads, setLeads] = useState([]);
  const [inboxes, setInboxes] = useState([]);
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [selectedInboxId, setSelectedInboxId] = useState('');
  const [stepNumber, setStepNumber] = useState(1);
  const [preview, setPreview] = useState(null);
  const [testEmail, setTestEmail] = useState('');
  const [testError, setTestError] = useState('');
  const [testOutcome, setTestOutcome] = useState(null);
  const [sending, setSending] = useState(false);
  const pendingTestRequestIdRef = useRef(null);

  useEffect(() => {
    pendingTestRequestIdRef.current = null;
  }, [isOpen, campaign?.id, stepNumber, selectedInboxId]);

  useEffect(() => {
    if (!isOpen || !campaign?.id) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      setPreview(null);
      setTestOutcome(null);
      try {
        const [detailRes, leadsRes, inboxesRes] = await Promise.all([
          fetch(`/api/campaigns/${campaign.id}`),
          fetch('/api/leads'),
          fetch('/api/inboxes'),
        ]);
        const [detailData, leadsData, inboxesData] = await Promise.all([
          detailRes.json().catch(() => ({})),
          leadsRes.json().catch(() => ({})),
          inboxesRes.json().catch(() => ({})),
        ]);
        if (!detailRes.ok) throw new Error(errorText(detailData, 'Could not load campaign steps.'));
        if (cancelled) return;
        const loadedLeads = leadsData.leads || [];
        const loadedInboxes = inboxesData.inboxes || [];
        setSteps(detailData.steps || []);
        setLeads(loadedLeads);
        setInboxes(loadedInboxes);
        const firstLeadId = selectedLeadId || loadedLeads[0]?.id || '';
        setSelectedLeadId(firstLeadId);
        if (!selectedInboxId && loadedInboxes[0]?.id) setSelectedInboxId(loadedInboxes[0].id);

        const prevRes = await fetch(`/api/campaigns/${campaign.id}/preview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ step_number: stepNumber, lead_id: firstLeadId || undefined }),
        });
        const prevData = await prevRes.json().catch(() => ({}));
        if (!cancelled) {
          if (prevRes.ok) setPreview(prevData.preview || prevData);
          else setError(errorText(prevData, 'Could not render preview.'));
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not render preview.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    Promise.resolve().then(load);
    return () => {
      cancelled = true;
    };
  }, [isOpen, campaign?.id, stepNumber, selectedLeadId, selectedInboxId]);

  const activeLead = leads.find((l) => l.id === selectedLeadId) || leads[0] || null;
  const activeInbox = inboxes.find((i) => i.id === selectedInboxId) || inboxes[0] || null;

  const handleTestSend = async (e) => {
    e.preventDefault();
    const cleaned = testEmail.trim();
    if (!cleaned || !cleaned.includes('@')) {
      setTestError('Enter a valid allowed recipient email address.');
      return;
    }
    setTestError('');
    setTestOutcome(null);
    setSending(true);
    const requestId = pendingTestRequestIdRef.current || generateUuid();
    pendingTestRequestIdRef.current = requestId;
    try {
      await runWithToast(
        'Sending test email…',
        async () => {
          const res = await fetch(`/api/campaigns/${campaign.id}/test-send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to_email: cleaned,
              request_id: requestId,
              step_number: stepNumber,
              inbox_id: selectedInboxId || undefined,
              lead_id: selectedLeadId || undefined,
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
      setSending(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={campaign?.name ? `Preview & test: ${campaign.name}` : 'Preview & test send'}
      headerContent={
        <Tabs
          items={[
            { value: 'preview', label: 'Preview' },
            { value: 'test', label: 'Test send' },
          ]}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Preview and test send"
        />
      }
      size="md"
      footer={
        activeTab === 'test' ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" loading={sending} onClick={handleTestSend}>
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Send test
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {activeTab === 'preview' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Sample lead" htmlFor="preview-lead-select">
              <Select
                id="preview-lead-select"
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
              >
                {leads.length === 0 ? (
                  <option value="">Default sample lead</option>
                ) : (
                  leads.slice(0, 20).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name || l.email} ({l.business || l.email})
                    </option>
                  ))
                )}
              </Select>
            </Field>
            <Field label="Sequence step" htmlFor="preview-step-select">
              <Select
                id="preview-step-select"
                value={stepNumber}
                onChange={(e) => setStepNumber(Number(e.target.value))}
              >
                {(steps.length ? steps : [{ step_number: 1 }]).map((s) => (
                  <option key={s.step_number} value={s.step_number}>
                    {s.step_number === 1 ? 'Email 1' : `Follow-up ${s.step_number - 1}`}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {error ? <RequestError error={error} /> : null}

          {loading ? (
            <TableSkeleton rows={3} />
          ) : preview ? (
            /* Mock Inbox Message */
            <div className="of-content-reveal overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white">
              <div className="border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 text-[12px] text-[#475569] space-y-1">
                <div>
                  <span className="font-semibold text-[#0f172a]">From:</span>{' '}
                  {activeInbox?.email || 'sender@yourdomain.com'}
                </div>
                <div>
                  <span className="font-semibold text-[#0f172a]">To:</span>{' '}
                  {activeLead?.email || 'maya@northwind.example'}
                </div>
                <div className="pt-1 text-[14px] font-semibold text-[#0f172a]">
                  <HighlightedText text={preview.subject || '(No subject)'} lead={activeLead} />
                </div>
              </div>
              <div className="p-4 text-[14px] leading-6 whitespace-pre-wrap text-[#0f172a]">
                <HighlightedText text={preview.body || preview.text || ''} lead={activeLead} />
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <form onSubmit={handleTestSend} className="space-y-4" noValidate>
          <Field
            label="Recipient email address"
            htmlFor="row-test-email"
            error={testError}
            help="Must be an allowed test address (not on the suppression list)."
            required
          >
            <Input
              id="row-test-email"
              type="email"
              placeholder="you@yourdomain.com"
              value={testEmail}
              error={Boolean(testError)}
              onChange={(e) => {
                setTestEmail(e.target.value);
                pendingTestRequestIdRef.current = null;
                if (testError) setTestError('');
                if (testOutcome) setTestOutcome(null);
              }}
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Sender mailbox" htmlFor="test-inbox-select">
              <Select
                id="test-inbox-select"
                value={selectedInboxId}
                onChange={(e) => setSelectedInboxId(e.target.value)}
              >
                {inboxes.length === 0 ? (
                  <option value="">Default campaign inbox</option>
                ) : (
                  inboxes.map((inb) => (
                    <option key={inb.id} value={inb.id}>
                      {inb.email}
                    </option>
                  ))
                )}
              </Select>
            </Field>
            <Field label="Step to test" htmlFor="test-step-select">
              <Select
                id="test-step-select"
                value={stepNumber}
                onChange={(e) => setStepNumber(Number(e.target.value))}
              >
                {(steps.length ? steps : [{ step_number: 1 }]).map((s) => (
                  <option key={s.step_number} value={s.step_number}>
                    {s.step_number === 1 ? 'Email 1' : `Follow-up ${s.step_number - 1}`}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {testOutcome ? (
            <div
              role="status"
              className={`of-feedback-in flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[13px] ${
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
        </form>
      )}
    </Modal>
  );
}
