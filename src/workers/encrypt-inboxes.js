import { getSharedRepository } from '../lib/sheets/repository.js';

// Run after backing up the spreadsheet and setting CREDENTIALS_ENCRYPTION_KEY.
const repo = getSharedRepository();
const inboxes = await repo.getAll('inboxes');
await repo.upsertRows('inboxes', inboxes);
console.log(`Encrypted credentials for ${inboxes.length} inboxes. Keep the encryption key backed up separately.`);
