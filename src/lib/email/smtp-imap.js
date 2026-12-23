import { assertLiveProviderAllowed } from '../runtime-safety.js';
import { assertOutboundSendingEnabled, assertRecipientAllowed } from '../campaigns/sending-policy.js';
import { validateMailHeaders } from './headers.js';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import crypto from 'node:crypto';

function generateMessageId(fromEmail) {
  const domain = String(fromEmail || 'localhost').split('@')[1] || 'localhost';
  const unique = `${Date.now()}.${crypto.randomBytes(8).toString('hex')}`;
  return `<${unique}@${domain}>`;
}

function buildReferencesHeader(existingRefs = [], inReplyTo = '') {
  const list = Array.isArray(existingRefs)
    ? existingRefs
    : String(existingRefs || '')
        .split(/\s+/)
        .filter(Boolean);
  if (inReplyTo && !list.includes(inReplyTo)) {
    list.push(inReplyTo);
  }
  return list.join(' ');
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

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  const messageId = suppliedMessageId || generateMessageId(inbox.email);
  const headers = {};
  if (inReplyTo) headers['In-Reply-To'] = inReplyTo;
  const refsHeader = buildReferencesHeader(references, inReplyTo);
  if (refsHeader) headers['References'] = refsHeader;
  if (unsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }

  const fromHeader = { name: inbox.display_name || "", address: inbox.email };

  const info = await transporter.sendMail({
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
  const client = new ImapFlow({
    host,
    port,
    secure,
    auth: { user, pass },
    logger: false,
  });

  const messages = [];
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const searchSince = sinceDate ? new Date(sinceDate) : new Date(Date.now() - 24 * 60 * 60 * 1000);
      const uids = await client.search({ since: searchSince }, { uid: true });
      const recentUids = uids; // Fetch all matches; advancing the checkpoint must not discard a backlog.

      if (recentUids.length === 0) return messages;
      for await (const msg of client.fetch(recentUids, { source: true, uid: true }, { uid: true })) {
        if (!msg.source) continue;
        const parsed = await simpleParser(msg.source);
        const fromAddress = parsed.from?.value?.[0]?.address?.toLowerCase() || '';
        if (fromAddress === inbox.email.toLowerCase()) continue;

        const headersMap = {};
        if (parsed.headers) {
          for (const [k, v] of parsed.headers) {
            headersMap[String(k).toLowerCase()] = typeof v === 'string' ? v : JSON.stringify(v);
          }
        }

        const refsRaw = parsed.references;
        const references = Array.isArray(refsRaw)
          ? refsRaw
          : typeof refsRaw === 'string'
            ? refsRaw.split(/\s+/).filter(Boolean)
            : [];

        messages.push({
          uid: String(msg.uid),
          fromEmail: fromAddress,
          subject: parsed.subject || '',
          text: parsed.text || '',
          messageId: parsed.messageId || '',
          inReplyTo: parsed.inReplyTo || '',
          references,
          headers: headersMap,
          receivedAt: (parsed.date || new Date()).toISOString(),
        });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }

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
  const client = new ImapFlow({ host, port, secure, auth: { user, pass }, logger: false });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function findImapThreadReply({ inbox, messageId }) {
  if (!messageId) return null;
  return withImap(inbox, async (client) => {
    const lock = await client.getMailboxLock('INBOX');
    try {
      let uids = await client.search({ header: ['In-Reply-To', messageId] }, { uid: true });
      if (!uids?.length) uids = await client.search({ header: ['References', messageId] }, { uid: true });
      if (!uids?.length) return null;
      return { messageId };
    } finally {
      lock.release();
    }
  });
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

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: { user: smtpUser, pass: smtpPass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 15000,
  });
  await transporter.verify();

  const imapHost = creds.imap_host || creds.imapHost;
  const imapPort = Number(creds.imap_port || creds.imapPort || 993);
  const imapSecure = creds.imap_secure !== undefined ? Boolean(creds.imap_secure) : imapPort === 993;
  const imapUser = creds.imap_user || creds.imapUser || inbox?.email;
  const imapPass = creds.imap_pass || creds.imapPass || smtpPass;

  if (!imapHost || !imapUser || !imapPass) {
    throw new Error(`IMAP credentials incomplete for ${inbox?.email || 'inbox'}`);
  }

  const client = new ImapFlow({
    host: imapHost,
    port: imapPort,
    secure: imapSecure,
    auth: { user: imapUser, pass: imapPass },
    logger: false,
  });
  await client.connect();
  await client.logout().catch(() => {});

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
