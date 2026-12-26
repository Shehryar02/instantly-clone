import { getPrismaClient } from './client.js';
import { encryptCredentials, decryptCredentials } from '../crypto/credentials.js';
import { guardAppend } from '../campaigns/append-state.js';
import { withWorkerLock } from '../campaigns/worker-state.js';

const MODEL_BY_TABLE = {
  leads: 'lead',
  campaigns: 'campaign',
  campaign_steps: 'campaignStep',
  campaign_leads: 'campaignLead',
  inboxes: 'inbox',
  suppression_list: 'suppressionEntry',
  worker_state: 'workerState',
  send_log: 'sendLog',
  system_alerts: 'systemAlert',
};

const KNOWN_TABLES = Object.keys(MODEL_BY_TABLE);

function normalizeRecordForRead(tableName, row) {
  if (!row) return row;
  const copy = { ...row };
  if (tableName === 'leads') {
    if (!copy.first_name && copy.name) {
      const parts = String(copy.name).trim().split(/\s+/);
      copy.first_name = parts[0] || '';
      if (!copy.last_name && parts.length > 1) {
        copy.last_name = parts.slice(1).join(' ');
      }
    }
    copy.custom_fields_json = copy.custom_fields_json && typeof copy.custom_fields_json === 'object'
      ? copy.custom_fields_json
      : {};
  }
  if (tableName === 'inboxes') {
    copy.credentials_json = decryptCredentials(copy.credentials_json);
  }
  return copy;
}

function normalizeRecordForWrite(tableName, obj) {
  const copy = { ...obj };
  if (tableName === 'inboxes') {
    copy.credentials_json = encryptCredentials(copy.credentials_json || {});
  }
  if (tableName === 'leads') {
    copy.email = String(copy.email || '').trim().toLowerCase();
    copy.custom_fields_json = copy.custom_fields_json || {};
  }
  if (tableName === 'suppression_list') {
    copy.email = String(copy.email || '').trim().toLowerCase();
  }
  return copy;
}

function pickModelFields(tableName, obj) {
  const data = normalizeRecordForWrite(tableName, obj);
  switch (tableName) {
    case 'leads':
      return {
        id: data.id,
        name: String(data.name || ''),
        business: String(data.business || ''),
        email: String(data.email || ''),
        verification: String(data.verification || 'Unverified'),
        source: String(data.source || 'Manual'),
        synced_at: String(data.synced_at || ''),
        first_name: String(data.first_name || ''),
        last_name: String(data.last_name || ''),
        list_name: String(data.list_name || ''),
        timezone: String(data.timezone || ''),
        custom_fields_json: data.custom_fields_json || {},
        created_at: String(data.created_at || ''),
      };
    case 'campaigns':
      return {
        id: data.id,
        name: String(data.name || ''),
        status: String(data.status || 'draft'),
        scheduled_at: String(data.scheduled_at || ''),
        lead_filter_json: data.lead_filter_json || {},
        inbox_ids_json: Array.isArray(data.inbox_ids_json) ? data.inbox_ids_json : [],
        per_inbox_daily_cap: Number(data.per_inbox_daily_cap ?? 30),
        rotation_rule: String(data.rotation_rule || 'round_robin'),
        timezone: String(data.timezone || 'UTC'),
        timezone_mode: String(data.timezone_mode || 'fixed'),
        sending_days_json: Array.isArray(data.sending_days_json) ? data.sending_days_json : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        window_start: String(data.window_start || '09:00'),
        window_end: String(data.window_end || '17:00'),
        daily_limit: Number(data.daily_limit ?? 50),
        min_delay_sec: Number(data.min_delay_sec ?? 120),
        max_delay_sec: Number(data.max_delay_sec ?? 540),
        stop_on_reply: data.stop_on_reply !== false,
        stop_on_bounce: data.stop_on_bounce !== false,
        stop_on_unsubscribe: data.stop_on_unsubscribe !== false,
        bounce_threshold_pct: Number(data.bounce_threshold_pct ?? 4),
        physical_address: String(data.physical_address || ''),
        unsubscribe_text: String(data.unsubscribe_text || 'Unsubscribe'),
        include_unsubscribe_footer: data.include_unsubscribe_footer !== false,
        rr_cursor: Number(data.rr_cursor ?? 0),
        pause_reason: String(data.pause_reason || ''),
        created_at: String(data.created_at || ''),
        updated_at: String(data.updated_at || ''),
      };
    case 'campaign_steps':
      return {
        id: data.id,
        campaign_id: String(data.campaign_id || ''),
        step_number: Number(data.step_number ?? 1),
        delay_days_min: Number(data.delay_days_min ?? 0),
        delay_days_max: Number(data.delay_days_max ?? 0),
        delay_hours_min: Number(data.delay_hours_min ?? 0),
        delay_hours_max: Number(data.delay_hours_max ?? 0),
        subject: String(data.subject || ''),
        body: String(data.body || ''),
        variants_json: Array.isArray(data.variants_json) ? data.variants_json : [],
        created_at: String(data.created_at || ''),
      };
    case 'campaign_leads':
      return {
        id: data.id,
        campaign_id: String(data.campaign_id || ''),
        lead_id: String(data.lead_id || ''),
        assigned_inbox_id: String(data.assigned_inbox_id || ''),
        current_step: Number(data.current_step ?? 0),
        status: String(data.status || 'pending'),
        skip_reason: String(data.skip_reason || ''),
        next_send_at: String(data.next_send_at || ''),
        last_sent_at: String(data.last_sent_at || ''),
        thread_id: String(data.thread_id || ''),
        message_id: String(data.message_id || ''),
        step1_subject: String(data.step1_subject || ''),
        variant_id: String(data.variant_id || ''),
        error_count: Number(data.error_count ?? 0),
        soft_bounce_count: Number(data.soft_bounce_count ?? 0),
        last_error: String(data.last_error || ''),
        updated_at: String(data.updated_at || ''),
      };
    case 'inboxes':
      return {
        id: data.id,
        email: String(data.email || '').trim().toLowerCase(),
        display_name: String(data.display_name || ''),
        provider: String(data.provider || 'smtp_imap'),
        credentials_json: data.credentials_json || {},
        status: String(data.status || 'active'),
        daily_cap: Number(data.daily_cap ?? 30),
        hourly_cap: Number(data.hourly_cap ?? 10),
        timezone: String(data.timezone || 'UTC'),
        warmup_enabled: Boolean(data.warmup_enabled),
        warmup_start_date: String(data.warmup_start_date || ''),
        warmup_start_cap: Number(data.warmup_start_cap ?? 5),
        warmup_increment_per_day: Number(data.warmup_increment_per_day ?? 3),
        sent_today: Number(data.sent_today ?? 0),
        sent_today_date: String(data.sent_today_date || ''),
        sent_this_hour: Number(data.sent_this_hour ?? 0),
        sent_hour_key: String(data.sent_hour_key || ''),
        consecutive_errors: Number(data.consecutive_errors ?? 0),
        last_polled_at: String(data.last_polled_at || ''),
        pause_reason: String(data.pause_reason || ''),
      };
    case 'suppression_list':
      return {
        id: data.id,
        email: String(data.email || '').trim().toLowerCase(),
        reason: String(data.reason || ''),
        source_campaign_id: String(data.source_campaign_id || ''),
        details: String(data.details || ''),
        created_at: String(data.created_at || ''),
      };
    case 'worker_state':
      return {
        id: data.id,
        updated_at: String(data.updated_at || ''),
        payload_json: data.payload_json || {},
      };
    case 'send_log':
      return {
        id: data.id,
        campaign_id: String(data.campaign_id || ''),
        campaign_lead_id: String(data.campaign_lead_id || ''),
        lead_id: String(data.lead_id || ''),
        inbox_id: String(data.inbox_id || ''),
        step_number: Number(data.step_number ?? 1),
        variant_id: String(data.variant_id || ''),
        event_type: String(data.event_type || ''),
        message_id: String(data.message_id || ''),
        thread_id: String(data.thread_id || ''),
        error_message: String(data.error_message || ''),
        created_at: String(data.created_at || ''),
      };
    case 'system_alerts':
      return {
        id: data.id,
        type: String(data.type || ''),
        severity: String(data.severity || 'warning'),
        title: String(data.title || ''),
        details: String(data.details || ''),
        campaign_id: String(data.campaign_id || ''),
        inbox_id: String(data.inbox_id || ''),
        status: String(data.status || 'open'),
        read: Boolean(data.read),
        first_seen: String(data.first_seen || ''),
        last_seen: String(data.last_seen || ''),
        occurrences: Number(data.occurrences ?? 1),
      };
    default:
      throw new Error(`Unknown table: ${tableName}`);
  }
}

function makeBusyError() {
  const err = new Error(
    'This action could not run right now because another workspace operation or background worker is in progress. Wait a few seconds and retry.'
  );
  err.code = 'WORKSPACE_BUSY';
  return err;
}

export class DatabaseRepository {
  constructor(options = {}) {
    this._prisma = options.prisma || null;
  }

  get prisma() {
    if (!this._prisma) {
      this._prisma = getPrismaClient();
    }
    return this._prisma;
  }

  async transaction(fn) {
    return this.prisma.$transaction(
      async (tx) => fn(new DatabaseRepository({ prisma: tx }), tx),
      { maxWait: 10_000, timeout: 15_000 }
    );
  }

  async loadTables(tableNames) {
    const entries = await Promise.all(
      tableNames.map(async (name) => [name, await this.getAll(name)])
    );
    return Object.fromEntries(entries);
  }

  async getAll(tableName) {
    const model = MODEL_BY_TABLE[tableName];
    if (!model) throw new Error(`Unknown table: ${tableName}`);
    const rows = await this.prisma[model].findMany();
    return rows.map((row) => normalizeRecordForRead(tableName, row));
  }

  async findById(tableName, id) {
    if (!id) return null;
    const model = MODEL_BY_TABLE[tableName];
    if (!model) throw new Error(`Unknown table: ${tableName}`);
    const row = await this.prisma[model].findUnique({ where: { id } });
    return row ? normalizeRecordForRead(tableName, row) : null;
  }

  async findRecentInboxSendLogs(inboxId, sinceIso) {
    if (!inboxId) return [];
    const rows = await this.prisma.sendLog.findMany({
      where: {
        inbox_id: inboxId,
        event_type: { in: ['sent', 'test_sent'] },
        ...(sinceIso ? { created_at: { gte: String(sinceIso) } } : {}),
      },
      select: {
        id: true,
        inbox_id: true,
        event_type: true,
        created_at: true,
      },
    });
    return rows;
  }

  async upsertRows(tableName, records, keyField = 'id') {
    const result = await withWorkerLock(this, () => this._upsertRows(tableName, records, keyField));
    if (result?.busy) throw makeBusyError();
    return result;
  }

  async _upsertRows(tableName, records, keyField = 'id') {
    if (!records || records.length === 0) return { updated: 0, appended: 0 };
    const model = MODEL_BY_TABLE[tableName];
    if (!model) throw new Error(`Unknown table: ${tableName}`);

    const uniqueRecords = [
      ...new Map(records.map((r) => [String(r[keyField] || '').trim().toLowerCase(), r])).values(),
    ];

    let updated = 0;
    let appended = 0;

    for (const record of uniqueRecords) {
      const payload = pickModelFields(tableName, record);
      const lookupVal = keyField === 'email'
        ? String(payload.email || '').trim().toLowerCase()
        : payload[keyField];
      const existing = lookupVal
        ? await this.prisma[model].findUnique({ where: { [keyField]: lookupVal } }).catch(() => null)
        : null;

      if (existing) {
        const { id: _ignoreId, ...updateData } = payload;
        await this.prisma[model].update({
          where: { id: existing.id },
          data: updateData,
        });
        updated += 1;
      } else {
        await guardAppend(this, tableName, [payload]);
        await this.prisma[model].create({ data: payload });
        appended += 1;
      }
    }

    return { updated, appended };
  }

  async appendRows(tableName, records) {
    const result = await withWorkerLock(this, () => this._appendRows(tableName, records));
    if (result?.busy) throw makeBusyError();
    return result;
  }

  async _appendRows(tableName, records) {
    if (!records || records.length === 0) return { appended: 0 };
    const model = MODEL_BY_TABLE[tableName];
    if (!model) throw new Error(`Unknown table: ${tableName}`);

    const validRecords = records.filter((record) => Boolean(record?.id));
    if (validRecords.length === 0) return { appended: 0 };

    const recordIds = Array.from(new Set(validRecords.map((r) => r.id)));
    let existing = [];
    if (tableName === 'campaign_leads') {
      const campIds = Array.from(new Set(validRecords.map((r) => r.campaign_id).filter(Boolean)));
      const leadIds = Array.from(new Set(validRecords.map((r) => r.lead_id).filter(Boolean)));
      existing = await this.prisma[model].findMany({
        where: {
          OR: [
            { id: { in: recordIds } },
            ...(campIds.length && leadIds.length
              ? [{ campaign_id: { in: campIds }, lead_id: { in: leadIds } }]
              : []),
          ],
        },
        select: { id: true, campaign_id: true, lead_id: true },
      });
    } else {
      existing = await this.prisma[model].findMany({
        where: { id: { in: recordIds } },
        select: { id: true },
      });
    }

    const seenIds = new Set(existing.map((row) => row.id));
    const seenComposite = new Set(
      tableName === 'campaign_leads'
        ? existing.map((row) => `${row.campaign_id}:${row.lead_id}`)
        : []
    );

    const rows = [];
    for (const record of validRecords) {
      if (seenIds.has(record.id)) continue;
      if (tableName === 'campaign_leads') {
        const compKey = `${record.campaign_id}:${record.lead_id}`;
        if (seenComposite.has(compKey)) continue;
        seenComposite.add(compKey);
      }
      seenIds.add(record.id);
      rows.push(pickModelFields(tableName, record));
    }

    if (rows.length === 0) return { appended: 0 };
    await guardAppend(this, tableName, rows);
    await this.prisma[model].createMany({ data: rows, skipDuplicates: true });
    return { appended: rows.length };
  }

  async deleteWhere(tableName, predicate) {
    const result = await withWorkerLock(this, () => this._deleteWhere(tableName, predicate));
    if (result?.busy) throw makeBusyError();
    return result;
  }

  async _deleteWhere(tableName, predicate) {
    const model = MODEL_BY_TABLE[tableName];
    if (!model) throw new Error(`Unknown table: ${tableName}`);
    const current = await this.getAll(tableName);
    const idsToDelete = current.filter(predicate).map((row) => row.id).filter(Boolean);
    if (idsToDelete.length === 0) return { deleted: 0 };
    const res = await this.prisma[model].deleteMany({
      where: { id: { in: idsToDelete } },
    });
    return { deleted: res.count };
  }

  async flushBatch({ upserts = {}, appends = {} }) {
    const result = await withWorkerLock(this, () => this._flushBatch({ upserts, appends }));
    if (result?.busy) throw makeBusyError();
    return result;
  }

  async _flushBatch({ upserts = {}, appends = {} }) {
    for (const [tableName, records] of Object.entries(upserts)) {
      if (records?.length) await this._upsertRows(tableName, records, 'id');
    }
    for (const [tableName, records] of Object.entries(appends)) {
      if (records?.length) await this._appendRows(tableName, records);
    }
  }
}

export class InMemoryRepository {
  constructor(initialData = {}) {
    this.tables = {};
    for (const name of KNOWN_TABLES) {
      this.tables[name] = (initialData[name] || []).map((r) => structuredClone(r));
    }
  }

  async transaction(fn) {
    return fn(this, null);
  }

  async loadTables(tableNames) {
    const out = {};
    for (const name of tableNames) {
      out[name] = (this.tables[name] || []).map((r) => structuredClone(r));
    }
    return out;
  }

  async getAll(tableName) {
    return (this.tables[tableName] || []).map((r) => structuredClone(r));
  }

  async findById(tableName, id) {
    if (!id) return null;
    const found = (this.tables[tableName] || []).find((r) => r.id === id);
    return found ? structuredClone(found) : null;
  }

  async findRecentInboxSendLogs(inboxId, sinceIso) {
    if (!inboxId) return [];
    const cutoff = sinceIso ? String(sinceIso) : '';
    return (this.tables.send_log || [])
      .filter(
        (log) =>
          log.inbox_id === inboxId &&
          ['sent', 'test_sent'].includes(log.event_type) &&
          (!cutoff || String(log.created_at || '') >= cutoff)
      )
      .map((log) => ({
        id: log.id,
        inbox_id: log.inbox_id,
        event_type: log.event_type,
        created_at: log.created_at,
      }));
  }

  async upsertRows(tableName, records, keyField = 'id') {
    this.tables[tableName] = this.tables[tableName] || [];
    let updated = 0;
    let appended = 0;

    for (const rec of records) {
      const key = String(rec[keyField] || '').trim().toLowerCase();
      const idx = this.tables[tableName].findIndex(
        (existing) => String(existing[keyField] || '').trim().toLowerCase() === key
      );
      if (idx >= 0) {
        this.tables[tableName][idx] = structuredClone(
          keyField === 'id' ? rec : { ...rec, id: this.tables[tableName][idx].id }
        );
        updated += 1;
      } else {
        this.tables[tableName].push(structuredClone(rec));
        appended += 1;
      }
    }
    return { updated, appended };
  }

  async appendRows(tableName, records) {
    this.tables[tableName] = this.tables[tableName] || [];
    const seen = new Set(
      this.tables[tableName].map((row) =>
        tableName === 'campaign_leads' ? `${row.campaign_id}:${row.lead_id}` : row.id
      )
    );
    let appended = 0;
    for (const rec of records) {
      const key = tableName === 'campaign_leads' ? `${rec.campaign_id}:${rec.lead_id}` : rec.id;
      if (seen.has(key)) continue;
      seen.add(key);
      this.tables[tableName].push(structuredClone(rec));
      appended += 1;
    }
    return { appended };
  }

  async flushBatch({ upserts = {}, appends = {} }) {
    for (const [tableName, records] of Object.entries(upserts)) {
      await this.upsertRows(tableName, records);
    }
    for (const [tableName, records] of Object.entries(appends)) {
      await this.appendRows(tableName, records);
    }
  }

  async deleteWhere(tableName, predicate) {
    this.tables[tableName] = this.tables[tableName] || [];
    const before = this.tables[tableName].length;
    this.tables[tableName] = this.tables[tableName].filter((row) => !predicate(row));
    return { deleted: before - this.tables[tableName].length };
  }
}

let sharedRepo = null;
export function getSharedRepository() {
  if (!sharedRepo) {
    sharedRepo = new DatabaseRepository();
  }
  return sharedRepo;
}
