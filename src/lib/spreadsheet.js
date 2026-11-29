import * as XLSX from 'xlsx';

export const VERIFICATION_OPTIONS = ['Valid', 'Risky', 'Invalid', 'Unverified'];

const NAME_ALIASES = ['name', 'full name', 'fullname', 'contact', 'contact name', 'lead name', 'person'];
const FIRST_NAME_ALIASES = ['first name', 'firstname', 'first', 'fname', 'given name'];
const LAST_NAME_ALIASES = ['last name', 'lastname', 'last', 'lname', 'surname', 'family name'];
const BUSINESS_ALIASES = [
  'business',
  'business name',
  'company',
  'company name',
  'organization',
  'org',
  'account',
  'employer',
  'agency',
];
const EMAIL_ALIASES = ['email', 'email address', 'e-mail', 'work email', 'mail', 'contact email'];
const VERIFICATION_ALIASES = ['verification', 'status', 'email status', 'verified', 'validity', 'state'];

function normalizeHeader(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function findMatchingHeader(headers, aliases) {
  const normalized = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  for (const alias of aliases) {
    const exact = normalized.find((h) => h.norm === alias);
    if (exact) return exact.raw;
  }
  for (const alias of aliases) {
    const partial = normalized.find((h) => h.norm.includes(alias));
    if (partial) return partial.raw;
  }
  return '';
}

export function detectColumnMapping(headers) {
  const nameCol = findMatchingHeader(headers, NAME_ALIASES);
  const firstNameCol = nameCol ? '' : findMatchingHeader(headers, FIRST_NAME_ALIASES);
  const lastNameCol = nameCol ? '' : findMatchingHeader(headers, LAST_NAME_ALIASES);

  return {
    name: nameCol,
    firstName: firstNameCol,
    lastName: lastNameCol,
    business: findMatchingHeader(headers, BUSINESS_ALIASES),
    email: findMatchingHeader(headers, EMAIL_ALIASES),
    verification: findMatchingHeader(headers, VERIFICATION_ALIASES),
  };
}

export function normalizeVerification(value, fallback = 'Unverified') {
  const clean = String(value || '').trim().toLowerCase();
  if (!clean) return fallback;
  const matched = VERIFICATION_OPTIONS.find((opt) => opt.toLowerCase() === clean);
  if (matched) return matched;
  if (clean === 'true' || clean === 'yes' || clean === 'ok' || clean === 'deliverable') return 'Valid';
  if (clean === 'false' || clean === 'no' || clean === 'bad' || clean === 'undeliverable' || clean === 'bounce')
    return 'Invalid';
  if (clean === 'catch-all' || clean === 'catchall' || clean === 'accept_all' || clean === 'unknown')
    return 'Risky';
  return fallback;
}

/**
 * Parse a CSV, XLSX, or XLS File into workbook sheet metadata + row data.
 */
export async function parseSpreadsheetFile(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetNames = workbook.SheetNames || [];

  const sheets = {};
  for (const sheetName of sheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', blankrows: false });

    if (!matrix || matrix.length === 0) {
      sheets[sheetName] = { headers: [], rows: [] };
      continue;
    }

    const rawHeaders = matrix[0].map((cell, idx) => {
      const label = String(cell ?? '').trim();
      return label || `Column ${idx + 1}`;
    });

    // Deduplicate headers if a file has repeated column names
    const seen = new Map();
    const headers = rawHeaders.map((h) => {
      const count = seen.get(h) || 0;
      seen.set(h, count + 1);
      return count === 0 ? h : `${h} (${count + 1})`;
    });

    const rows = matrix
      .slice(1)
      .map((rowArr) => {
        const record = {};
        let hasContent = false;
        headers.forEach((header, idx) => {
          const val = rowArr[idx] !== undefined && rowArr[idx] !== null ? String(rowArr[idx]).trim() : '';
          if (val) hasContent = true;
          record[header] = val;
        });
        return hasContent ? record : null;
      })
      .filter(Boolean);

    sheets[sheetName] = { headers, rows };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const sourceType = ext === 'csv' || ext === 'tsv' ? 'CSV Upload' : 'Excel Upload';

  return {
    fileName: file.name,
    sourceType,
    sheetNames,
    sheets,
  };
}

/**
 * Convert parsed rows into normalized lead objects using a column mapping.
 */
export function mapRowsToLeads(
  rows,
  mapping,
  { defaultVerification = 'Unverified', source = 'CSV Upload', listName = '' } = {}
) {
  const mappedHeaders = new Set(
    [mapping.name, mapping.firstName, mapping.lastName, mapping.business, mapping.email, mapping.verification]
      .filter(Boolean)
  );

  return rows
    .map((row) => {
      let resolvedName = '';
      let firstName = mapping.firstName ? String(row[mapping.firstName] || '').trim() : '';
      let lastName = mapping.lastName ? String(row[mapping.lastName] || '').trim() : '';

      if (mapping.name) {
        resolvedName = String(row[mapping.name] || '').trim();
        const parts = resolvedName.split(/\s+/).filter(Boolean);
        if (!firstName && parts.length > 0) firstName = parts[0];
        if (!lastName && parts.length > 1) lastName = parts.slice(1).join(' ');
      } else {
        resolvedName = [firstName, lastName].filter(Boolean).join(' ');
      }

      const resolvedBusiness = mapping.business ? String(row[mapping.business] || '').trim() : '';
      const resolvedEmail = mapping.email ? String(row[mapping.email] || '').trim().toLowerCase() : '';
      const resolvedVerification = mapping.verification
        ? normalizeVerification(row[mapping.verification], defaultVerification)
        : defaultVerification;

      if (!resolvedName && !resolvedEmail) return null;

      const customFields = {};
      let detectedList = listName;
      let detectedTimezone = '';

      for (const [header, val] of Object.entries(row)) {
        if (mappedHeaders.has(header) || val === '') continue;
        const normKey = normalizeHeader(header).replace(/\s+/g, '_');
        if (normKey === 'list' || normKey === 'list_name') {
          if (!detectedList) detectedList = String(val).trim();
        } else if (normKey === 'timezone' || normKey === 'tz') {
          detectedTimezone = String(val).trim();
        } else {
          customFields[normKey] = String(val).trim();
        }
      }

      return {
        id: crypto.randomUUID(),
        name: resolvedName || resolvedEmail.split('@')[0] || 'Unnamed Lead',
        first_name: firstName,
        last_name: lastName,
        business: resolvedBusiness,
        email: resolvedEmail,
        verification: resolvedVerification,
        list_name: detectedList,
        timezone: detectedTimezone,
        custom_fields_json: customFields,
        source,
        synced: false,
        syncedAt: null,
      };
    })
    .filter(Boolean);
}

/**
 * Export leads as a downloadable CSV string.
 */
export function leadsToCsv(leads) {
  const header = ['Name', 'Business', 'Email', 'Verification', 'Source', 'Synced', 'Synced At'];
  const escapeCell = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    header.join(','),
    ...leads.map((l) =>
      [
        l.name,
        l.business || '',
        l.email,
        l.verification,
        l.source || 'Manual',
        l.synced ? 'Yes' : 'No',
        l.syncedAt || '',
      ]
        .map(escapeCell)
        .join(',')
    ),
  ];
  return lines.join('\r\n');
}

/**
 * Exports suppression entries (including Warm Leads) as a downloadable .xlsx file.
 * Creates separate sheets when exporting mixed categories ("Warm Leads" + "All Suppressed").
 */
export function downloadSuppressionExcel(entries, { filename = 'suppression-leads.xlsx', splitWarmSheet = true } = {}) {
  const toRow = (item) => ({
    Email: item.email || '',
    Name: item.lead_name || '',
    Business: item.lead_business || '',
    Category: item.reason === 'warm_lead' ? 'Warm Lead' : item.reason || '',
    Campaign: item.campaign_name || item.source_campaign_id || '',
    Details: item.details || '',
    'Added At': item.created_at || '',
  });

  const wb = XLSX.utils.book_new();
  const warmEntries = entries.filter((e) => e.reason === 'warm_lead');

  if (splitWarmSheet && warmEntries.length > 0 && warmEntries.length < entries.length) {
    const warmSheet = XLSX.utils.json_to_sheet(warmEntries.map(toRow));
    XLSX.utils.book_append_sheet(wb, warmSheet, 'Warm Leads');
  }

  const allSheet = XLSX.utils.json_to_sheet(entries.map(toRow));
  XLSX.utils.book_append_sheet(
    wb,
    allSheet,
    warmEntries.length === entries.length && entries.length > 0 ? 'Warm Leads' : 'Suppressed Leads'
  );

  XLSX.writeFile(wb, filename);
}
