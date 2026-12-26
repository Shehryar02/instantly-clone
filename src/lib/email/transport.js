import { assertOutboundSendingEnabled, assertRecipientAllowed } from '../campaigns/sending-policy.js';
import { classifySmtpSendRejection } from '../campaigns/inbound-classifier.js';
import { sendViaSmtp, pollViaImap, findImapThreadReply, findImapSentMessage, testSmtpImapConnection } from './smtp-imap.js';
import { sendViaGmail, pollViaGmail, findGmailThreadReply, findGmailSentMessage, testGmailConnection } from './gmail.js';

export function isRateLimitOrQuotaError(err) {
  if (!err) return false;
  const responseCode = Number(err.responseCode || err.response?.status || err.status || err.code || 0);
  if (responseCode === 429) return true;
  if (responseCode !== 403) return false;

  const nestedErrors = [
    ...(Array.isArray(err.errors) ? err.errors : []),
    ...(Array.isArray(err.response?.data?.error?.errors) ? err.response.data.error.errors : []),
  ];
  const reasons = nestedErrors.map((item) => String(item?.reason || '').toLowerCase());
  if (
    reasons.some((r) =>
      ['ratelimitexceeded', 'userratelimitexceeded', 'quotaexceeded', 'dailylimitexceeded', 'backenderror'].includes(r)
    )
  ) {
    return true;
  }

  const msg = String(err.message || err.response?.data?.error?.message || '').toLowerCase();
  return (
    msg.includes('ratelimitexceeded') ||
    msg.includes('userratelimitexceeded') ||
    msg.includes('quotaexceeded') ||
    msg.includes('dailylimitexceeded') ||
    msg.includes('rate limit') ||
    msg.includes('quota exceeded') ||
    msg.includes('too many requests') ||
    msg.includes('user-rate limit')
  );
}

export function isAuthError(err) {
  if (!err) return false;
  if (err.isAuthError) return true;
  if (isRateLimitOrQuotaError(err)) return false;
  const code = String(err.code || '').toUpperCase();
  const responseCode = Number(err.responseCode || err.response?.status || err.status || err.code || 0);
  const msg = String(err.message || '').toLowerCase();

  if (code === 'EAUTH' || responseCode === 535 || responseCode === 401 || responseCode === 403) {
    return true;
  }
  return (
    msg.includes('invalid credentials') ||
    msg.includes('authentication failed') ||
    msg.includes('username and password not accepted') ||
    msg.includes('invalid_grant') ||
    msg.includes('unauthorized')
  );
}

export function isTransientError(err) {
  if (isRateLimitOrQuotaError(err)) return true;
  if (isAuthError(err)) return false;
  const smtp = Number(err?.responseCode || 0);
  if (smtp) return smtp >= 400 && smtp < 500;
  const status = Number(err?.response?.status || err?.status || err?.code || 0);
  return status === 429 || ['ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(String(err?.code || '').toUpperCase()) || (err?.definitivelyRejected && err?.retryable);
}

export async function dispatchSend(payload) {
  assertOutboundSendingEnabled();
  assertRecipientAllowed(payload?.to);
  const provider = payload.inbox?.provider || 'smtp_imap';
  if (provider === 'gmail_oauth') {
    return sendViaGmail(payload);
  }
  return sendViaSmtp(payload);
}

export async function pollInboxMessages({ inbox, sinceDate }) {
  const provider = inbox?.provider || 'smtp_imap';
  if (provider === 'gmail_oauth') {
    return pollViaGmail({ inbox, sinceDate });
  }
  return pollViaImap({ inbox, sinceDate });
}

export async function findThreadReply(payload) {
  const provider = payload.inbox?.provider || 'smtp_imap';
  if (provider === 'gmail_oauth') return findGmailThreadReply(payload);
  return findImapThreadReply(payload);
}

export async function findSentMessage(payload) {
  const provider = payload.inbox?.provider || 'smtp_imap';
  if (provider === 'gmail_oauth') return findGmailSentMessage(payload);
  return findImapSentMessage(payload);
}

export async function testInboxConnection(inbox) {
  const provider = inbox?.provider || 'smtp_imap';
  if (provider === 'gmail_oauth') return testGmailConnection(inbox);
  return testSmtpImapConnection(inbox);
}

export function isUncertainError(err) {
  const code = String(err?.code || '').toUpperCase();
  if (isAuthError(err)) return false;
  const smtp = Number(err?.responseCode || 0);
  const status = Number(err?.response?.status || err?.status || err?.code || 0);
  // Only explicit protocol rejection or failure before connecting proves non-acceptance.
  if (err?.definitivelyRejected || ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)) return false;
  if (['ETIMEDOUT', 'ECONNRESET', 'ESOCKET'].includes(code)) return true;
  if ((smtp >= 400 && smtp < 600) || [400,401,403,404,413,422,429].includes(status)) return false;
  return true;
}

export async function sendWithRetry(
  payload,
  {
    sender = dispatchSend,
    maxRetries = 2,
    baseDelayMs = 500,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    sentLookup = findSentMessage,
  } = {}
) {
  assertOutboundSendingEnabled();
  let attempt = 0;
  let lastError = null;


  while (attempt <= maxRetries) {
    try {
      assertRecipientAllowed(payload?.to);
      const result = await sender(payload);
      return { ok: true, ...result, attempts: attempt + 1 };
    } catch (err) {
      lastError = err;
      if (isUncertainError(err)) {
        const messageId = payload.messageId || err.attemptedMessageId;
        if (sentLookup && messageId) {
          const found = await sentLookup({ ...payload, messageId }).catch(() => null);
          if (found?.messageId) {
            return {
              ok: true,
              messageId: found.messageId,
              threadId: found.threadId || payload.threadId || found.messageId,
              attempts: attempt + 1,
              reconciled: true,
            };
          }
        }
        break;
      }
      if (isAuthError(err) || !isTransientError(err) || attempt === maxRetries) break;
      await sleep(baseDelayMs * Math.pow(2, attempt));
      attempt += 1;
    }
  }

  const rawError = lastError instanceof Error ? lastError.message : String(lastError || 'Send failed');
  const friendlyError = rawError.toLowerCase().includes('invalid_grant')
    ? 'Gmail OAuth error (invalid_grant): the refresh_token is expired, revoked, or does not match your OAuth Client ID/Secret. Re-generate the refresh token or connect via SMTP + IMAP using a Gmail App Password.'
    : rawError;
  const uncertain = isUncertainError(lastError);
  const auth = isAuthError(lastError);
  const transient = uncertain || isTransientError(lastError);
  const rejection = !uncertain && !auth && !transient
    ? classifySmtpSendRejection(lastError)
    : { isRecipientNonExistent: false, category: '' };

  return {
    ok: false,
    code: lastError?.code || '',
    error: friendlyError,
    isAuth: auth,
    isTransient: transient,
    uncertain,
    isRecipientBounce: rejection.isRecipientNonExistent,
    rejectionCategory: rejection.category,
    attempts: attempt + 1,
  };
}
