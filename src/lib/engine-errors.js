/**
 * Central sanitized 3-part error formatter for sending-engine and API surfaces.
 * Every user-facing error communicates:
 *   1. What happened
 *   2. Why it happened
 *   3. What to do now
 *
 * IMPORTANT: This module must NEVER import any mail, SMTP, IMAP, SMS, or push transport.
 */

const SECRET_ASSIGNMENT_RE =
  /(password|passwd|pass|smtp_pass|imap_pass|refresh_token|access_token|client_secret|token|secret|api_?key|authorization|credentials_encryption_key|cron_secret|session_secret|unsubscribe_secret)\s*[:=]\s*([^\s,;'"`]+)/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const AUTH_BASE64_RE = /\bAUTH\s+(?:PLAIN|LOGIN|XOAUTH2)\s+[A-Za-z0-9+/=]+/gi;
const DB_URL_CRED_RE = /(postgres(?:ql)?:\/\/[^:\s/]+:)([^@\s/]+)(@)/gi;
const LONG_HEX_SECRET_RE = /\b[0-9a-f]{64}\b/gi;

export function redactSecrets(input) {
  const raw = input instanceof Error ? input.message : String(input ?? '');
  if (!raw) return '';
  return raw
    .replace(DB_URL_CRED_RE, '$1[REDACTED]$3')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(AUTH_BASE64_RE, 'AUTH [REDACTED]')
    .replace(SECRET_ASSIGNMENT_RE, '$1=[REDACTED]')
    .replace(LONG_HEX_SECRET_RE, '[REDACTED_KEY]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function isWorkspaceBusyError(err) {
  if (!err) return false;
  if (err.code === 'WORKSPACE_BUSY' || err.code === 'conflict') return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('workspace mutation is busy') ||
    msg.includes('another operation is running') ||
    msg.includes('workspace is busy')
  );
}

const PRISMA_DB_CONN_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1003',
  'P1008',
  'P1011',
  'P1017',
]);

export function isDatabaseConnectivityError(err) {
  if (!err || isWorkspaceBusyError(err)) return false;
  const code = String(err.code || '').toUpperCase();
  const name = String(err.name || '');
  const msg = String(err.message || '').toLowerCase();

  if (PRISMA_DB_CONN_CODES.has(code)) return true;
  if (code.startsWith('08') || code.startsWith('57P')) return true;
  if (name === 'PrismaClientInitializationError' || name === 'PrismaClientRustPanicError') return true;
  if (
    ['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN'].includes(code) &&
    (msg.includes('postgres') || msg.includes('prisma') || msg.includes('5432') || msg.includes('database') || !msg)
  ) {
    return true;
  }
  return (
    msg.includes("can't reach database server") ||
    msg.includes('cannot reach postgresql') ||
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('the database system is starting up') ||
    msg.includes('the database system is shutting down') ||
    msg.includes('password authentication failed for user') ||
    msg.includes('database does not exist')
  );
}

function buildResult(code, title, what, why, action) {
  return {
    code,
    title,
    what,
    why,
    action,
    message: `${what} ${why} ${action}`,
  };
}

/**
 * Formats any engine error into a secret-free 3-part explanation (what happened, why, what to do now).
 */
export function formatEngineError(err, { section = '' } = {}) {
  const code = String(err?.code || '').trim();
  const safeRaw = redactSecrets(err);
  const lower = safeRaw.toLowerCase();

  if (code === 'INVALID_PUBLIC_APP_URL' || lower.includes('next_public_app_url')) {
    return buildResult(
      'INVALID_PUBLIC_APP_URL',
      'Public app URL is misconfigured',
      'Campaign launch or outbound sending was blocked.',
      safeRaw || 'NEXT_PUBLIC_APP_URL is missing, non-HTTPS, or points to localhost.',
      'Set NEXT_PUBLIC_APP_URL=https://your-domain.com in your server env file, rebuild with npm run build, and restart both web and worker.'
    );
  }

  if (code === 'SENDING_DISABLED' || lower.includes('outbound sending is disabled') || lower.includes('outbound_sending_enabled')) {
    return buildResult(
      'SENDING_DISABLED',
      'Outbound sending is disabled (safe mode)',
      'No outbound email was sent.',
      'Safe mode is enabled (OUTBOUND_SENDING_ENABLED=false).',
      'Set OUTBOUND_SENDING_ENABLED=true in your server env file and restart web and worker when you are ready to send live mail.'
    );
  }

  if (code === 'RECIPIENT_NOT_ALLOWED' || lower.includes('send_allowlist')) {
    return buildResult(
      'RECIPIENT_NOT_ALLOWED',
      'Recipient blocked by SEND_ALLOWLIST',
      'Email delivery to this address was blocked.',
      'SEND_ALLOWLIST is active and only permits explicitly listed test addresses.',
      'Add this address to SEND_ALLOWLIST or clear SEND_ALLOWLIST in your server env file and restart web and worker.'
    );
  }

  if (code === 'RECONCILIATION_BLOCKED' || lower.includes('reconciliation is blocked')) {
    return buildResult(
      'RECONCILIATION_BLOCKED',
      'Sending paused for delivery reconciliation',
      'Outbound sending was paused automatically.',
      'An already-accepted email could not finish recording to PostgreSQL, so sending stopped to prevent a duplicate email.',
      'Stop web and worker, run npm run worker:recover -- inspect, follow deploy/DEPLOYMENT.md to reconcile, then restart services.'
    );
  }

  if (isWorkspaceBusyError(err)) {
    return buildResult(
      'WORKSPACE_BUSY',
      'Workspace lock is busy',
      'This operation could not start right now.',
      'The background worker or another request is currently updating workspace data.',
      'Wait a few seconds and retry the action.'
    );
  }

  if (isDatabaseConnectivityError(err)) {
    return buildResult(
      'DB_UNAVAILABLE',
      'Database connection failed',
      'OutreachFlow could not connect to PostgreSQL.',
      'The PostgreSQL service may be stopped, restarting, or rejecting connections.',
      'Check systemctl status postgresql and DATABASE_URL, then refresh the dashboard once PostgreSQL is back online.'
    );
  }

  if (lower.includes('credentials_encryption_key') || lower.includes('could not be decrypted')) {
    return buildResult(
      'DECRYPT_FAILED',
      'Mailbox credentials could not be decrypted',
      'Stored mailbox credentials failed to decrypt.',
      'CREDENTIALS_ENCRYPTION_KEY does not match the key used when the mailboxes were saved.',
      'Restore the original CREDENTIALS_ENCRYPTION_KEY in your server env file and restart, or re-save each mailbox in Inboxes.'
    );
  }

  if (
    err?.isAuthError ||
    code === 'EAUTH' ||
    lower.includes('invalid_grant') ||
    lower.includes('authentication failed') ||
    lower.includes('invalid credentials') ||
    lower.includes('username and password not accepted') ||
    lower.includes('535 ')
  ) {
    return buildResult(
      'AUTH_FAILED',
      'Mailbox authentication failed',
      'The mail provider rejected the mailbox login or OAuth token.',
      lower.includes('invalid_grant')
        ? 'The Gmail OAuth refresh token is expired, revoked, or does not match the configured Google OAuth Client ID/Secret.'
        : 'The SMTP/IMAP username, password, app password, or OAuth credentials were rejected.',
      'Open Inboxes, update the mailbox credentials or refresh token, click Test connection, and reactivate the mailbox.'
    );
  }

  if (
    code === 'CONNECT_TIMEOUT' ||
    code === 'GREETING_TIMEOUT' ||
    code === 'UPGRADE_TIMEOUT' ||
    code === 'ETIMEOUT' ||
    code === 'IMAP_TIMEOUT' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    const label = section === 'inbox_poll' ? 'IMAP/Gmail reply polling' : 'Mail server communication';
    return buildResult(
      'MAIL_TIMEOUT',
      `${label} timed out`,
      `${label} failed before receiving a response.`,
      'The remote mail server was slow, unreachable, or dropped the connection before the timeout deadline.',
      'Verify the mailbox host, port, and server firewall rules in Inboxes, click Test connection, and check provider status.'
    );
  }

  if (lower.includes('already owns this database') || lower.includes('dedicated worker ownership')) {
    return buildResult(
      'WORKER_OWNERSHIP',
      'Worker ownership conflict',
      'Worker execution was rejected.',
      'Another standalone worker process already holds the database ownership lock, or standalone mode blocks HTTP worker triggers.',
      'Check systemctl status outreachflow-worker to confirm only one worker instance is running.'
    );
  }

  if (lower.includes('uncertain')) {
    return buildResult(
      'DELIVERY_UNCERTAIN',
      'Uncertain email delivery requires review',
      'An outbound send ended without confirmation from the mail server.',
      'The server may have accepted the message before the connection dropped, so automatic retry is disabled to prevent duplicate emails.',
      'Check the mailbox Sent folder, reconcile the journal using npm run worker:recover, then reactivate the mailbox.'
    );
  }

  const contextLabel =
    section === 'scheduler'
      ? 'The scheduler tick failed.'
      : section === 'inbox_poll'
        ? 'Reply and bounce polling failed.'
        : 'An engine operation failed.';
  const safeReason = safeRaw ? `Reason: ${safeRaw.slice(0, 220)}.` : 'An unexpected runtime error occurred.';
  return buildResult(
    code || 'ENGINE_ERROR',
    section === 'inbox_poll' ? 'Reply and bounce polling failed' : 'Engine operation failed',
    contextLabel,
    safeReason,
    'Check the service logs (journalctl -u outreachflow-worker -n 100) and verify database and mailbox health in the dashboard.'
  );
}
