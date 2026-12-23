import crypto from 'node:crypto';

const memory = new WeakMap();
const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');
export const deliveryId = (key) => `delivery:${digest(key)}`;

const storeFor = (repo) => {
  if (!memory.has(repo)) memory.set(repo, new Map());
  return memory.get(repo);
};

const inMemory = (repo) => Boolean(repo?.tables && !repo?._prisma && typeof repo?.prisma === 'undefined');

function fromDbRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    key: row.key,
    campaign_lead_id: row.campaign_lead_id ?? undefined,
    step_number: row.step_number ?? undefined,
    inbox_id: row.inbox_id || '',
    kind: row.kind || 'campaign',
    state: row.state || 'uncertain',
    version: row.version ?? 1,
    attempt: row.attempt ?? 1,
    retryable: Boolean(row.retryable),
    reason: row.reason || '',
    evidence: row.evidence || '',
    reconciled_by: row.reconciled_by || '',
    messageId: row.message_id,
    log_write_started: Boolean(row.log_write_started),
    enrollment_write_started: Boolean(row.enrollment_write_started),
    inbox_write_started: Boolean(row.inbox_write_started),
    prior_attempts: Array.isArray(row.prior_attempts_json) ? row.prior_attempts_json : [],
    snapshot: row.snapshot_json || undefined,
    created_at: row.created_at || '',
    updated_at: row.updated_at || '',
  };
}

function toDbData(record) {
  return {
    id: record.id,
    key: record.key,
    campaign_lead_id: record.kind === 'test' ? null : (record.campaign_lead_id || null),
    step_number: record.kind === 'test' ? null : (record.step_number != null ? Number(record.step_number) : null),
    inbox_id: String(record.inbox_id || ''),
    kind: String(record.kind || 'campaign'),
    state: String(record.state || 'claimed'),
    version: Number(record.version ?? 1),
    attempt: Number(record.attempt ?? 1),
    retryable: Boolean(record.retryable),
    reason: String(record.reason || ''),
    evidence: String(record.evidence || ''),
    reconciled_by: String(record.reconciled_by || ''),
    message_id: String(record.messageId || ''),
    log_write_started: Boolean(record.log_write_started),
    enrollment_write_started: Boolean(record.enrollment_write_started),
    inbox_write_started: Boolean(record.inbox_write_started),
    prior_attempts_json: Array.isArray(record.prior_attempts) ? record.prior_attempts : [],
    snapshot_json: record.snapshot ?? null,
    created_at: String(record.created_at || ''),
    updated_at: String(record.updated_at || ''),
  };
}

export async function readDelivery(repo, key) {
  if (inMemory(repo)) return structuredClone(storeFor(repo).get(key) || null);
  const row = await repo.prisma.deliveryJournal.findUnique({ where: { key } });
  return fromDbRow(row);
}

export async function saveDelivery(repo, record) {
  if (inMemory(repo)) {
    storeFor(repo).set(record.key, structuredClone(record));
    return record;
  }
  const data = toDbData(record);
  await repo.prisma.deliveryJournal.upsert({
    where: { key: record.key },
    create: data,
    update: data,
  });
  return record;
}

export async function beginDelivery(repo, key, metadata = {}) {
  const canRetry = (existing) =>
    existing && existing.state === 'definitively_failed' && existing.retryable && Number(existing.attempt || 1) < 3;

  if (inMemory(repo)) {
    const store = storeFor(repo);
    const existing = await readDelivery(repo, key);
    if (existing && !canRetry(existing)) return { record: existing, created: false };
    if (!existing && metadata.campaign_lead_id && metadata.step_number != null) {
      for (const item of store.values()) {
        if (item.campaign_lead_id === metadata.campaign_lead_id && item.step_number === metadata.step_number && !canRetry(item)) {
          return { record: structuredClone(item), created: false };
        }
      }
    }
    const record = {
      ...metadata,
      key,
      id: deliveryId(key),
      state: 'claimed',
      version: 1,
      attempt: Number(existing?.attempt || 0) + 1,
      prior_attempts: existing
        ? [...(existing.prior_attempts || []), { attempt: existing.attempt, state: existing.state, evidence: existing.evidence || '', reason: existing.reason || '', updated_at: existing.updated_at }]
        : [],
      messageId: existing?.messageId || `<${digest(key)}@outreachflow.invalid>`,
      created_at: existing?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    store.set(key, structuredClone(record));
    return { record, created: true };
  }

  return repo.transaction(async (txRepo) => {
    const prisma = txRepo.prisma;
    let existingRow = await prisma.deliveryJournal.findUnique({ where: { key } });
    if (!existingRow && metadata.campaign_lead_id && metadata.step_number != null) {
      existingRow = await prisma.deliveryJournal.findUnique({
        where: {
          campaign_lead_id_step_number: {
            campaign_lead_id: metadata.campaign_lead_id,
            step_number: Number(metadata.step_number),
          },
        },
      });
    }
    const existing = fromDbRow(existingRow);
    if (existing && !canRetry(existing)) {
      return { record: existing, created: false };
    }

    const nowIso = new Date().toISOString();
    const record = {
      ...metadata,
      key,
      id: deliveryId(key),
      state: 'claimed',
      version: 1,
      attempt: Number(existing?.attempt || 0) + 1,
      prior_attempts: existing
        ? [...(existing.prior_attempts || []), { attempt: existing.attempt, state: existing.state, evidence: existing.evidence || '', reason: existing.reason || '', updated_at: existing.updated_at }]
        : [],
      messageId: existing?.messageId || `<${digest(key)}@outreachflow.invalid>`,
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    };

    try {
      const data = toDbData(record);
      if (existing) {
        await prisma.deliveryJournal.update({ where: { id: existing.id }, data });
      } else {
        await prisma.deliveryJournal.create({ data });
      }
      return { record, created: true };
    } catch (error) {
      if (error?.code === 'P2002') {
        const raced = await prisma.deliveryJournal.findUnique({ where: { key } }) ||
          (metadata.campaign_lead_id && metadata.step_number != null
            ? await prisma.deliveryJournal.findUnique({
                where: {
                  campaign_lead_id_step_number: {
                    campaign_lead_id: metadata.campaign_lead_id,
                    step_number: Number(metadata.step_number),
                  },
                },
              })
            : null);
        return { record: fromDbRow(raced), created: false };
      }
      throw error;
    }
  });
}

const transitions = {
  claimed: new Set(['accepted', 'uncertain', 'definitively_failed']),
  accepted: new Set(['accepted', 'committed']),
  uncertain: new Set(['uncertain', 'accepted', 'definitively_failed']),
  definitively_failed: new Set(['definitively_failed']),
  committed: new Set(['committed']),
};

export async function transitionDelivery(repo, record, state, patch = {}) {
  if (!transitions[record.state]?.has(state) || record.unreadable || record.legacy) {
    throw new Error('Delivery requires offline/manual reconciliation; invalid transition');
  }
  const next = { ...record, ...patch, state, updated_at: new Date().toISOString() };
  await saveDelivery(repo, next);
  Object.assign(record, next);
  return record;
}

export async function listDeliveries(repo, { onlyOpen = false } = {}) {
  if (inMemory(repo)) {
    const all = [...storeFor(repo).values()].map((record) => structuredClone(record));
    return onlyOpen ? all.filter((r) => !['committed', 'definitively_failed'].includes(r.state)) : all;
  }
  const rows = await repo.prisma.deliveryJournal.findMany({
    where: onlyOpen ? { state: { in: ['claimed', 'accepted', 'uncertain'] } } : undefined,
  });
  return rows.map(fromDbRow);
}

async function pauseEnrollment(repo, record, reason) {
  const rows = await repo.getAll('campaign_leads');
  const lead = rows.find((row) => row.id === record.campaign_lead_id);
  if (lead && ['pending', 'in_progress', 'paused'].includes(lead.status)) {
    await repo.upsertRows('campaign_leads', [{ ...lead, status: 'paused', next_send_at: '', last_error: reason, updated_at: new Date().toISOString() }]);
  }
}

async function commitAcceptedDeliveryCore(repo, record, now = new Date()) {
  if (record.state === 'committed') return;
  if (record.state !== 'accepted' || !record.snapshot?.log || (record.kind !== 'test' && !record.snapshot?.enrollment)) {
    throw new Error('Accepted delivery has no recoverable snapshot');
  }
  let logs = await repo.getAll('send_log');
  const event = record.snapshot.log;
  if (!logs.some((log) => log.id === event.id)) {
    if (record.log_write_started) throw new Error('Accepted delivery has an unresolved log append; reconciliation required');
    await transitionDelivery(repo, record, 'accepted', { log_write_started: true });
    await repo.appendRows('send_log', [event]);
    logs = [...logs, event];
  }
  if (record.kind !== 'test') {
    const enrollments = await repo.getAll('campaign_leads');
    const current = enrollments.find((row) => row.id === record.campaign_lead_id);
    if (!current) throw new Error('Enrollment was removed; accepted delivery requires operator reconciliation');
    const desired = record.snapshot.enrollment;
    const protectedState = ['replied', 'bounced', 'unsubscribed', 'stopped', 'skipped'].includes(current.status);
    if (!protectedState && Number(current.current_step || 0) < Number(desired.current_step)) {
      if (record.enrollment_write_started) throw new Error('Enrollment update is unresolved; inspect database before recovery');
      await transitionDelivery(repo, record, 'accepted', { enrollment_write_started: true });
      const next = { ...current, ...desired };
      if (current.status === 'paused' && !/delivery|accepted|send may|sent but|earlier/i.test(current.last_error || '')) {
        next.status = 'paused';
        next.next_send_at = '';
        next.last_error = current.last_error;
      }
      await repo.upsertRows('campaign_leads', [next]);
    }
  }
  const inboxes = await repo.getAll('inboxes');
  const inbox = inboxes.find((row) => row.id === event.inbox_id);
  if (!inbox) throw new Error('Accepted delivery inbox was removed; operator reconciliation required');

  const { inboxDayKey, inboxHourKey } = await import('./scheduler.js');
  const day = inboxDayKey(inbox, now);
  const hour = inboxHourKey(inbox, now);
  const sent = logs.filter((log) => log.inbox_id === inbox.id && ['sent', 'test_sent'].includes(log.event_type));
  const unique = [...new Map(sent.map((log) => [log.id, log])).values()];
  const dayCount = unique.filter((log) => inboxDayKey(inbox, new Date(log.created_at)) === day).length;
  const hourCount = unique.filter((log) => inboxHourKey(inbox, new Date(log.created_at)) === hour).length;
  const counters = record.snapshot.inbox;
  const desiredInbox = {
    ...inbox,
    sent_today_date: day,
    sent_hour_key: hour,
    sent_today: Math.max(dayCount, inbox.sent_today_date === day ? Number(inbox.sent_today || 0) : 0, counters?.sent_today_date === day ? counters.sent_today : 0),
    sent_this_hour: Math.max(hourCount, inbox.sent_hour_key === hour ? Number(inbox.sent_this_hour || 0) : 0, counters?.sent_hour_key === hour ? counters.sent_this_hour : 0),
    consecutive_errors: 0,
  };
  const alreadyApplied =
    inbox.sent_today_date === day &&
    inbox.sent_hour_key === hour &&
    Number(inbox.sent_today || 0) >= desiredInbox.sent_today &&
    Number(inbox.sent_this_hour || 0) >= desiredInbox.sent_this_hour;

  if (!alreadyApplied) {
    if (record.inbox_write_started) throw new Error('Inbox counters update is unresolved; inspect database before recovery');
    await transitionDelivery(repo, record, 'accepted', { inbox_write_started: true });
    await repo.upsertRows('inboxes', [desiredInbox]);
  }
  await transitionDelivery(repo, record, 'committed');
}

export async function commitAcceptedDelivery(repo, record, now = new Date()) {
  if (inMemory(repo)) {
    return commitAcceptedDeliveryCore(repo, record, now);
  }
  return repo.transaction((txRepo) => commitAcceptedDeliveryCore(txRepo, record, now));
}

export async function reconcileDeliveries(repo, now = new Date()) {
  const stats = { reconciled: 0, uncertain: 0, blocked: 0 };
  for (const record of await listDeliveries(repo, { onlyOpen: true })) {
    if (record.state === 'committed' || record.state === 'definitively_failed') continue;
    if (record.state === 'claimed' && record.version === 1) {
      await transitionDelivery(repo, record, 'uncertain', { reason: 'Process stopped before a durable acceptance result' });
    }
    if (record.state === 'accepted') {
      try {
        await commitAcceptedDelivery(repo, record, now);
        stats.reconciled += 1;
      } catch {
        await pauseEnrollment(repo, record, 'Accepted delivery awaiting database reconciliation; no retransmission allowed.');
        stats.blocked += 1;
      }
    } else {
      await pauseEnrollment(repo, record, 'Delivery uncertain; positive provider evidence is required before another attempt.');
      const inboxes = await repo.getAll('inboxes');
      const inbox = inboxes.find((row) => row.id === record.inbox_id);
      if (inbox) {
        await repo.upsertRows('inboxes', [{ ...inbox, status: 'paused', pause_reason: 'Uncertain delivery requires reconciliation' }]);
      }
      stats.uncertain += 1;
    }
  }
  return stats;
}
