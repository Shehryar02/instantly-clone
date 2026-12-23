import crypto from 'node:crypto';

const memoryAppends = new WeakMap();
const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');

function memoryStore(repo) {
  if (!memoryAppends.has(repo)) memoryAppends.set(repo, new Map());
  return memoryAppends.get(repo);
}

function isInMemory(repo) {
  return Boolean(repo?.tables && !repo?._prisma && typeof repo?.prisma === 'undefined');
}

export async function guardAppend(repo, table, records) {
  if (!records || records.length === 0) return;
  if (isInMemory(repo)) {
    const store = memoryStore(repo);
    for (const record of records) {
      if (!record.id) throw new Error('Durable append requires stable record IDs');
      const key = `${table}:${record.id}`;
      const existing = store.get(key);
      if (existing) {
        if (existing.state === 'definitively_rejected') {
          store.set(key, { table_name: table, record_id: record.id, state: 'write_started', prior_evidence: existing.evidence, created_at: new Date().toISOString() });
          continue;
        }
        throw new Error('An earlier append has an unresolved result; reconcile the stable row ID before another write');
      }
      store.set(key, { table_name: table, record_id: record.id, state: 'write_started', created_at: new Date().toISOString() });
    }
    return;
  }

  for (const record of records) {
    if (!record.id) throw new Error('Durable append requires stable record IDs');
    const id = digest(`${table}:${record.id}`);
    const nowIso = new Date().toISOString();
    const existing = await repo.prisma.appendJournal.findUnique({ where: { id } });
    if (existing) {
      if (existing.state === 'definitively_rejected') {
        await repo.prisma.appendJournal.update({
          where: { id },
          data: { state: 'write_started', created_at: nowIso },
        });
        continue;
      }
      throw new Error('An earlier append has an unresolved result; reconcile the stable row ID before another write');
    }
    try {
      await repo.prisma.appendJournal.create({
        data: {
          id,
          table_name: table,
          record_id: record.id,
          state: 'write_started',
          created_at: nowIso,
        },
      });
    } catch (error) {
      if (error?.code === 'P2002') {
        throw new Error('An earlier append has an unresolved result; reconcile the stable row ID before another write');
      }
      throw error;
    }
  }
}

export async function markAppendRejected(repo, table, id, evidence) {
  if (!evidence) throw new Error('Append evidence does not match');
  if (isInMemory(repo)) {
    const store = memoryStore(repo);
    const key = `${table}:${id}`;
    const marker = store.get(key);
    if (!marker || marker.table_name !== table || marker.record_id !== id) {
      throw new Error('Append evidence does not match');
    }
    store.set(key, { ...marker, state: 'definitively_rejected', evidence, reconciled_at: new Date().toISOString() });
    return;
  }

  const journalId = digest(`${table}:${id}`);
  const marker = await repo.prisma.appendJournal.findUnique({ where: { id: journalId } });
  if (!marker || marker.table_name !== table || marker.record_id !== id) {
    throw new Error('Append evidence does not match');
  }
  await repo.prisma.appendJournal.update({
    where: { id: journalId },
    data: {
      state: 'definitively_rejected',
      evidence,
      reconciled_at: new Date().toISOString(),
    },
  });
}
