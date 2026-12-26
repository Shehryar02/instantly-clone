/**
 * Generates an RFC 4122 v4 UUID safely in HTTPS, localhost, plain HTTP browsers, and Node.
 */
export function generateUuid() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    if (typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    if (typeof globalThis.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
      return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
    }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Formats test-send API error payloads into clear user-facing messages and indicates
 * whether the client should mint a fresh request_id on the next attempt.
 *
 * Keeps the same request_id on uncertain/network/5xx errors so retrying the same
 * attempt is protected by backend delivery_journals idempotency.
 */
export function classifyTestSendFailure(status, data, fallback = 'Could not send test email.') {
  const errObj = data?.error && typeof data.error === 'object' ? data.error : null;
  const rawMessage = String(errObj?.message || (typeof data?.error === 'string' ? data.error : '') || fallback);
  const lower = rawMessage.toLowerCase();

  if (errObj?.code === 'INVALID_PUBLIC_APP_URL' || lower.includes('next_public_app_url')) {
    return {
      message: rawMessage,
      shouldResetRequestId: true,
    };
  }
  if (lower.includes('outbound sending is disabled') || errObj?.code === 'SENDING_DISABLED') {
    return {
      message: 'Outbound sending is disabled (safe mode). Enable OUTBOUND_SENDING_ENABLED=true on the server to send test emails.',
      shouldResetRequestId: true,
    };
  }
  if (lower.includes('send_allowlist') || errObj?.code === 'RECIPIENT_NOT_ALLOWED') {
    return {
      message: 'This recipient is not allowed by SEND_ALLOWLIST. Add the address to SEND_ALLOWLIST or use an allowed test address.',
      shouldResetRequestId: true,
    };
  }
  if (lower.includes('sending limit') || lower.includes('inactive')) {
    return {
      message: 'The selected mailbox is paused or has reached its daily/hourly sending cap.',
      shouldResetRequestId: true,
    };
  }
  if (lower.includes('suppressed')) {
    return {
      message: 'This recipient is on the suppression list and cannot receive test emails.',
      shouldResetRequestId: true,
    };
  }
  if (lower.includes('missing required template variables')) {
    const missing = Array.isArray(errObj?.fields) ? errObj.fields.join(', ') : '';
    return {
      message: missing
        ? `Missing required template variables: ${missing}. Add fallback values or pick a sample lead with those fields.`
        : 'Missing required template variables in subject or body.',
      shouldResetRequestId: true,
    };
  }
  if (errObj?.code === 'validation' || status === 422) {
    const fieldDetails = Array.isArray(errObj?.fields)
      ? errObj.fields
          .map((f) => (typeof f === 'string' ? f : f?.path ? `${f.path}: ${f.message}` : f?.message))
          .filter(Boolean)
          .join('; ')
      : '';
    return {
      message: fieldDetails ? `Invalid test send input (${fieldDetails}).` : rawMessage,
      shouldResetRequestId: true,
    };
  }
  if (lower.includes('already exists') || lower.includes('do not resend')) {
    return {
      message: 'This test email attempt was already recorded. Change the recipient or step to send a new test.',
      shouldResetRequestId: false,
    };
  }
  if (lower.includes('uncertain') || status >= 500 || status === 0) {
    return {
      message: rawMessage,
      shouldResetRequestId: false,
    };
  }
  return {
    message: rawMessage,
    shouldResetRequestId: status >= 400 && status < 500,
  };
}
