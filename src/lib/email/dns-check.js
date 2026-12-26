import dns from 'node:dns/promises';
import { sanitizeMessageIdDomain } from '../campaigns/delivery-state.js';

const DEFAULT_DNS_TIMEOUT_MS = 2500;
const VALID_SELECTOR = /^[a-z0-9](?:[a-z0-9._-]{0,61}[a-z0-9])?$/i;

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error('DNS lookup timed out');
        err.code = 'DNS_TIMEOUT';
        reject(err);
      }, timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

function flattenTxtRecords(records) {
  if (!Array.isArray(records)) return [];
  return records
    .map((entry) => (Array.isArray(entry) ? entry.join('') : String(entry || '')).trim())
    .filter(Boolean);
}

/**
 * Advisory, read-only DNS deliverability check for a sender domain (MX, SPF, DMARC, optional DKIM selector).
 * IMPORTANT: Never called during outbound sending and never blocks or slows sending.
 */
export async function checkDomainDeliverability(
  emailOrDomain,
  { resolver = dns, timeoutMs = DEFAULT_DNS_TIMEOUT_MS, dkimSelector = '' } = {}
) {
  const domain = sanitizeMessageIdDomain(emailOrDomain);
  if (!domain) {
    return {
      domain: '',
      checked: false,
      timedOut: false,
      status: 'unknown',
      mx: { status: 'unknown', records: [] },
      spf: { status: 'unknown', record: '' },
      dmarc: { status: 'unknown', policy: '', record: '' },
      dkim: { status: 'unchecked', selector: '', record: '' },
      warnings: ['Sender domain could not be parsed for DNS deliverability checks.'],
      summary: 'DNS check skipped (invalid domain).',
    };
  }

  let timedOut = false;
  const safeLookup = async (fn) => {
    try {
      return { ok: true, value: await withTimeout(Promise.resolve().then(fn), timeoutMs) };
    } catch (err) {
      if (err?.code === 'DNS_TIMEOUT') timedOut = true;
      return { ok: false, code: err?.code || 'DNS_ERROR', error: err };
    }
  };

  const cleanSelector = String(dkimSelector || '').trim();
  const validSelector = cleanSelector && VALID_SELECTOR.test(cleanSelector) ? cleanSelector : '';

  const [mxRes, txtRes, dmarcRes, dkimRes] = await Promise.all([
    safeLookup(() => resolver.resolveMx(domain)),
    safeLookup(() => resolver.resolveTxt(domain)),
    safeLookup(() => resolver.resolveTxt(`_dmarc.${domain}`)),
    validSelector
      ? safeLookup(() => resolver.resolveTxt(`${validSelector}._domainkey.${domain}`))
      : Promise.resolve(null),
  ]);

  const warnings = [];

  // 1. MX
  const mxRecords = mxRes.ok && Array.isArray(mxRes.value) ? mxRes.value : [];
  let mx;
  if (!mxRes.ok && mxRes.code === 'DNS_TIMEOUT') {
    mx = { status: 'unknown', records: [] };
  } else if (mxRecords.length > 0) {
    mx = {
      status: 'ok',
      records: mxRecords
        .slice()
        .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0))
        .map((r) => r.exchange)
        .filter(Boolean)
        .slice(0, 5),
    };
  } else {
    mx = { status: 'missing', records: [] };
    warnings.push(
      `No MX record found for ${domain}. Receiving servers may reject mail or fail to deliver replies/bounces. Add your mail provider's MX records in DNS.`
    );
  }

  // 2. SPF
  const rootTxts = txtRes.ok ? flattenTxtRecords(txtRes.value) : [];
  const spfRecords = rootTxts.filter((txt) => /^v=spf1(?:\s|$)/i.test(txt));
  let spf;
  if (!txtRes.ok && txtRes.code === 'DNS_TIMEOUT') {
    spf = { status: 'unknown', record: '' };
  } else if (spfRecords.length === 0) {
    spf = { status: 'missing', record: '' };
    warnings.push(
      `No SPF record found for ${domain}. Add a TXT record at @ (for example: v=spf1 include:_spf.google.com ~all) so inbox providers authorize your sender.`
    );
  } else if (spfRecords.length > 1) {
    spf = { status: 'invalid', record: spfRecords.join(' | ') };
    warnings.push(
      `Multiple SPF records (${spfRecords.length}) found for ${domain}. RFC 7208 treats duplicate v=spf1 records as a permanent error (PermError). Merge them into a single TXT record.`
    );
  } else {
    const rec = spfRecords[0];
    if (/\+all(?:\s|$)/i.test(rec)) {
      spf = { status: 'warning', record: rec };
      warnings.push(
        `SPF record for ${domain} ends with "+all", which allows any server to spoof your domain. Change it to "~all" or "-all".`
      );
    } else {
      spf = { status: 'ok', record: rec };
    }
  }

  // 3. DMARC
  const dmarcTxts = dmarcRes.ok ? flattenTxtRecords(dmarcRes.value) : [];
  const dmarcRecords = dmarcTxts.filter((txt) => /^v=DMARC1\b/i.test(txt));
  let dmarc;
  if (!dmarcRes.ok && dmarcRes.code === 'DNS_TIMEOUT') {
    dmarc = { status: 'unknown', policy: '', record: '' };
  } else if (dmarcRecords.length === 0) {
    dmarc = { status: 'missing', policy: '', record: '' };
    warnings.push(
      `No DMARC record found at _dmarc.${domain}. Gmail and Yahoo require DMARC for bulk senders. Add a TXT record at _dmarc.${domain} (e.g. v=DMARC1; p=none; rua=mailto:dmarc@${domain}).`
    );
  } else if (dmarcRecords.length > 1) {
    dmarc = { status: 'invalid', policy: '', record: dmarcRecords.join(' | ') };
    warnings.push(
      `Multiple DMARC records (${dmarcRecords.length}) found at _dmarc.${domain}. Keep only one v=DMARC1 TXT record.`
    );
  } else {
    const rec = dmarcRecords[0];
    const policyMatch = rec.match(/\bp\s*=\s*(none|quarantine|reject)\b/i);
    const policy = policyMatch ? policyMatch[1].toLowerCase() : '';
    dmarc = { status: 'ok', policy, record: rec };
  }

  // 4. Optional DKIM (only checked when selector is provided)
  let dkim = {
    status: 'unchecked',
    selector: validSelector,
    record: '',
    note: 'Verify DKIM signing is enabled in your email provider (selector depends on your provider).',
  };
  if (validSelector && dkimRes) {
    const dkimTxts = dkimRes.ok ? flattenTxtRecords(dkimRes.value) : [];
    const dkimRec = dkimTxts.find((txt) => /v=DKIM1|p=[A-Za-z0-9+/=]{16,}/i.test(txt));
    if (!dkimRes.ok && dkimRes.code === 'DNS_TIMEOUT') {
      dkim = { status: 'unknown', selector: validSelector, record: '' };
    } else if (dkimRec) {
      dkim = { status: 'ok', selector: validSelector, record: dkimRec.slice(0, 120) };
    } else {
      dkim = { status: 'missing', selector: validSelector, record: '' };
      warnings.push(
        `No DKIM public key found at ${validSelector}._domainkey.${domain}. Confirm your DKIM selector and publish the TXT/CNAME record from your email provider.`
      );
    }
  }

  if (timedOut) {
    warnings.push(
      `DNS lookup for ${domain} timed out after ${Math.round(timeoutMs / 1000)}s. Sending is not blocked, but verify SPF, DKIM, and DMARC in your DNS provider.`
    );
  }

  const status = warnings.length > 0 ? 'warning' : timedOut ? 'unknown' : 'ok';
  const summary =
    status === 'ok'
      ? `DNS looks healthy for ${domain} (MX, SPF, and DMARC found).`
      : `${warnings.length} deliverability warning${warnings.length === 1 ? '' : 's'} for ${domain} (advisory only — does not block sending).`;

  return {
    domain,
    checked: true,
    timedOut,
    status,
    mx,
    spf,
    dmarc,
    dkim,
    warnings,
    summary,
  };
}
