import { encryptCredentials, decryptCredentials } from '../crypto/credentials.js';
/**
 * Google Sheets database schema for all 7 Phase-1 tables.
 * Header normalization allows seamless compatibility with the existing
 * staging sheet tab ("Leads").
 */

export const TABLE_DEFINITIONS = {
  leads: {
    tabName: 'Leads',
    columns: [
      { key: 'id', header: 'ID', type: 'string' },
      { key: 'name', header: 'Name', type: 'string' },
      { key: 'business', header: 'Business', type: 'string' },
      { key: 'email', header: 'Email', type: 'string' },
      { key: 'verification', header: 'Verification', type: 'string', default: 'Unverified' },
      { key: 'source', header: 'Source', type: 'string', default: 'Manual' },
      { key: 'synced_at', header: 'Synced At', type: 'string' },
      { key: 'first_name', header: 'first_name', type: 'string' },
      { key: 'last_name', header: 'last_name', type: 'string' },
      { key: 'list_name', header: 'list_name', type: 'string' },
      { key: 'timezone', header: 'timezone', type: 'string' },
      { key: 'custom_fields_json', header: 'custom_fields_json', type: 'json', default: {} },
      { key: 'created_at', header: 'created_at', type: 'string' },
    ],
  },
  campaigns: {
    tabName: 'campaigns',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'name', header: 'name', type: 'string' },
      { key: 'status', header: 'status', type: 'string', default: 'draft' },
      { key: 'scheduled_at', header: 'scheduled_at', type: 'string' },
      { key: 'lead_filter_json', header: 'lead_filter_json', type: 'json', default: {} },
      { key: 'inbox_ids_json', header: 'inbox_ids_json', type: 'json', default: [] },
      { key: 'per_inbox_daily_cap', header: 'per_inbox_daily_cap', type: 'number', default: 30 },
      { key: 'rotation_rule', header: 'rotation_rule', type: 'string', default: 'round_robin' },
      { key: 'timezone', header: 'timezone', type: 'string', default: 'UTC' },
      { key: 'timezone_mode', header: 'timezone_mode', type: 'string', default: 'fixed' },
      {
        key: 'sending_days_json',
        header: 'sending_days_json',
        type: 'json',
        default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      },
      { key: 'window_start', header: 'window_start', type: 'string', default: '09:00' },
      { key: 'window_end', header: 'window_end', type: 'string', default: '17:00' },
      { key: 'daily_limit', header: 'daily_limit', type: 'number', default: 50 },
      { key: 'min_delay_sec', header: 'min_delay_sec', type: 'number', default: 120 },
      { key: 'max_delay_sec', header: 'max_delay_sec', type: 'number', default: 540 },
      { key: 'stop_on_reply', header: 'stop_on_reply', type: 'boolean', default: true },
      { key: 'stop_on_bounce', header: 'stop_on_bounce', type: 'boolean', default: true },
      { key: 'stop_on_unsubscribe', header: 'stop_on_unsubscribe', type: 'boolean', default: true },
      { key: 'bounce_threshold_pct', header: 'bounce_threshold_pct', type: 'number', default: 4 },
      { key: 'physical_address', header: 'physical_address', type: 'string' },
      { key: 'unsubscribe_text', header: 'unsubscribe_text', type: 'string', default: 'Unsubscribe' },
      { key: 'include_unsubscribe_footer', header: 'include_unsubscribe_footer', type: 'boolean', default: false },
      { key: 'rr_cursor', header: 'rr_cursor', type: 'number', default: 0 },
      { key: 'pause_reason', header: 'pause_reason', type: 'string' },
      { key: 'created_at', header: 'created_at', type: 'string' },
      { key: 'updated_at', header: 'updated_at', type: 'string' },
    ],
  },
  campaign_steps: {
    tabName: 'campaign_steps',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'campaign_id', header: 'campaign_id', type: 'string' },
      { key: 'step_number', header: 'step_number', type: 'number', default: 1 },
      { key: 'delay_days_min', header: 'delay_days_min', type: 'number', default: 0 },
      { key: 'delay_days_max', header: 'delay_days_max', type: 'number', default: 0 },
      { key: 'delay_hours_min', header: 'delay_hours_min', type: 'number', default: 0 },
      { key: 'delay_hours_max', header: 'delay_hours_max', type: 'number', default: 0 },
      { key: 'subject', header: 'subject', type: 'string' },
      { key: 'body', header: 'body', type: 'string' },
      { key: 'variants_json', header: 'variants_json', type: 'json', default: [] },
      { key: 'created_at', header: 'created_at', type: 'string' },
    ],
  },
  campaign_leads: {
    tabName: 'campaign_leads',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'campaign_id', header: 'campaign_id', type: 'string' },
      { key: 'lead_id', header: 'lead_id', type: 'string' },
      { key: 'assigned_inbox_id', header: 'assigned_inbox_id', type: 'string' },
      { key: 'current_step', header: 'current_step', type: 'number', default: 0 },
      { key: 'status', header: 'status', type: 'string', default: 'pending' },
      { key: 'skip_reason', header: 'skip_reason', type: 'string' },
      { key: 'next_send_at', header: 'next_send_at', type: 'string' },
      { key: 'last_sent_at', header: 'last_sent_at', type: 'string' },
      { key: 'thread_id', header: 'thread_id', type: 'string' },
      { key: 'message_id', header: 'message_id', type: 'string' },
      { key: 'step1_subject', header: 'step1_subject', type: 'string' },
      { key: 'variant_id', header: 'variant_id', type: 'string' },
      { key: 'error_count', header: 'error_count', type: 'number', default: 0 },
      { key: 'soft_bounce_count', header: 'soft_bounce_count', type: 'number', default: 0 },
      { key: 'last_error', header: 'last_error', type: 'string' },
      { key: 'updated_at', header: 'updated_at', type: 'string' },
    ],
  },
  inboxes: {
    tabName: 'inboxes',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'email', header: 'email', type: 'string' },
      { key: 'display_name', header: 'display_name', type: 'string' },
      { key: 'provider', header: 'provider', type: 'string', default: 'smtp_imap' },
      { key: 'credentials_json', header: 'credentials_json', type: 'json', default: {} },
      { key: 'status', header: 'status', type: 'string', default: 'active' },
      { key: 'daily_cap', header: 'daily_cap', type: 'number', default: 30 },
      { key: 'hourly_cap', header: 'hourly_cap', type: 'number', default: 10 },
      { key: 'timezone', header: 'timezone', type: 'string', default: 'UTC' },
      { key: 'warmup_enabled', header: 'warmup_enabled', type: 'boolean', default: false },
      { key: 'warmup_start_date', header: 'warmup_start_date', type: 'string' },
      { key: 'warmup_start_cap', header: 'warmup_start_cap', type: 'number', default: 5 },
      { key: 'warmup_increment_per_day', header: 'warmup_increment_per_day', type: 'number', default: 3 },
      { key: 'sent_today', header: 'sent_today', type: 'number', default: 0 },
      { key: 'sent_today_date', header: 'sent_today_date', type: 'string' },
      { key: 'sent_this_hour', header: 'sent_this_hour', type: 'number', default: 0 },
      { key: 'sent_hour_key', header: 'sent_hour_key', type: 'string' },
      { key: 'consecutive_errors', header: 'consecutive_errors', type: 'number', default: 0 },
      { key: 'last_polled_at', header: 'last_polled_at', type: 'string' },
      { key: 'pause_reason', header: 'pause_reason', type: 'string' },
    ],
  },
  suppression_list: {
    tabName: 'suppression_list',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'email', header: 'email', type: 'string' },
      { key: 'reason', header: 'reason', type: 'string' },
      { key: 'source_campaign_id', header: 'source_campaign_id', type: 'string' },
      { key: 'details', header: 'details', type: 'string' },
      { key: 'created_at', header: 'created_at', type: 'string' },
    ],
  },
  worker_state: {
    tabName: 'worker_state',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'updated_at', header: 'updated_at', type: 'string' },
      { key: 'payload_json', header: 'payload_json', type: 'json', default: {} },
    ],
  },
  send_log: {
    tabName: 'send_log',
    columns: [
      { key: 'id', header: 'id', type: 'string' },
      { key: 'campaign_id', header: 'campaign_id', type: 'string' },
      { key: 'campaign_lead_id', header: 'campaign_lead_id', type: 'string' },
      { key: 'lead_id', header: 'lead_id', type: 'string' },
      { key: 'inbox_id', header: 'inbox_id', type: 'string' },
      { key: 'step_number', header: 'step_number', type: 'number', default: 1 },
      { key: 'variant_id', header: 'variant_id', type: 'string' },
      { key: 'event_type', header: 'event_type', type: 'string' },
      { key: 'message_id', header: 'message_id', type: 'string' },
      { key: 'thread_id', header: 'thread_id', type: 'string' },
      { key: 'error_message', header: 'error_message', type: 'string' },
      { key: 'created_at', header: 'created_at', type: 'string' },
    ],
  },
};

export function normalizeHeaderKey(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

export function columnLetter(indexZeroBased) {
  let num = indexZeroBased + 1;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters;
}

function parseValue(raw, colDef) {
  if (raw === undefined || raw === null || raw === '') {
    if (colDef.default !== undefined) {
      return typeof colDef.default === 'object' ? structuredClone(colDef.default) : colDef.default;
    }
    return colDef.type === 'number' ? 0 : colDef.type === 'boolean' ? false : '';
  }

  switch (colDef.type) {
    case 'number': {
      const n = Number(raw);
      return Number.isFinite(n) ? n : colDef.default ?? 0;
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw;
      const s = String(raw).trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'yes';
    }
    case 'json': {
      if (typeof raw === 'object') return raw;
      try {
        return JSON.parse(raw);
      } catch {
        return colDef.default !== undefined ? structuredClone(colDef.default) : {};
      }
    }
    default:
      return String(raw);
  }
}

function serializeValue(val, colDef) {
  if (val === undefined || val === null) {
    if (colDef.default !== undefined) {
      return colDef.type === 'json' ? JSON.stringify(colDef.default) : String(colDef.default);
    }
    return '';
  }
  if (colDef.type === 'json') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  if (colDef.type === 'boolean') {
    return val ? 'TRUE' : 'FALSE';
  }
  return String(val);
}

export function rowToObject(tableName, headers, row) {
  const def = TABLE_DEFINITIONS[tableName];
  if (!def) throw new Error(`Unknown table: ${tableName}`);

  const headerIndex = new Map();
  headers.forEach((h, idx) => headerIndex.set(normalizeHeaderKey(h), idx));

  const obj = {};
  const knownKeys = new Set();

  for (const col of def.columns) {
    knownKeys.add(normalizeHeaderKey(col.header));
    knownKeys.add(normalizeHeaderKey(col.key));
    const idx =
      headerIndex.get(normalizeHeaderKey(col.key)) ??
      headerIndex.get(normalizeHeaderKey(col.header));
    const raw = idx !== undefined ? row[idx] : undefined;
    obj[col.key] = parseValue(raw, col);
  }

  // Capture any extra custom sheet columns on the leads table so {{custom_col}} works directly
  if (tableName === 'leads') {
    const extra = {};
    headers.forEach((h, idx) => {
      const norm = normalizeHeaderKey(h);
      if (norm && !knownKeys.has(norm) && row[idx] !== undefined && row[idx] !== '') {
        extra[norm] = String(row[idx]);
      }
    });
    if (Object.keys(extra).length > 0) {
      obj.custom_fields_json = { ...extra, ...(obj.custom_fields_json || {}) };
    }
    // Derive first_name / last_name if missing
    if (!obj.first_name && obj.name) {
      const parts = obj.name.trim().split(/\s+/);
      obj.first_name = parts[0] || '';
      if (!obj.last_name && parts.length > 1) {
        obj.last_name = parts.slice(1).join(' ');
      }
    }
  }

  if (tableName === 'inboxes') obj.credentials_json = decryptCredentials(obj.credentials_json);
  return obj;
}

export function objectToRow(tableName, obj, existingHeaders = null) {
  const def = TABLE_DEFINITIONS[tableName];
  if (!def) throw new Error(`Unknown table: ${tableName}`);
  if (tableName === 'inboxes') obj = { ...obj, credentials_json: encryptCredentials(obj.credentials_json) };

  if (!existingHeaders || existingHeaders.length === 0) {
    return def.columns.map((col) => serializeValue(obj[col.key], col));
  }

  // Respect existing column order when headers already exist
  const colByNorm = new Map();
  for (const col of def.columns) {
    colByNorm.set(normalizeHeaderKey(col.key), col);
    colByNorm.set(normalizeHeaderKey(col.header), col);
  }

  return existingHeaders.map((h) => {
    const norm = normalizeHeaderKey(h);
    const col = colByNorm.get(norm);
    if (col) return serializeValue(obj[col.key], col);
    if (tableName === 'leads' && obj.custom_fields_json?.[norm] !== undefined) {
      return String(obj.custom_fields_json[norm]);
    }
    return '';
  });
}
