import { assertLiveProviderAllowed } from '../runtime-safety.js';
import { assertOutboundSendingEnabled, assertRecipientAllowed } from '../campaigns/sending-policy.js';
import {
  buildCleanReferences,
  isValidRfcMessageId,
  normalizeMessageId,
  stripHtmlToText,
  validateMailHeaders,
} from './headers.js';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import crypto from 'node:crypto';

export const IMAP_TIMEOUTS = {
  connectionTimeout: 15_000,
  greetingTimeout: 15_000,
  socketTimeout: 30_000,
  pollOperationTimeoutMs: 60_000,
  lookupOperationTimeoutMs: 25_000,
  testOperationTimeoutMs: 25_000,
};

export function buildImapClientOptions({ host, port, secure, user, pass, timeouts = IMAP_TIMEOUTS }) {
  return {
    host,
    port,
    secure,
    auth: { user, pass },
    logger: false,
    connectionTimeout: timeouts.connectionTimeout,
    greetingTimeout: timeouts.greetingTimeout,
    socketTimeout: timeouts.socketTimeout,
  };
}

export async function withImapTimeout(operation, timeoutMs, onTimeout) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          try {
            onTimeout?.();
          } catch {
            // ignore close error on timeout
          }
          const err = new Error(
            `IMAP connection timed out after ${Math.round(timeoutMs / 1000)}s because the mail server did not respond in time. Verify your IMAP host, port, and firewall rules in Inboxes and run Test connection.`
          );
          err.code = 'IMAP_TIMEOUT';
          reject(err);
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function generateMessageId(fromEmail) {
  const domain = String(fromEmail || 'localhost').split('@')[1] || 'localhost';
  const unique = `${Date.now()}.${crypto.randomBytes(8).toString('hex')}`;
  return `<${unique}@${domain}>`;
}

function buildReferencesHeader(existingRefs = [], inReplyTo = '') {
  return buildCleanReferences(existingRefs, inReplyTo).join(' ');
}

function extractEmbeddedMessageIds(text) {
  const ids = [];
  for (const match of String(text || '').matchAll(/^message-id:\s*(<[^<>\s\r\n@]+@[^<>\s\r\n@]+>)/gim)) {
    if (match[1]) ids.push(match[1].trim());
  }
  return ids;
}

/**
 * Normalizes a `mailparser` result into the reply/bounce worker's message format,
 * including HTML-only body fallback and RFC 3464 DSN / RFC 822 attachment extraction.
 */
export function normalizeParsedImapMessage(parsed, uid = '') {
  const fromAddress = parsed?.from?.value?.[0]?.address?.toLowerCase() || '';

  const headersMap = {};
  if (parsed?.headers) {
    for (const [k, v] of parsed.headers) {
      headersMap[String(k).toLowerCase()] = typeof v === 'string' ? v : JSON.stringify(v);
    }
  }

  const dsnChunks = [];
  const embeddedIds = [];
  if (Array.isArray(parsed?.attachments)) {
    for (const att of parsed.attachments) {
      const ct = String(att?.contentType || '').toLowerCase();
      if (!att?.content) continue;
      if (ct.includes('delivery-status')) {
        dsnChunks.push(Buffer.isBuffer(att.content) ? att.content.toString('utf8') : String(att.content));
      } else if (ct.includes('message/rfc822') || ct.includes('rfc822-headers')) {
        const raw = Buffer.isBuffer(att.content) ? att.content.toString('utf8') : String(att.content);
        embeddedIds.push(...extractEmbeddedMessageIds(raw));
      }
    }
  }

  const plainBody = String(parsed?.text || '').trim();
  const htmlFallback = !plainBody && parsed?.html ? stripHtmlToText(parsed.html) : '';
  const dsnText = dsnChunks.join('\n').trim();
  const fullText = [plainBody || htmlFallback, dsnText].filter(Boolean).join('\n\n').trim();

  const refsRaw = parsed?.references;
  const headerRefs = Array.isArray(refsRaw)
    ? refsRaw
    : typeof refsRaw === 'string'
      ? refsRaw.split(/\s+/).filter(Boolean)
      : [];
  const references = Array.from(new Set([...headerRefs, ...embeddedIds]));

  return {
    uid: String(uid || ''),
    fromEmail: fromAddress,
    subject: parsed?.subject || '',
    text: fullText,
    dsnText,
    messageId: parsed?.messageId || '',
    inReplyTo: parsed?.inReplyTo || '',
    references,
    headers: headersMap,
    receivedAt: (parsed?.date || new Date()).toISOString(),
  };
}

export function buildSmtpTransportOptions({ host, port, secure, user, pass, socketTimeout = 20_000 }) {
  const useImplicitTls = Boolean(secure);
  return {
    host,
    port,
    secure: useImplicitTls,
    ...(useImplicitTls ? {} : { requireTLS: true }),
    auth: { user, pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout,
  };
}

export async function sendViaSmtp({ inbox, to, subject, text, html, inReplyTo, references, unsubscribeUrl, messageId: suppliedMessageId }) {
  validateMailHeaders({ inbox, to, subject, inReplyTo, references, unsubscribeUrl, messageId: suppliedMessageId });
  assertOutboundSendingEnabled();
  assertRecipientAllowed(to);
  assertLiveProviderAllowed();
  const creds = inbox.credentials_json || {};
  const host = creds.smtp_host || creds.smtpHost;
  const port = Number(creds.smtp_port || creds.smtpPort || 587);
  const secure = creds.smtp_secure !== undefined ? Boolean(creds.smtp_secure) : port === 465;
  const user = creds.smtp_user || creds.smtpUser || inbox.email;
  const pass = creds.smtp_pass || creds.smtpPass;

  if (!host || !user || !pass) {
    const err = new Error(`SMTP credentials incomplete for inbox ${inbox.email}`);
    err.isAuthError = true;
    throw err;
  }

  const transporter = nodemailer.createTransport(
    buildSmtpTransportOptions({ host, port, secure, user, pass, socketTimeout: 20_000 })
  );

  const messageId = suppliedMessageId || generateMessageId(inbox.email);
  const headers = {};
  const cleanInReplyTo = isValidRfcMessageId(inReplyTo) ? String(inReplyTo).trim() : '';
  if (cleanInReplyTo) headers['In-Reply-To'] = cleanInReplyTo;
  const refsHeader = buildReferencesHeader(references, cleanInReplyTo);
  if (refsHeader) headers['References'] = refsHeader;
  if (unsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }

  const fromHeader = { name: inbox.display_name || "", address: inbox.email };

  let info;
  try {
    info = await transporter.sendMail({
      from: fromHeader,
      to,
      subject,
      text,
      html,
      messageId,
      headers,
    }).catch((err) => {
      err.attemptedMessageId = messageId;
      throw err;
    });
  } finally {
    try {
      transporter.close?.();
    } catch {
      // ignore close errors
    }
  }

  const resolvedMessageId = info.messageId || messageId;
  return {
    messageId: resolvedMessageId,
    threadId: inReplyTo || resolvedMessageId,
  };
}

/**
 * Polls an IMAP inbox for messages received since `sinceDate`.
 * Returns normalized message summaries for the reply/bounce worker.
 */
export async function pollViaImap({ inbox, sinceDate }) {
  assertLiveProviderAllowed();
  const creds = inbox.credentials_json || {};
  const host = creds.imap_host || creds.imapHost;
  const port = Number(creds.imap_port || creds.imapPort || 993);
  const secure = creds.imap_secure !== undefined ? Boolean(creds.imap_secure) : port === 993;
  const user = creds.imap_user || creds.imapUser || inbox.email;
  const pass = creds.imap_pass || creds.imapPass;

  if (!host || !user || !pass) {
    const err = new Error(`IMAP credentials incomplete for inbox ${inbox.email}`);
    err.isAuthError = true;
    throw err;
  }

  assertLiveProviderAllowed();
  const client = new ImapFlow(buildImapClientOptions({ host, port, secure, user, pass }));

  const messages = [];
  await withImapTimeout(
    async () => {
      try {
        await client.connect();
        const lock = await client.getMailboxLock('INBOX');
        try {
          // Subtract 24h safety overlap for IMAP SINCE date-only / server-timezone differences;
          // reply-worker deduplicates already-seen message IDs safely.
          const baseSinceMs = sinceDate ? new Date(sinceDate).getTime() : Date.now() - 24 * 60 * 60 * 1000;
          const searchSince = new Date(Math.max(0, (Number.isFinite(baseSinceMs) ? baseSinceMs : Date.now()) - 24 * 60 * 60 * 1000));
          const uids = await client.search({ since: searchSince }, { uid: true });
          const recentUids = uids; // Fetch all matches; advancing the checkpoint must not discard a backlog.

          if (recentUids.length === 0) return;
          const inboxEmailLower = String(inbox.email || '').trim().toLowerCase();
          for await (const msg of client.fetch(recentUids, { source: true, uid: true }, { uid: true })) {
            if (!msg.source) continue;
            const parsed = await simpleParser(msg.source);
            const normalized = normalizeParsedImapMessage(parsed, msg.uid);
            if (normalized.fromEmail === inboxEmailLower) continue;
            messages.push(normalized);
          }
        } finally {
          lock.release();
        }
      } finally {
        await client.logout().catch(() => {
          try { client.close(); } catch { /* ignore */ }
        });
      }
    },
    IMAP_TIMEOUTS.pollOperationTimeoutMs,
    () => client.close()
  );

  return messages;
}

async function withImap(inbox, fn) {
  const creds = inbox.credentials_json || {};
  const host = creds.imap_host || creds.imapHost;
  const port = Number(creds.imap_port || creds.imapPort || 993);
  const secure = creds.imap_secure !== undefined ? Boolean(creds.imap_secure) : port === 993;
  const user = creds.imap_user || creds.imapUser || inbox.email;
  const pass = creds.imap_pass || creds.imapPass;
  if (!host || !user || !pass) return null;
  assertLiveProviderAllowed();
  const client = new ImapFlow(buildImapClientOptions({ host, port, secure, user, pass }));
  return withImapTimeout(
    async () => {
      await client.connect();
      try {
        return await fn(client);
      } finally {
        await client.logout().catch(() => {
          try { client.close(); } catch { /* ignore */ }
        });
      }
    },
    IMAP_TIMEOUTS.lookupOperationTimeoutMs,
    () => client.close()
  );
}

export async function findImapThreadReply({ inbox, messageId, messageIds = [], threadId = '', imapClient } = {}) {
  const candidateIds = buildCleanReferences([
    ...(Array.isArray(messageIds) ? messageIds : []),
    threadId,
    messageId,
  ]);
  if (candidateIds.length === 0) return null;

  const inspectClient = async (client) => {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const matchedUids = new Set();
      for (const id of candidateIds) {
        const byReplyTo = await client.search({ header: ['In-Reply-To', id] }, { uid: true });
        for (const uid of byReplyTo || []) matchedUids.add(uid);
        const byRefs = await client.search({ header: ['References', id] }, { uid: true });
        for (const uid of byRefs || []) matchedUids.add(uid);
      }
      if (matchedUids.size === 0) return null;

      const sentIdsSet = new Set(candidateIds.map(normalizeMessageId));
      const inboxEmailLower = String(inbox?.email || '').trim().toLowerCase();
      let latestInbound = null;

      for await (const msg of client.fetch(Array.from(matchedUids), { source: true, uid: true }, { uid: true })) {
        if (!msg.source) continue;
        const parsed = await simpleParser(msg.source);
        const normalized = normalizeParsedImapMessage(parsed, msg.uid);
        if (normalized.fromEmail === inboxEmailLower) continue;
        if (normalized.messageId && sentIdsSet.has(normalizeMessageId(normalized.messageId))) continue;
        if (!latestInbound || String(normalized.receivedAt) >= String(latestInbound.receivedAt)) {
          latestInbound = normalized;
        }
      }

      return latestInbound;
    } finally {
      lock.release();
    }
  };

  if (imapClient) return inspectClient(imapClient);
  return withImap(inbox, inspectClient);
}

export async function testSmtpImapConnection(inbox) {
  assertLiveProviderAllowed();
  const creds = inbox?.credentials_json || {};
  const smtpHost = creds.smtp_host || creds.smtpHost;
  const smtpPort = Number(creds.smtp_port || creds.smtpPort || 587);
  const smtpSecure = creds.smtp_secure !== undefined ? Boolean(creds.smtp_secure) : smtpPort === 465;
  const smtpUser = creds.smtp_user || creds.smtpUser || inbox?.email;
  const smtpPass = creds.smtp_pass || creds.smtpPass;

  if (!smtpHost || !smtpUser || !smtpPass) {
    throw new Error(`SMTP credentials incomplete for ${inbox?.email || 'inbox'}`);
  }

  const transporter = nodemailer.createTransport(
    buildSmtpTransportOptions({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      user: smtpUser,
      pass: smtpPass,
      socketTimeout: 15_000,
    })
  );
  try {
    await transporter.verify();
  } finally {
    try {
      transporter.close?.();
    } catch {
      // ignore close errors
    }
  }

  const imapHost = creds.imap_host || creds.imapHost;
  const imapPort = Number(creds.imap_port || creds.imapPort || 993);
  const imapSecure = creds.imap_secure !== undefined ? Boolean(creds.imap_secure) : imapPort === 993;
  const imapUser = creds.imap_user || creds.imapUser || inbox?.email;
  const imapPass = creds.imap_pass || creds.imapPass || smtpPass;

  if (!imapHost || !imapUser || !imapPass) {
    throw new Error(`IMAP credentials incomplete for ${inbox?.email || 'inbox'}`);
  }

  const client = new ImapFlow(
    buildImapClientOptions({
      host: imapHost,
      port: imapPort,
      secure: imapSecure,
      user: imapUser,
      pass: imapPass,
    })
  );
  await withImapTimeout(
    async () => {
      await client.connect();
      await client.logout().catch(() => {
        try { client.close(); } catch { /* ignore */ }
      });
    },
    IMAP_TIMEOUTS.testOperationTimeoutMs,
    () => client.close()
  );

  return { ok: true, provider: 'smtp_imap', details: 'SMTP and IMAP verified' };
}

export async function findImapSentMessage({ inbox, messageId }) {
  if (!messageId) return null;
  return withImap(inbox, async (client) => {
    const boxes = ['Sent', 'Sent Items', 'Sent Mail', '[Gmail]/Sent Mail'];
    for (const box of boxes) {
      let lock;
      try {
        lock = await client.getMailboxLock(box);
        const uids = await client.search({ header: ['Message-ID', messageId] }, { uid: true });
        if (uids?.length) return { messageId, threadId: messageId };
      } catch {
        // Mailbox name differs by provider.
      } finally {
        lock?.release();
      }
    }
    return null;
  });
}
