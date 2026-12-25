import { assertPublicUnsubscribeUrl } from '../app-url.js';

export function validateMailHeaders(payload) {
  const values = [payload.to, payload.subject, payload.inbox?.email, payload.inbox?.display_name,
    payload.messageId, payload.inReplyTo, payload.threadId, payload.unsubscribeUrl,
    ...(Array.isArray(payload.references) ? payload.references : [payload.references])];
  if (values.some((value) => /[\r\n\0]/.test(String(value || '')))) {
    const error = new Error('Mail header contains forbidden control characters');
    error.definitivelyRejected = true;
    throw error;
  }
  if (payload.unsubscribeUrl) {
    assertPublicUnsubscribeUrl(payload.unsubscribeUrl);
  }
}
