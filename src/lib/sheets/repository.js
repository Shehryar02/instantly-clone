import { getGoogleSheetsClient, ensureTabsAndHeaders } from './client.js';
import {
  TABLE_DEFINITIONS,
  columnLetter,
  objectToRow,
  rowToObject,
} from './schema.js';

/**
 * Batched Google Sheets repository.
 * Minimizes API calls by loading multiple tables via `batchGet` and flushing
 * row updates via `batchUpdate` + `append`.
 */
export class SheetsRepository {
  constructor(options = {}) {
    this.sheets = options.sheets || null;
    this.spreadsheetId = options.spreadsheetId || null;
    this.headersByTable = {};
    this.tabNamesByTable = {};
    this.rowCountByTable = {};
    this.rowIndexByTable = {}; // tableName -> Map<id, 1-based row number>
    this.ensuredTables = new Set();
  }

  async _ensureClient() {
    if (!this.sheets || !this.spreadsheetId) {
      const client = getGoogleSheetsClient();
      this.sheets = client.sheets;
      this.spreadsheetId = client.spreadsheetId;
    }
  }

  async ensureTables(tableNames) {
    await this._ensureClient();
    const missing = tableNames.filter((t) => !this.ensuredTables.has(t));
    if (missing.length === 0) return;

    const { resolvedTabNames, tableHeaders } = await ensureTabsAndHeaders(
      this.sheets,
      this.spreadsheetId,
      missing
    );

    for (const t of missing) {
      this.tabNamesByTable[t] = resolvedTabNames[t];
      this.headersByTable[t] = tableHeaders[t];
      this.ensuredTables.add(t);
    }
  }

  /**
   * Batch-read one or more tables in a single Google Sheets `batchGet` request.
   */
  async loadTables(tableNames) {
    await this.ensureTables(tableNames);
    const ranges = tableNames.map((t) => {
      const tab = this.tabNamesByTable[t];
      const endCol = columnLetter(Math.max(0, (this.headersByTable[t]?.length || 1) - 1));
      return `${tab}!A:${endCol}`;
    });

    const res = await this.sheets.spreadsheets.values.batchGet({
      spreadsheetId: this.spreadsheetId,
      ranges,
    });

    const result = {};
    (res.data.valueRanges || []).forEach((vr, idx) => {
      const tableName = tableNames[idx];
      const rows = vr.values || [];
      this.rowCountByTable[tableName] = Math.max(0, rows.length - 1);
      const headers =
        rows.length > 0
          ? rows[0].map((h) => String(h || '').trim())
          : this.headersByTable[tableName];

      this.headersByTable[tableName] = headers;
      const rowIndexMap = new Map();
      const records = [];

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.every((cell) => cell === '' || cell === undefined || cell === null)) {
          continue;
        }
        const obj = rowToObject(tableName, headers, row);
        if (obj.id) {
          rowIndexMap.set(obj.id, i + 1); // 1-based sheet row
        }
        records.push(obj);
      }

      this.rowIndexByTable[tableName] = rowIndexMap;
      result[tableName] = records;
    });

    return result;
  }

  async getAll(tableName) {
    const data = await this.loadTables([tableName]);
    return data[tableName] || [];
  }

  /**
   * Batched upsert: updates existing rows (by `id`) via a single `batchUpdate`,
   * and appends new rows via `append`.
   */
  async upsertRows(tableName, records, keyField = 'id') {
    if (!records || records.length === 0) return { updated: 0, appended: 0 };

    await this.ensureTables([tableName]);
    if (!this.rowIndexByTable[tableName]) {
      await this.loadTables([tableName]);
    }

    const headers = this.headersByTable[tableName];
    const tabName = this.tabNamesByTable[tableName];
    const endCol = columnLetter(headers.length - 1);
    const rowIndexMap = this.rowIndexByTable[tableName];

    // If keyField !== 'id', build a quick lookup from loaded records
    let altRowMap = null;
    let existingByKey = new Map();
    if (keyField !== 'id') {
      const existing = await this.getAll(tableName);
      altRowMap = new Map();
      existingByKey = new Map(existing.map((rec) => [String(rec[keyField] || '').trim().toLowerCase(), rec]));
      for (const rec of existing) {
        const keyVal = String(rec[keyField] || '').trim().toLowerCase();
        const rowNum = this.rowIndexByTable[tableName]?.get(rec.id);
        if (keyVal && rowNum) altRowMap.set(keyVal, rowNum);
      }
    }

    const updates = [];
    const appends = [];

    const uniqueRecords = [...new Map(records.map((r) => [String(r[keyField] || '').trim().toLowerCase(), r])).values()];
    for (let record of uniqueRecords) {
      const prior = existingByKey.get(String(record[keyField] || '').trim().toLowerCase());
      if (prior && keyField !== 'id') record = { ...record, id: prior.id };
      const rowValues = objectToRow(tableName, record, headers);
      const matchedRow =
        keyField === 'id'
          ? rowIndexMap.get(record.id)
          : altRowMap?.get(String(record[keyField] || '').trim().toLowerCase());

      if (matchedRow) {
        updates.push({
          range: `${tabName}!A${matchedRow}:${endCol}${matchedRow}`,
          values: [rowValues],
        });
      } else {
        appends.push({ record, rowValues });
      }
    }

    if (updates.length > 0) {
      await this.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: updates,
        },
      });
    }

    if (appends.length > 0) {
      const appendRes = await this.sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${tabName}!A:${endCol}`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: appends.map((a) => a.rowValues),
        },
      });

      // Track newly appended row numbers if returned
      const updatedRange = appendRes.data.updates?.updatedRange || '';
      const match = updatedRange.match(/![A-Z]+(\d+):/);
      if (match) {
        let startRow = Number(match[1]);
        for (const item of appends) {
          if (item.record.id) rowIndexMap.set(item.record.id, startRow);
          startRow += 1;
        }
      } else {
        // Force index refresh on next write
        delete this.rowIndexByTable[tableName];
      }
    }

    return { updated: updates.length, appended: appends.length };
  }

  async appendRows(tableName, records) {
    if (!records || records.length === 0) return { appended: 0 };
    let rows = records;
    if (tableName === 'campaign_leads') {
      const current = await this.getAll(tableName);
      const seen = new Set(current.map((row) => `${row.campaign_id}:${row.lead_id}`));
      rows = [];
      for (const record of records) {
        const key = `${record.campaign_id}:${record.lead_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(record);
      }
      if (rows.length === 0) return { appended: 0 };
    }
    await this.ensureTables([tableName]);
    const headers = this.headersByTable[tableName];
    const tabName = this.tabNamesByTable[tableName];
    const endCol = columnLetter(headers.length - 1);
    const values = rows.map((r) => objectToRow(tableName, r, headers));

    await this.sheets.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${tabName}!A:${endCol}`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values },
    });

    delete this.rowIndexByTable[tableName];
    return { appended: rows.length };
  }

  /**
   * Deletes all rows matching `predicate` by clearing data rows and rewriting kept rows.
   */
  async deleteWhere(tableName, predicate) {
    await this.ensureTables([tableName]);
    const current = await this.getAll(tableName);
    const kept = current.filter((row) => !predicate(row));
    const deletedCount = current.length - kept.length;
    if (deletedCount === 0) return { deleted: 0 };

    const headers = this.headersByTable[tableName];
    const tabName = this.tabNamesByTable[tableName];
    const endCol = columnLetter(headers.length - 1);

    // Rewrite and clear the old tail in one request, avoiding clear-then-write data loss.
    const values = kept.map((r) => objectToRow(tableName, r, headers));
    const previousRows = this.rowCountByTable[tableName] ?? current.length;
    while (values.length < previousRows) values.push(headers.map(() => ''));
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `${tabName}!A2:${endCol}${previousRows + 1}`,
      valueInputOption: 'RAW',
      requestBody: { values },
    });

    delete this.rowIndexByTable[tableName];
    return { deleted: deletedCount };
  }

  /**
   * Flushes batched updates across multiple tables in one `batchUpdate` call +
   * one `append` call per table that has new rows.
   */
  async flushBatch({ upserts = {}, appends = {} }) {
    const tableNames = Array.from(new Set([...Object.keys(upserts), ...Object.keys(appends)]));
    if (tableNames.length === 0) return;

    await this.ensureTables(tableNames);
    const unloaded = tableNames.filter((t) => !this.rowIndexByTable[t]);
    if (unloaded.length > 0) {
      await this.loadTables(unloaded);
    }

    const batchUpdates = [];
    const pendingAppends = {};

    for (const tableName of Object.keys(upserts)) {
      const records = upserts[tableName] || [];
      if (!records.length) continue;
      const headers = this.headersByTable[tableName];
      const tabName = this.tabNamesByTable[tableName];
      const endCol = columnLetter(headers.length - 1);
      const rowIndexMap = this.rowIndexByTable[tableName];

      for (const record of records) {
        const rowValues = objectToRow(tableName, record, headers);
        const matchedRow = rowIndexMap?.get(record.id);
        if (matchedRow) {
          batchUpdates.push({
            range: `${tabName}!A${matchedRow}:${endCol}${matchedRow}`,
            values: [rowValues],
          });
        } else {
          pendingAppends[tableName] = pendingAppends[tableName] || [];
          pendingAppends[tableName].push(record);
        }
      }
    }

    for (const tableName of Object.keys(appends)) {
      const records = appends[tableName] || [];
      if (!records.length) continue;
      pendingAppends[tableName] = pendingAppends[tableName] || [];
      pendingAppends[tableName].push(...records);
    }

    if (batchUpdates.length > 0) {
      await this.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: batchUpdates,
        },
      });
    }

    for (const [tableName, records] of Object.entries(pendingAppends)) {
      if (records.length > 0) {
        await this.appendRows(tableName, records);
      }
    }
  }
}

/**
 * In-memory repository implementing the exact same interface as `SheetsRepository`
 * for fast, deterministic unit tests.
 */
export class InMemoryRepository {
  constructor(initialData = {}) {
    this.tables = {};
    for (const name of Object.keys(TABLE_DEFINITIONS)) {
      this.tables[name] = (initialData[name] || []).map((r) => structuredClone(r));
    }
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
        this.tables[tableName][idx] = structuredClone(keyField === 'id' ? rec : { ...rec, id: this.tables[tableName][idx].id });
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
    const seen = tableName === 'campaign_leads'
      ? new Set(this.tables[tableName].map((row) => `${row.campaign_id}:${row.lead_id}`))
      : null;
    let appended = 0;
    for (const rec of records) {
      if (seen) {
        const key = `${rec.campaign_id}:${rec.lead_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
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
    sharedRepo = new SheetsRepository();
  }
  return sharedRepo;
}
