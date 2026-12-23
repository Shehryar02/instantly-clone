export function outboundSendingEnabled() {
  const raw = process.env.OUTBOUND_SENDING_ENABLED;
  if (raw == null || String(raw).trim() === '') return process.env.NODE_ENV !== 'production';
  return ['1', 'true', 'yes'].includes(String(raw).trim().toLowerCase());
}

export function assertOutboundSendingEnabled() {
  if (outboundSendingEnabled()) return;
  const error = new Error('Outbound sending is disabled. Set OUTBOUND_SENDING_ENABLED=true only after deployment validation.');
  error.code = 'SENDING_DISABLED';
  throw error;
}

export function parseSendAllowlist() {
  const raw = String(process.env.SEND_ALLOWLIST || '').trim();
  if (!raw) return null;
  const items = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return items.length > 0 ? new Set(items) : null;
}

function normalizeRecipientEmail(to) {
  const str = String(to || '').trim();
  const match = str.match(/<([^>]+)>/);
  return (match ? match[1] : str).trim().toLowerCase();
}

export function assertRecipientAllowed(to) {
  const allowlist = parseSendAllowlist();
  if (!allowlist) return;
  const email = normalizeRecipientEmail(to);
  if (!email || !allowlist.has(email)) {
    const error = new Error(`Recipient ${email || '(empty)'} is blocked by SEND_ALLOWLIST`);
    error.code = 'RECIPIENT_NOT_ALLOWED';
    error.definitivelyRejected = true;
    throw error;
  }
}
