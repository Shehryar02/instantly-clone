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
