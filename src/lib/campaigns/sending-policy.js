export function outboundSendingEnabled() {
  const raw = process.env.OUTBOUND_SENDING_ENABLED;
  if (raw == null || String(raw).trim() === '') return process.env.NODE_ENV !== 'production';
  return ['1', 'true', 'yes'].includes(String(raw).trim().toLowerCase());
}

export function assertOutboundSendingEnabled() {
  if (outboundSendingEnabled()) return;
  const error = new Error(
    'Outbound email was not sent because OUTBOUND_SENDING_ENABLED is disabled (safe mode). Set OUTBOUND_SENDING_ENABLED=true in your server env file and restart web and worker only after deployment checks pass.'
  );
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

export function isRecipientAllowed(to) {
  const allowlist = parseSendAllowlist();
  if (!allowlist) return true;
  const email = normalizeRecipientEmail(to);
  return Boolean(email && allowlist.has(email));
}

export function assertRecipientAllowed(to) {
  if (isRecipientAllowed(to)) return;
  const email = normalizeRecipientEmail(to);
  const error = new Error(
    `Recipient ${email || '(empty)'} is blocked by SEND_ALLOWLIST because only explicitly allowlisted addresses can receive mail right now. Add this address to SEND_ALLOWLIST or clear SEND_ALLOWLIST in your server env file and restart web and worker.`
  );
  error.code = 'RECIPIENT_NOT_ALLOWED';
  error.definitivelyRejected = true;
  throw error;
}
