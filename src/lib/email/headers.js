import { assertPublicUnsubscribeUrl } from '../app-url.js';

const RFC_MESSAGE_ID_RE = /^<[^<>\s\r\n@]+@[^<>\s\r\n@]+>$/;
const PRINTABLE_ASCII_RE = /^[\x20-\x7E]*$/;

export function isValidRfcMessageId(value) {
  return RFC_MESSAGE_ID_RE.test(String(value || '').trim());
}

/**
 * Normalizes a Message-ID or thread identifier for case-insensitive matching.
 * Valid RFC Message-IDs are lowercased with `<...>` brackets intact; bare `a@b`
 * tokens are wrapped in `<...>`; opaque provider thread IDs are lowercased as-is.
 */
export function normalizeMessageId(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (RFC_MESSAGE_ID_RE.test(trimmed)) return trimmed.toLowerCase();
  if (!trimmed.startsWith('<') && !trimmed.endsWith('>') && /^[^<>\s\r\n@]+@[^<>\s\r\n@]+$/.test(trimmed)) {
    return `<${trimmed.toLowerCase()}>`;
  }
  return trimmed.toLowerCase();
}

/**
 * Builds an ordered, deduplicated list of valid RFC 5322 `<local@domain>` Message-IDs
 * suitable for `References:` headers. Never includes opaque provider thread IDs
 * (such as Gmail hex thread IDs).
 */
export function buildCleanReferences(existingRefs = [], inReplyTo = '') {
  const flat = [];
  const pushItems = (source) => {
    if (!source) return;
    if (Array.isArray(source)) {
      for (const item of source) pushItems(item);
      return;
    }
    for (const token of String(source).split(/\s+/)) {
      const cleaned = token.trim();
      if (cleaned) flat.push(cleaned);
    }
  };

  pushItems(existingRefs);
  pushItems(inReplyTo);

  const seen = new Set();
  const result = [];
  for (const candidate of flat) {
    if (!isValidRfcMessageId(candidate)) continue;
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(candidate);
  }
  return result;
}

/**
 * Encodes a header value using RFC 2047 UTF-8 Base64 encoded-words when it
 * contains non-ASCII characters, keeping each encoded-word <= 75 characters.
 */
export function encodeMimeHeaderWord(value) {
  const str = String(value || '');
  if (!str || PRINTABLE_ASCII_RE.test(str)) return str;

  const words = [];
  let chunk = '';
  let chunkBytes = 0;

  for (const ch of str) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    // 45 UTF-8 bytes base64-encodes to 60 chars; plus 12 chars wrapper = 72 <= 75.
    if (chunkBytes + chBytes > 45 && chunk) {
      words.push(`=?UTF-8?B?${Buffer.from(chunk, 'utf8').toString('base64')}?=`);
      chunk = '';
      chunkBytes = 0;
    }
    chunk += ch;
    chunkBytes += chBytes;
  }
  if (chunk) {
    words.push(`=?UTF-8?B?${Buffer.from(chunk, 'utf8').toString('base64')}?=`);
  }
  return words.join('\r\n ');
}

/**
 * Base64-encodes UTF-8 body content and wraps at 76 characters per CRLF line
 * (RFC 2045 / RFC 5322 <= 998-character line length guarantee).
 */
export function wrapBase64(text) {
  const b64 = Buffer.from(String(text || ''), 'utf8').toString('base64');
  if (!b64) return '';
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

/**
 * Converts HTML-only email bodies to readable plain text for reply/bounce classification.
 */
export function stripHtmlToText(html) {
  const raw = String(html || '');
  if (!raw) return '';
  return raw
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function validateMailHeaders(payload) {
  const values = [payload.to, payload.subject, payload.inbox?.email, payload.inbox?.display_name,
    payload.messageId, payload.inReplyTo, payload.threadId, payload.unsubscribeUrl,
    ...(Array.isArray(payload.references) ? payload.references : [payload.references])];
  if (values.some((value) => /[\r\n\0]/.test(String(value || '')))) {
    const error = new Error('Mail header contains forbidden control characters');
    error.definitivelyRejected = true;
    throw error;
  }
  assertPublicUnsubscribeUrl(payload.unsubscribeUrl);
}
