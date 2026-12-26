import { withWorkerLock } from './worker-state.js';
import { beginDelivery, transitionDelivery, commitAcceptedDelivery, listDeliveries } from './delivery-state.js';
import { inboxHasCapacity } from './scheduler.js';
import { sendWithRetry } from '../email/transport.js';
import { assertOutboundSendingEnabled, assertRecipientAllowed } from './sending-policy.js';
import { assertPublicUnsubscribeUrl, resolvePublicAppUrl } from '../app-url.js';

export async function sendTestEmail({ repo, campaign, payload, requestId, sender, now = new Date() }) {
  assertOutboundSendingEnabled();
  assertRecipientAllowed(payload?.to);
  if (payload?.unsubscribeUrl) {
    assertPublicUnsubscribeUrl(payload.unsubscribeUrl);
  } else {
    resolvePublicAppUrl();
  }
  return withWorkerLock(repo, async () => {
    const inbox = (await repo.getAll('inboxes')).find((row) => row.id === payload.inbox.id);
    if (!inbox || inbox.status !== 'active' || !inboxHasCapacity(inbox, campaign, now)) throw new Error('Test-send inbox is inactive or has reached its sending limit');
    const suppressed = await repo.getAll('suppression_list');
    if (suppressed.some((row) => String(row.email).toLowerCase() === payload.to.toLowerCase())) throw new Error('Test recipient is suppressed');
    const unresolved = (await listDeliveries(repo)).some((row) => row.inbox_id === inbox.id && ['claimed','accepted','uncertain'].includes(row.state));
    if (unresolved) throw new Error('Reconcile unresolved inbox deliveries before sending a test');
    const { record, created } = await beginDelivery(repo, `test:${campaign.id}:${requestId}`, { kind: 'test', inbox_id: inbox.id, senderEmail: inbox.email });
    if (!created) throw new Error('This test request already exists; do not resend it');
    const result = await sendWithRetry({ ...payload, inbox, messageId: record.messageId }, { ...(sender ? { sender } : {}), maxRetries: 0 });
    if (!result.ok) {
      await transitionDelivery(repo, record, result.uncertain ? 'uncertain' : 'definitively_failed', { reason: result.error, retryable: false });
      if (result.uncertain) await repo.upsertRows('inboxes', [{ ...inbox, status: 'paused', pause_reason: 'Uncertain test delivery requires reconciliation' }]);
      throw new Error(result.uncertain ? 'Test delivery uncertain; reconcile before another attempt' : result.error);
    }
    await transitionDelivery(repo, record, 'accepted', { snapshot: { log: {
      id: record.id, campaign_id: campaign.id, inbox_id: inbox.id, event_type: 'test_sent',
      message_id: result.messageId || record.messageId, thread_id: result.threadId || '', created_at: now.toISOString(),
    }, inbox: {} } });
    await commitAcceptedDelivery(repo, record, now);
    return result;
  });
}
