import fs from 'node:fs';
import path from 'node:path';
import { google } from 'googleapis';
import { getEnv } from '../env.js';
import { TABLE_DEFINITIONS, columnLetter, normalizeHeaderKey } from './schema.js';

function normalizePrivateKey(rawKey) {
  if (!rawKey) return '';
  let key = String(rawKey).trim();
  // Strip accidental surrounding quotes from Vercel / .env paste
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  key = key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();

  // Re-wrap PEM header/footer cleanly if newlines inside body were collapsed into spaces
  const pemMatch = key.match(
    /-----BEGIN ([A-Z ]+)-----\s*([\s\S]+?)\s*-----END ([A-Z ]+)-----/
  );
  if (pemMatch) {
    const label = pemMatch[1];
    const body = pemMatch[2].replace(/\s+/g, '');
    const wrapped = body.match(/.{1,64}/g)?.join('\n') || body;
    return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----\n`;
  }
  return key;
}

export function getGoogleSheetsClient() {
  getEnv();
  let email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  let privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();

  const keyFile =
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if ((!email || !privateKey) && keyFile) {
    const resolvedPath = path.isAbsolute(keyFile)
      ? keyFile
      : path.resolve(/* turbopackIgnore: true */ process.cwd(), keyFile);
    const json = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ resolvedPath, 'utf8'));
    email = email || json.client_email;
    privateKey = privateKey || normalizePrivateKey(json.private_key);
  }

  if (!email || !privateKey || !spreadsheetId) {
    throw new Error(
      'Missing Google Sheets credentials. Set GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY (or GOOGLE_SERVICE_ACCOUNT_KEY_FILE), and GOOGLE_SHEETS_SPREADSHEET_ID.'
    );
  }

  const auth = new google.auth.JWT({
    email,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const sheets = google.sheets({ version: 'v4', auth });
  return { sheets, spreadsheetId };
}

/**
 * Ensures every requested table tab exists and has its header row populated
 * (and extends headers on existing tabs like "Leads" when new schema columns exist).
 */
export async function ensureTabsAndHeaders(sheets, spreadsheetId, tableNames) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title)',
  });

  const existingTitles = new Map();
  for (const s of meta.data.sheets || []) {
    if (s.properties?.title) {
      existingTitles.set(s.properties.title.toLowerCase(), s.properties.title);
    }
  }

  const addRequests = [];
  const resolvedTabNames = {};

  for (const tableName of tableNames) {
    const def = TABLE_DEFINITIONS[tableName];
    if (!def) throw new Error(`Unknown table: ${tableName}`);
    const existing = existingTitles.get(def.tabName.toLowerCase());
    if (existing) {
      resolvedTabNames[tableName] = existing;
    } else {
      resolvedTabNames[tableName] = def.tabName;
      addRequests.push({ addSheet: { properties: { title: def.tabName } } });
    }
  }

  if (addRequests.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: addRequests },
    });
  }

  // Batch-read row 1 of all requested tabs to initialize/extend headers
  const headerRanges = tableNames.map((t) => `${resolvedTabNames[t]}!1:1`);
  const headerRes = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: headerRanges,
  });

  const headerUpdates = [];
  const tableHeaders = {};

  (headerRes.data.valueRanges || []).forEach((vr, idx) => {
    const tableName = tableNames[idx];
    const def = TABLE_DEFINITIONS[tableName];
    const tabName = resolvedTabNames[tableName];
    const currentRow = (vr.values?.[0] || []).map((h) => String(h || '').trim());

    if (currentRow.length === 0) {
      const headers = def.columns.map((c) => c.header);
      tableHeaders[tableName] = headers;
      const endCol = columnLetter(headers.length - 1);
      headerUpdates.push({
        range: `${tabName}!A1:${endCol}1`,
        values: [headers],
      });
    } else {
      // Append any missing schema columns to the right of existing headers
      const existingNorm = new Set(currentRow.map(normalizeHeaderKey));
      const extended = [...currentRow];
      for (const col of def.columns) {
        if (
          !existingNorm.has(normalizeHeaderKey(col.key)) &&
          !existingNorm.has(normalizeHeaderKey(col.header))
        ) {
          extended.push(col.header);
        }
      }
      tableHeaders[tableName] = extended;
      if (extended.length > currentRow.length) {
        const endCol = columnLetter(extended.length - 1);
        headerUpdates.push({
          range: `${tabName}!A1:${endCol}1`,
          values: [extended],
        });
      }
    }
  });

  if (headerUpdates.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: headerUpdates,
      },
    });
  }

  return { resolvedTabNames, tableHeaders };
}
