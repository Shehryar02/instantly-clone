import { loadHostEnv } from './load-host-env.js';
import { markAppendRejected } from '../lib/campaigns/append-state.js';
import fs from 'node:fs/promises';
import { withWorkerLock } from '../lib/campaigns/worker-state.js';
import { listDeliveries, readDelivery, transitionDelivery, reconcileDeliveries } from '../lib/campaigns/delivery-state.js';
import { getSharedRepository } from '../lib/db/repository.js';

loadHostEnv();
const [command, ...args] = process.argv.slice(2);
const flag = (name) => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };

try {
  const repo = getSharedRepository();
  if (command === 'inspect') {
    const records = await listDeliveries(repo);
    console.log(JSON.stringify(records.map(({ key, state, id, messageId, created_at, updated_at, log_write_started }) => ({ key, state, id, messageId, created_at, updated_at, log_write_started })), null, 2));
  } else {
    if (!args.includes('--all-processes-stopped')) throw new Error('Stop web and worker processes and supply --all-processes-stopped');
    const result = await withWorkerLock(repo, async () => {
      if (command === 'reconcile') return reconcileDeliveries(repo);
      if (command === 'row-append-rejected') {
        await markAppendRejected(repo, flag('--table'), flag('--id'), flag('--evidence'));
        return;
      }
      const record = await readDelivery(repo, flag('--key'));
      const evidence = flag('--evidence');
      if (!record || !evidence || evidence.startsWith('--')) throw new Error('Delivery key and positive evidence reference required');
      if (command === 'not-delivered') {
        await transitionDelivery(repo, record, 'definitively_failed', { retryable: true, evidence, reconciled_by: 'offline-operator' });
      } else if (command === 'accepted') {
        const snapshot = JSON.parse(await fs.readFile(flag('--snapshot'), 'utf8'));
        if (snapshot.log?.id !== record.id || !snapshot.log?.inbox_id || (record.kind !== 'test' && snapshot.enrollment?.id !== record.campaign_lead_id)) throw new Error('Snapshot IDs do not match the durable claim');
        if (snapshot.inbox?.credentials_json) throw new Error('Snapshots must not include credentials');
        await transitionDelivery(repo, record, 'accepted', { snapshot, evidence, reconciled_by: 'offline-operator' });
        return reconcileDeliveries(repo);
      } else if (command === 'append-rejected' && record.state === 'accepted') {
        await markAppendRejected(repo, 'send_log', record.snapshot.log.id, evidence).catch(() => {});
        await transitionDelivery(repo, record, 'accepted', { log_write_started: false, evidence });
        return reconcileDeliveries(repo);
      } else if (command === 'update-rejected' && record.state === 'accepted') {
        const target = flag('--target');
        if (!['enrollment', 'inbox'].includes(target)) throw new Error('Invalid update target');
        await transitionDelivery(repo, record, 'accepted', { [`${target}_write_started`]: false, evidence });
        return reconcileDeliveries(repo);
      } else throw new Error('Unknown recovery command');
    });
    if (result?.busy) throw new Error('Operation lock remains; inspect and recover it first');
    console.log('Recovery operation recorded. Review delivery states and paused records before restart.');
  }
} catch {
  console.error('Recovery refused or failed. Follow deploy/DEPLOYMENT.md; do not delete claims or infer non-delivery from an absent Sent message.');
  process.exitCode = 1;
}
