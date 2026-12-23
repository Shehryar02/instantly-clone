import { pathToFileURL } from 'node:url';
import { getSharedRepository } from '../lib/db/repository.js';
import { credentialStorageStatus } from '../lib/crypto/credentials.js';
import { withWorkerLock } from '../lib/campaigns/worker-state.js';

export async function reportCredentials(repo) {
  const rows = await repo.prisma.inbox.findMany({ select: { credentials_json: true } });
  const report = { total: 0, empty: 0, plaintext: 0, encrypted_valid: 0, encrypted_unreadable: 0, invalid_json: 0 };
  for (const row of rows) {
    report.total += 1;
    report[credentialStorageStatus(row.credentials_json)] += 1;
  }
  return report;
}

export async function main() {
  const repo = getSharedRepository();
  const report = await reportCredentials(repo);
  console.log(JSON.stringify({ mode: 'dry-run', ...report }));
  if (!process.argv.includes('--apply')) return;
  if (!process.argv.includes('--backup-confirmed')) throw new Error('Apply requires --backup-confirmed after an offline backup');
  if (report.invalid_json || report.encrypted_unreadable) throw new Error('Migration refused: unreadable credential rows');
  if (process.env.CREDENTIALS_ENCRYPTED_ONLY === '1') throw new Error('Disable strict reads while migrating legacy plaintext');
  const result = await withWorkerLock(repo, async () => {
    const inboxes = await repo.getAll('inboxes');
    await repo.upsertRows('inboxes', inboxes);
  });
  if (result?.busy) throw new Error('Workspace busy; migration refused');
  console.log('Migration finished. Rerun the dry-run report before enabling encrypted-only reads.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Credential report/migration failed; no credentials are printed');
    process.exitCode = 1;
  });
}
