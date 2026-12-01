import { sendViaSmtp, pollViaImap, findImapThreadReply, findImapSentMessage } from './smtp-imap.js';
import { sendViaGmail, pollViaGmail, findGmailThreadReply, findGmailSentMessage } from './gmail.js';

export function isAuthError(err) {
  if (!err) return false;
  if (err.isAuthError) return true;
  const code = String(err.code || '').toUpperCase();
  const responseCode = Number(err.responseCode || err.status || 0);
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
  if (isAuthError(err)) return false;
  const code = String(err?.code || '').toUpperCase();
  const responseCode = Number(err?.responseCode || err?.status || 0);
  if (
    ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ESOCKET'].includes(code) ||
    (responseCode >= 400 && responseCode < 500 && responseCode !== 401 && responseCode !== 403) ||
    responseCode === 429 ||
    responseCode >= 500
  ) {
    return true;
  }
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('timeout') || msg.includes('rate limit') || msg.includes('try again');
}

export async function dispatchSend(payload) {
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

function isUncertainError(err) {
  const code = String(err?.code || '').toUpperCase();
  return ['ETIMEDOUT', 'ECONNRESET', 'ESOCKET'].includes(code);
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
  let attempt = 0;
  let lastError = null;
  let uncertainRetried = false;

  while (attempt <= maxRetries) {
    try {
      const result = await sender(payload);
      return { ok: true, ...result, attempts: attempt + 1 };
    } catch (err) {
      lastError = err;
      if (isUncertainError(err)) {
        const messageId = err.attemptedMessageId;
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
        if (!uncertainRetried) {
          uncertainRetried = true;
          attempt += 1;
          continue;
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

  return {
    ok: false,
    error: friendlyError,
    isAuth: isAuthError(lastError),
    isTransient: uncertain || isTransientError(lastError),
    uncertain,
    attempts: attempt + 1,
  };
}
