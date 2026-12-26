import { assertLiveProviderAllowed } from '../runtime-safety.js';
import { assertOutboundSendingEnabled, assertRecipientAllowed } from '../campaigns/sending-policy.js';
import {
  buildCleanReferences,
  encodeMimeHeaderWord,
  isValidRfcMessageId,
  normalizeMessageId,
  stripHtmlToText,
  validateMailHeaders,
  wrapBase64,
} from './headers.js';
import fs from 'node:fs';
import path from 'node:path';
import { google } from 'googleapis';
import crypto from 'node:crypto';

function loadOAuthFromFile() {
  const filePath = process.env.GOOGLE_OAUTH_CLIENT_SECRET_FILE;
  if (!filePath) return {};
  try {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(/* turbopackIgnore: true */ process.cwd(), filePath);
    const parsed = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ resolved, 'utf8'));
    return parsed.web || parsed.installed || parsed || {};
  } catch {
    return {};
  }
}

function createGmailClient(inbox) {
  assertLiveProviderAllowed();
  const creds = inbox.credentials_json || {};
  const fileCreds = loadOAuthFromFile();
  const clientId =
    creds.client_id || process.env.GOOGLE_OAUTH_CLIENT_ID || fileCreds.client_id;
  const clientSecret =
    creds.client_secret || process.env.GOOGLE_OAUTH_CLIENT_SECRET || fileCreds.client_secret;
  const refreshToken = creds.refresh_token;

  if (!clientId || !clientSecret || !refreshToken) {
    const err = new Error(`Gmail OAuth credentials incomplete for inbox ${inbox.email}`);
    err.isAuthError = true;
    throw err;
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret);
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  return google.gmail({ version: 'v1', auth: oauth2Client, retry: false });
}

function encodeBase64Url(str) {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(data) {
  if (!data) return '';
  const padded = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function collectGmailParts(payload, acc) {
  if (!payload) return;
  const mimeType = String(payload.mimeType || '').toLowerCase();
  const data = payload.body?.data ? decodeBase64Url(payload.body.data) : '';

  if (data) {
    if (mimeType === 'text/plain') {
      acc.plain.push(data);
    } else if (mimeType === 'text/html') {
      acc.html.push(data);
    } else if (mimeType === 'message/delivery-status') {
      acc.dsn.push(data);
    } else if (mimeType === 'message/rfc822' || mimeType === 'text/rfc822-headers') {
      acc.rfc822.push(data);
    } else if (!mimeType.startsWith('multipart/')) {
      acc.other.push(data);
    }
  }

  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      collectGmailParts(part, acc);
    }
  }
}

function extractMessageIdsFromRawHeaders(rawHeadersText) {
  const ids = [];
  for (const match of String(rawHeadersText || '').matchAll(/^message-id:\s*(<[^<>\s\r\n@]+@[^<>\s\r\n@]+>)/gim)) {
    if (match[1]) ids.push(match[1].trim());
  }
  return ids;
}

export function normalizeGmailMessage(fullData) {
  const hdrs = {};
  for (const h of fullData?.payload?.headers || []) {
    if (h.name) hdrs[h.name.toLowerCase()] = h.value || '';
  }

  const fromHeader = hdrs['from'] || '';
  const emailMatch = fromHeader.match(/<([^>]+)>/);
  const fromEmail = (emailMatch ? emailMatch[1] : fromHeader).trim().toLowerCase();

  const acc = { plain: [], html: [], dsn: [], rfc822: [], other: [] };
  collectGmailParts(fullData?.payload, acc);

  const plainBody = acc.plain.join('\n').trim();
  const htmlBody = acc.html.length > 0 ? stripHtmlToText(acc.html.join('\n')) : '';
  const dsnText = acc.dsn.join('\n').trim();
  const rfc822Text = acc.rfc822.join('\n').trim();
  const fallbackBody = acc.other.join('\n').trim();

  const primaryText = plainBody || htmlBody || fallbackBody || fullData?.snippet || '';
  const fullText = [primaryText, dsnText].filter(Boolean).join('\n\n').trim();

  const headerRefs = (hdrs['references'] || '').split(/\s+/).filter(Boolean);
  const embeddedIds = extractMessageIdsFromRawHeaders(rfc822Text);
  const references = Array.from(new Set([...headerRefs, ...embeddedIds]));

  return {
    uid: fullData?.id || '',
    threadId: fullData?.threadId || '',
    fromEmail,
    subject: hdrs['subject'] || '',
    text: fullText,
    dsnText,
    messageId: hdrs['message-id'] || '',
    inReplyTo: hdrs['in-reply-to'] || '',
    references,
    headers: hdrs,
    receivedAt: fullData?.internalDate
      ? new Date(Number(fullData.internalDate)).toISOString()
      : new Date().toISOString(),
  };
}

/**
 * Builds an RFC 5322 / RFC 2047 / RFC 2045 compliant raw MIME message for Gmail API.
 * - UTF-8 encodes non-ASCII display names and Subject headers (RFC 2047)
 * - Includes Date header (RFC 5322)
 * - Emits only valid `<local@domain>` Message-IDs in In-Reply-To and References
 * - Base64-wraps text/plain and text/html bodies at 76 chars/line (never exceeds 998-char limit)
 */
export function buildGmailRawMime({
  inbox,
  to,
  subject,
  text,
  html,
  inReplyTo,
  references,
  unsubscribeUrl,
  messageId,
  date = new Date(),
}) {
  const boundary = `boundary_${crypto.randomBytes(8).toString('hex')}`;
  const encodedDisplayName = inbox?.display_name ? encodeMimeHeaderWord(inbox.display_name) : '';
  const fromHeader = encodedDisplayName ? `${encodedDisplayName} <${inbox.email}>` : inbox.email;

  const cleanInReplyTo = isValidRfcMessageId(inReplyTo) ? String(inReplyTo).trim() : '';
  const refsList = buildCleanReferences(references, cleanInReplyTo);

  const headerLines = [
    `From: ${fromHeader}`,
    `To: ${to}`,
    `Date: ${date.toUTCString()}`,
    `Subject: ${encodeMimeHeaderWord(subject)}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
  ];

  if (cleanInReplyTo) headerLines.push(`In-Reply-To: ${cleanInReplyTo}`);
  if (refsList.length > 0) headerLines.push(`References: ${refsList.join(' ')}`);
  if (unsubscribeUrl) {
    headerLines.push(`List-Unsubscribe: <${unsubscribeUrl}>`);
    headerLines.push('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
  }

  headerLines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);

  return [
    ...headerLines,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(text),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(html),
    '',
    `--${boundary}--`,
  ].join('\r\n');
}

export async function sendViaGmail({
  inbox,
  to,
  subject,
  text,
  html,
  inReplyTo,
  references,
  threadId,
  unsubscribeUrl,
  messageId: suppliedMessageId,
  gmailClient,
}) {
  validateMailHeaders({ inbox, to, subject, inReplyTo, references, threadId, unsubscribeUrl, messageId: suppliedMessageId });
  assertOutboundSendingEnabled();
  assertRecipientAllowed(to);
  const gmail = gmailClient || createGmailClient(inbox);
  const domain = String(inbox.email || 'gmail.com').split('@')[1] || 'gmail.com';
  const generatedMessageId = suppliedMessageId || `<${Date.now()}.${crypto.randomBytes(8).toString('hex')}@${domain}>`;

  const mime = buildGmailRawMime({
    inbox,
    to,
    subject,
    text,
    html,
    inReplyTo,
    references,
    unsubscribeUrl,
    messageId: generatedMessageId,
  });

  const requestBody = { raw: encodeBase64Url(mime) };
  if (threadId && !threadId.startsWith('<')) {
    requestBody.threadId = threadId;
  }

  const res = await gmail.users.messages.send({
    userId: 'me',
    requestBody,
  }, { retry: false }).catch((err) => {
    err.attemptedMessageId = generatedMessageId;
    throw err;
  });

  return {
    messageId: generatedMessageId,
    threadId: res.data.threadId || threadId || generatedMessageId,
  };
}

export async function pollViaGmail({ inbox, sinceDate, gmailClient }) {
  const gmail = gmailClient || createGmailClient(inbox);
  const epochSec = sinceDate
    ? Math.floor(new Date(sinceDate).getTime() / 1000)
    : Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);

  // 15-minute overlap window protects against Gmail indexing lag / clock skew;
  // reply-worker deduplicates seen message IDs safely.
  const overlapEpochSec = Math.max(0, epochSec - 900);

  const items = [];
  let pageToken;
  do {
    const page = await gmail.users.messages.list({ userId: 'me', q: `after:${overlapEpochSec}`, maxResults: 100, pageToken });
    items.push(...(page.data.messages || []));
    pageToken = page.data.nextPageToken;
  } while (pageToken);

  const messages = [];
  const inboxEmailLower = String(inbox.email || '').trim().toLowerCase();

  for (const item of items) {
    const full = await gmail.users.messages.get({
      userId: 'me',
      id: item.id,
      format: 'full',
    });

    const normalized = normalizeGmailMessage(full.data);
    if (normalized.fromEmail === inboxEmailLower) continue;
    messages.push(normalized);
  }

  return messages;
}

/**
 * Checks whether a Gmail thread has received any inbound message (reply, OOO,
 * bounce, or unsubscribe) using Gmail's native `threads.get` API and supported
 * `rfc822msgid:` lookup (same `gmail.readonly` / `mail.google.com` scope).
 */
export async function findGmailThreadReply({ inbox, messageId, messageIds = [], threadId = '', gmailClient }) {
  const candidateIds = buildCleanReferences([...(Array.isArray(messageIds) ? messageIds : []), messageId]);
  const hasGmailThreadId = Boolean(threadId && !String(threadId).startsWith('<'));
  if (!hasGmailThreadId && candidateIds.length === 0) return null;

  const creds = inbox.credentials_json || {};
  if (!gmailClient && !creds.refresh_token) return null;
  const gmail = gmailClient || createGmailClient(inbox);

  let resolvedThreadId = hasGmailThreadId ? String(threadId).trim() : '';

  // If we don't yet have a Gmail opaque threadId, resolve it via officially supported `rfc822msgid:`
  if (!resolvedThreadId) {
    for (const rfcId of candidateIds) {
      const quoted = `"${rfcId.replace(/"/g, '')}"`;
      const list = await gmail.users.messages.list({
        userId: 'me',
        q: `rfc822msgid:${quoted}`,
        maxResults: 1,
      });
      const foundThreadId = list.data?.messages?.[0]?.threadId;
      if (foundThreadId) {
        resolvedThreadId = foundThreadId;
        break;
      }
    }
  }

  if (!resolvedThreadId) return null;

  const thread = await gmail.users.threads.get({
    userId: 'me',
    id: resolvedThreadId,
    format: 'full',
  });

  const sentIdsSet = new Set(candidateIds.map(normalizeMessageId));
  const inboxEmailLower = String(inbox.email || '').trim().toLowerCase();
  const threadMessages = Array.isArray(thread.data?.messages) ? thread.data.messages : [];

  // Return the most recent inbound message not sent by our own inbox
  let latestInbound = null;
  for (const rawMsg of threadMessages) {
    const normalized = normalizeGmailMessage(rawMsg);
    if (normalized.fromEmail === inboxEmailLower) continue;
    if (normalized.messageId && sentIdsSet.has(normalizeMessageId(normalized.messageId))) continue;
    if (!latestInbound || String(normalized.receivedAt) >= String(latestInbound.receivedAt)) {
      latestInbound = normalized;
    }
  }

  return latestInbound;
}

export async function testGmailConnection(inbox) {
  assertLiveProviderAllowed();
  const gmail = createGmailClient(inbox);
  const res = await gmail.users.getProfile({ userId: 'me' });
  return {
    ok: true,
    provider: 'gmail_oauth',
    emailAddress: res.data?.emailAddress || inbox?.email || '',
    details: 'Gmail OAuth verified',
  };
}

export async function findGmailSentMessage({ inbox, messageId, gmailClient }) {
  if (!messageId) return null;
  const creds = inbox.credentials_json || {};
  if (!gmailClient && !creds.refresh_token) return null;
  const gmail = gmailClient || createGmailClient(inbox);
  const quoted = `"${String(messageId).replace(/"/g, '')}"`;
  const list = await gmail.users.messages.list({
    userId: 'me',
    q: `in:sent rfc822msgid:${quoted}`,
    maxResults: 1,
  });
  if (!list.data.messages?.length) return null;
  return { messageId, threadId: list.data.messages[0].threadId || messageId };
}
