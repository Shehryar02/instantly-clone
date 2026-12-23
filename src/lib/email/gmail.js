import { assertLiveProviderAllowed } from '../runtime-safety.js';
import { assertOutboundSendingEnabled, assertRecipientAllowed } from '../campaigns/sending-policy.js';
import { validateMailHeaders } from './headers.js';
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

function extractBodyText(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const text = extractBodyText(part);
      if (text) return text;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  return '';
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
}) {
  validateMailHeaders({ inbox, to, subject, inReplyTo, references, threadId, unsubscribeUrl, messageId: suppliedMessageId });
  assertOutboundSendingEnabled();
  assertRecipientAllowed(to);
  const gmail = createGmailClient(inbox);
  const domain = String(inbox.email || 'gmail.com').split('@')[1] || 'gmail.com';
  const generatedMessageId = suppliedMessageId || `<${Date.now()}.${crypto.randomBytes(8).toString('hex')}@${domain}>`;
  const boundary = `boundary_${crypto.randomBytes(8).toString('hex')}`;

  const fromHeader = inbox.display_name ? `=?UTF-8?B?${Buffer.from(inbox.display_name).toString('base64')}?= <${inbox.email}>` : inbox.email;
  const refsList = Array.isArray(references)
    ? references
    : String(references || '').split(/\s+/).filter(Boolean);
  if (inReplyTo && !refsList.includes(inReplyTo)) refsList.push(inReplyTo);

  const headerLines = [
    `From: ${fromHeader}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Message-ID: ${generatedMessageId}`,
    'MIME-Version: 1.0',
  ];

  if (inReplyTo) headerLines.push(`In-Reply-To: ${inReplyTo}`);
  if (refsList.length > 0) headerLines.push(`References: ${refsList.join(' ')}`);
  if (unsubscribeUrl) {
    headerLines.push(`List-Unsubscribe: <${unsubscribeUrl}>`);
    headerLines.push('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
  }

  headerLines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);

  const mime = [
    ...headerLines,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html,
    '',
    `--${boundary}--`,
  ].join('\r\n');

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

  const finalMessageId = generatedMessageId;

  return {
    messageId: finalMessageId,
    threadId: res.data.threadId || threadId || finalMessageId,
  };
}

export async function pollViaGmail({ inbox, sinceDate, gmailClient }) {
  const gmail = gmailClient || createGmailClient(inbox);
  const epochSec = sinceDate
    ? Math.floor(new Date(sinceDate).getTime() / 1000)
    : Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);

  const items = [];
  let pageToken;
  do {
    const page = await gmail.users.messages.list({ userId: 'me', q: `after:${epochSec - 60}`, maxResults: 100, pageToken });
    items.push(...(page.data.messages || []));
    pageToken = page.data.nextPageToken;
  } while (pageToken);
  const messages = [];

  for (const item of items) {
    const full = await gmail.users.messages.get({
      userId: 'me',
      id: item.id,
      format: 'full',
    });

    const hdrs = {};
    for (const h of full.data.payload?.headers || []) {
      if (h.name) hdrs[h.name.toLowerCase()] = h.value || '';
    }

    const fromHeader = hdrs['from'] || '';
    const emailMatch = fromHeader.match(/<([^>]+)>/);
    const fromEmail = (emailMatch ? emailMatch[1] : fromHeader).trim().toLowerCase();
    if (fromEmail === inbox.email.toLowerCase()) continue;

    const refs = (hdrs['references'] || '').split(/\s+/).filter(Boolean);
    messages.push({
      uid: full.data.id,
      threadId: full.data.threadId || '',
      fromEmail,
      subject: hdrs['subject'] || '',
      text: extractBodyText(full.data.payload) || full.data.snippet || '',
      messageId: hdrs['message-id'] || '',
      inReplyTo: hdrs['in-reply-to'] || '',
      references: refs,
      headers: hdrs,
      receivedAt: full.data.internalDate
        ? new Date(Number(full.data.internalDate)).toISOString()
        : new Date().toISOString(),
    });
  }

  return messages;
}

export async function findGmailThreadReply({ inbox, messageId, gmailClient }) {
  if (!messageId) return null;
  const creds = inbox.credentials_json || {};
  if (!gmailClient && !creds.refresh_token) return null;
  const gmail = gmailClient || createGmailClient(inbox);
  const quoted = `"${String(messageId).replace(/"/g, '')}"`;
  const list = await gmail.users.messages.list({
    userId: 'me',
    q: `in:inbox (inreplyto:${quoted} OR references:${quoted})`,
    maxResults: 1,
  });
  if (!list.data.messages?.length) return null;
  return { messageId: list.data.messages[0].id };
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
