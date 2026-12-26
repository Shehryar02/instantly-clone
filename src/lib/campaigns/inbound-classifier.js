/**
 * Shared inbound email classifier (human reply, OOO auto-reply, hard bounce,
 * soft bounce, policy/spam rejection, unsubscribe) used by both the reply/bounce
 * worker and the scheduler's pre-send follow-up guard.
 *
 * IMPORTANT: Never import any mail/SMTP/IMAP/Gmail transport here.
 */

const BOUNCE_SENDERS = ['mailer-daemon', 'postmaster', 'mail-daemon', 'bounce'];
const OOO_PHRASES = [
  'out of office',
  'automatic reply',
  'auto-reply',
  'autoreply',
  'away from my desk',
  'on vacation',
  'on annual leave',
  'currently away',
  'limited access to email',
  'will return on',
  'returning on',
];
const UNSUB_PHRASES = [
  'unsubscribe',
  'remove me',
  'take me off',
  'opt out',
  'stop emailing',
  'stop sending',
];
const NEGATIVE_PHRASES = [
  'not interested',
  'no thanks',
  'do not contact',
  "don't contact",
  'leave me alone',
  'spam',
];

const POLICY_REJECTION_PATTERNS = [
  /\b5\.7\.\d{1,3}\b/i,
  /\b5\.5\.\d{1,3}\b/i,
  /\b5\.6\.\d{1,3}\b/i,
  /\b5\.3\.\d{1,3}\b/i,
  /\b554\b/i,
  /\b535\b/i,
  /\b530\b/i,
  /\bspam\b/i,
  /\bpolicy\b/i,
  /\bblocked\b/i,
  /\bblacklist(?:ed)?\b/i,
  /\bblocklist(?:ed)?\b/i,
  /\bspamhaus\b/i,
  /\bbarracuda\b/i,
  /\breputation\b/i,
  /\bdmarc\b/i,
  /\bdkim\b/i,
  /\bspf\b/i,
  /\brelay\s+(?:access\s+)?denied\b/i,
  /\baccess\s+denied\b/i,
  /\bauthentication\s+required\b/i,
  /\bunauthenticated\b/i,
  /\bsending\s+limit\b/i,
  /\brate\s+limit\b/i,
  /\bmessage\s+(?:size|too\s+large|rejected)\b/i,
  /\bcontent\s+rejected\b/i,
  /\bunsolicited\b/i,
  /\bclient\s+host\s+rejected\b/i,
  /\bsender\s+address\s+rejected\b/i,
];

const SOFT_BOUNCE_PATTERNS = [
  /\b4\.\d{1,3}\.\d{1,3}\b/,
  /\b5\.2\.2\b/,
  /\b5\.2\.3\b/,
  /\b4[25]\d\b/,
  /mailbox\s+full/i,
  /over\s+quota/i,
  /quota\s+exceeded/i,
  /insufficient\s+(?:system\s+)?storage/i,
  /temporarily\s+unavailable/i,
  /try\s+again\s+later/i,
  /greylist/i,
  /resources\s+temporarily/i,
  /delivery\s+(?:temporarily\s+)?delayed/i,
];

const HARD_NONEXISTENT_RECIPIENT_PATTERNS = [
  /\b5\.1\.1\b/,
  /\b5\.1\.10\b/,
  /\b5\.1\.2\b/,
  /\b5\.1\.3\b/,
  /\b5\.1\.6\b/,
  /user\s+unknown/i,
  /unknown\s+user/i,
  /no\s+such\s+user/i,
  /does\s+not\s+exist/i,
  /doesn['’]?t\s+exist/i,
  /address\s+not\s+found/i,
  /user\s+not\s+found/i,
  /recipient\s+not\s+found/i,
  /mailbox\s+not\s+found/i,
  /mailbox\s+does\s+not\s+exist/i,
  /no\s+mailbox\s+here/i,
  /invalid\s+recipient/i,
  /unrouteable\s+address/i,
  /account\s+has\s+been\s+disabled/i,
  /recipient\s+address\s+rejected:\s*user\s+unknown/i,
];

/**
 * Classifies a synchronous SMTP/provider send rejection error.
 * STRICT RULE (ENG-10): Returns `isRecipientNonExistent: true` ONLY when the
 * error unambiguously proves the recipient address/domain does not exist.
 * Policy, spam, auth, quota, sender, and ambiguous errors return `false`.
 */
export function classifySmtpSendRejection(err) {
  if (!err) return { isRecipientNonExistent: false, category: 'unknown' };
  const code = String(err.code || '').toUpperCase();
  if (
    err.isAuthError ||
    ['EAUTH', 'RECIPIENT_NOT_ALLOWED', 'SENDING_DISABLED', 'INVALID_PUBLIC_APP_URL'].includes(code)
  ) {
    return { isRecipientNonExistent: false, category: 'policy_or_auth' };
  }

  const responseCode = Number(err.responseCode || err.response?.status || err.status || 0);
  const text = `${err.response || ''} ${err.message || ''}`.trim();

  // Only permanent 5xx responses (or explicit 550/551/553 in message) can prove non-existence
  const is5xx = (responseCode >= 500 && responseCode < 600) || /\b55[013]\b/.test(text);
  if (!is5xx) {
    return { isRecipientNonExistent: false, category: 'non_5xx' };
  }

  // Soft/quota/size errors are never non-existent recipients
  if (SOFT_BOUNCE_PATTERNS.some((re) => re.test(text))) {
    return { isRecipientNonExistent: false, category: 'quota_or_soft' };
  }

  // Policy, spam, DMARC/SPF/DKIM, relay, auth, sender rejections must NEVER suppress a lead
  if (POLICY_REJECTION_PATTERNS.some((re) => re.test(text))) {
    return { isRecipientNonExistent: false, category: 'policy_or_spam' };
  }

  // Positive proof that the recipient mailbox/domain does not exist
  if (HARD_NONEXISTENT_RECIPIENT_PATTERNS.some((re) => re.test(text))) {
    return { isRecipientNonExistent: true, category: 'recipient_not_found' };
  }

  // When unsure (e.g. bare "550 Rejected" or "550 Delivery failed"), never suppress
  return { isRecipientNonExistent: false, category: 'unknown_permanent' };
}

export function extractReplyText(value) {
  const lines = String(value || '').split(/\r?\n/);
  const reply = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(On .+wrote:|[-_]{2,}\s*(Original Message|Forwarded message)|_{5,}|From:\s|>)/i.test(line)) break;
    if (/^\s*(---|--\s*)$/.test(line)) break;
    if (/^\s*unsubscribe\s*:\s*https?:\/\//i.test(line)) break;
    reply.push(line);
  }
  return reply.join('\n').trim();
}

function isSystemBounceEmail(email, inboxEmail = '') {
  const lower = String(email || '').trim().toLowerCase();
  if (!lower || !lower.includes('@')) return true;
  if (inboxEmail && lower === String(inboxEmail).trim().toLowerCase()) return true;
  return BOUNCE_SENDERS.some((s) => lower.includes(s));
}

function extractBouncedEmail({ failedRecipients, dsnText, rawText, inboxEmail = '' }) {
  for (const part of String(failedRecipients || '').split(/[,\s;]+/)) {
    const cleaned = part.replace(/^<|>$/g, '').trim().toLowerCase();
    if (cleaned && !isSystemBounceEmail(cleaned, inboxEmail)) return cleaned;
  }

  const combined = `${dsnText || ''}\n${rawText || ''}`;
  const explicitPatterns = [
    /final-recipient:\s*(?:rfc822;)?\s*<?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>?/gi,
    /original-recipient:\s*(?:rfc822;)?\s*<?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>?/gi,
    /x-failed-recipients:\s*<?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>?/gi,
    /(?:message\s+to|deliver(?:y|ed)?\s+to|address\s+not\s+found[\s\S]{0,40}?to|recipient(?:\s+address)?|account)\s+<?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>?/gi,
    /<([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>/gi,
    /\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/gi,
  ];

  for (const re of explicitPatterns) {
    for (const match of combined.matchAll(re)) {
      const candidate = String(match[1] || '').trim().toLowerCase();
      if (candidate && !isSystemBounceEmail(candidate, inboxEmail)) {
        return candidate;
      }
    }
  }
  return '';
}

export function classifyIncomingMessage(msg, { inboxEmail = '' } = {}) {
  const from = String(msg?.fromEmail || '').toLowerCase();
  const subject = String(msg?.subject || '').toLowerCase();
  const dsnText = String(msg?.dsnText || '');
  const rawBody = String(msg?.text || '');
  const combinedRaw = dsnText ? `${rawBody}\n${dsnText}` : rawBody;
  const rawLower = combinedRaw.toLowerCase();
  const text = extractReplyText(rawBody).toLowerCase();
  const headers = msg?.headers || {};
  const autoSubmitted = String(headers['auto-submitted'] || '').toLowerCase();
  const contentType = String(headers['content-type'] || '').toLowerCase();
  const failedRecipients = String(headers['x-failed-recipients'] || '').toLowerCase();

  // 1. Bounce / DSN detection
  const isBounceSender = BOUNCE_SENDERS.some((s) => from.includes(s));
  const isBounceContent =
    Boolean(dsnText) ||
    contentType.includes('delivery-status') ||
    contentType.includes('report-type=delivery-status') ||
    failedRecipients !== '' ||
    subject.includes('delivery status notification') ||
    subject.includes('undeliverable') ||
    subject.includes('mail delivery failed') ||
    subject.includes('returned mail') ||
    rawLower.includes('550 5.1.1') ||
    rawLower.includes('address not found') ||
    rawLower.includes('user unknown') ||
    rawLower.includes('recipient address rejected');

  if (isBounceSender || isBounceContent) {
    const bouncedEmail = extractBouncedEmail({
      failedRecipients,
      dsnText,
      rawText: rawBody,
      inboxEmail,
    });

    const signalText = `${subject}\n${combinedRaw}`;
    const hasSoft = SOFT_BOUNCE_PATTERNS.some((re) => re.test(signalText));
    const hasPolicy = POLICY_REJECTION_PATTERNS.some((re) => re.test(signalText));
    const hasHardNonExistent = HARD_NONEXISTENT_RECIPIENT_PATTERNS.some((re) => re.test(signalText));

    let bounceClass;
    if (hasSoft && !hasHardNonExistent) {
      bounceClass = 'soft';
    } else if (hasPolicy && !hasHardNonExistent) {
      // Policy, spam, DMARC/SPF/DKIM, or sender blocks must NEVER suppress the lead
      bounceClass = 'policy';
    } else if (hasHardNonExistent) {
      bounceClass = 'hard';
    } else if (/\b5\.\d{1,3}\.\d{1,3}\b/.test(signalText) || /\b55[013]\b/.test(signalText)) {
      // Unclear 5xx bounce without explicit non-existent proof -> treat as policy/unclear (do not suppress blindly)
      bounceClass = 'policy';
    } else {
      bounceClass = 'soft';
    }

    return { kind: 'bounce', bouncedEmail, bounceClass };
  }

  // 2. Out-of-Office detection
  const hasAutoHeader =
    (autoSubmitted && autoSubmitted !== 'no') ||
    Boolean(headers['x-auto-response-suppress']) ||
    subject.startsWith('automatic reply:') ||
    subject.startsWith('out of office');

  if (hasAutoHeader || OOO_PHRASES.some((p) => subject.includes(p) || text.includes(p))) {
    return { kind: 'ooo' };
  }

  // 3. Unsubscribe request
  if (UNSUB_PHRASES.some((p) => subject.includes(p) || text.includes(p))) {
    return { kind: 'unsubscribe' };
  }

  // 4. Negative or positive/neutral human reply
  const isNegative = NEGATIVE_PHRASES.some((p) => text.includes(p));
  return { kind: 'reply', isNegative };
}
