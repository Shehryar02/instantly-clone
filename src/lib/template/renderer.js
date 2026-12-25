import { signUnsubscribeToken } from '../crypto/tokens.js';
import { resolvePreviewAppUrl, resolvePublicAppUrl } from '../app-url.js';

/**
 * Builds a case-insensitive variable map from a lead record and its custom columns.
 */
export function buildLeadVariables(lead = {}) {
  const vars = new Map();
  const setVar = (key, value) => {
    if (!key) return;
    const norm = String(key).trim().toLowerCase().replace(/\s+/g, '_');
    const strVal = value !== undefined && value !== null ? String(value).trim() : '';
    if (strVal !== '' || !vars.has(norm)) {
      vars.set(norm, strVal);
    }
  };

  // Custom sheet columns first
  if (lead.custom_fields_json && typeof lead.custom_fields_json === 'object') {
    for (const [k, v] of Object.entries(lead.custom_fields_json)) {
      setVar(k, v);
    }
  }

  const fullName = String(lead.name || '').trim();
  const nameParts = fullName ? fullName.split(/\s+/) : [];
  const firstName = String(lead.first_name || nameParts[0] || '').trim();
  const lastName = String(
    lead.last_name || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : '')
  ).trim();

  setVar('name', fullName);
  setVar('full_name', fullName);
  setVar('first_name', firstName);
  setVar('last_name', lastName);
  setVar('email', lead.email || '');
  setVar('business', lead.business || lead.company || '');
  setVar('company', lead.company || lead.business || '');
  setVar('list_name', lead.list_name || '');
  setVar('timezone', lead.timezone || '');

  return vars;
}

/**
 * Resolves single-brace spintax `{Hi|Hello|Hey}` (including nested groups)
 * without touching double-brace `{{variable}}` tags.
 */
export function resolveSpintax(template, rng = Math.random) {
  if (!template) return '';

  // Mask {{...}} tokens so nested braces inside variables are never treated as spintax
  const masks = [];
  let masked = String(template).replace(/\{\{[\s\S]*?\}\}/g, (match) => {
    const token = `\u0000VAR_${masks.length}\u0000`;
    masks.push(match);
    return token;
  });

  // Iteratively resolve innermost `{option1|option2}` groups
  const spintaxRegex = /\{([^{}]+?\|[^{}]*?)\}/g;
  let safety = 0;
  while (spintaxRegex.test(masked) && safety < 25) {
    safety += 1;
    masked = masked.replace(spintaxRegex, (_full, inner) => {
      const options = inner.split('|');
      const idx = Math.min(options.length - 1, Math.floor(rng() * options.length));
      return options[idx];
    });
  }

  return masked.replace(/\u0000VAR_(\d+)\u0000/g, (_m, idx) => masks[Number(idx)] ?? '');
}

/**
 * Substitutes `{{variable}}` and `{{variable|fallback}}` tags.
 * Returns `{ text, missingVariables }`.
 */
export function resolveVariables(template, leadVars) {
  if (!template) return { text: '', missingVariables: [] };

  const missing = new Set();
  const text = String(template).replace(/\{\{([^}]+)\}\}/g, (_match, expr) => {
    const pipeIdx = expr.indexOf('|');
    const hasFallback = pipeIdx !== -1;
    const rawKey = hasFallback ? expr.slice(0, pipeIdx) : expr;
    const fallback = hasFallback ? expr.slice(pipeIdx + 1).trim() : '';
    const normKey = rawKey.trim().toLowerCase().replace(/\s+/g, '_');

    const val = leadVars.get(normKey);
    if (val !== undefined && val !== '') {
      return val;
    }
    if (hasFallback) {
      return fallback;
    }
    missing.add(normKey);
    return '';
  });

  return { text, missingVariables: Array.from(missing) };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildUnsubscribeUrl({ campaignId, campaignLeadId, leadId, email, baseUrl }) {
  const origin = resolvePublicAppUrl({ baseUrl });
  const token = signUnsubscribeToken({
    cid: campaignId || '',
    clid: campaignLeadId || '',
    lid: leadId || '',
    email: String(email || '').trim().toLowerCase(),
  });
  return `${origin}/api/unsubscribe?token=${encodeURIComponent(token)}`;
}

/**
 * Renders subject + body for a lead and campaign step, enforcing:
 * - spintax + {{var|fallback}} resolution
 * - required-variable check (fails cleanly if any non-fallback variable is empty)
 * - automatic compliance footer (unsubscribe link + physical address)
 */
export function renderEmailTemplate({
  subjectTemplate = '',
  bodyTemplate = '',
  lead = {},
  campaign = {},
  campaignLeadId = '',
  isFollowUp = false,
  step1Subject = '',
  baseUrl,
  rng = Math.random,
  previewMode = false,
}) {
  const leadVars = buildLeadVariables(lead);

  // Follow-ups thread under step 1 using Re: <step1Subject>
  const effectiveSubjectTemplate = isFollowUp
    ? step1Subject
      ? step1Subject.toLowerCase().startsWith('re:')
        ? step1Subject
        : `Re: ${step1Subject}`
      : ''
    : subjectTemplate;

  const spunSubject = isFollowUp
    ? effectiveSubjectTemplate
    : resolveSpintax(effectiveSubjectTemplate, rng);
  const spunBody = resolveSpintax(bodyTemplate, rng);

  const subjectResult = isFollowUp
    ? { text: spunSubject, missingVariables: [] }
    : resolveVariables(spunSubject, leadVars);
  const bodyResult = resolveVariables(spunBody, leadVars);

  const missingVariables = Array.from(
    new Set([...subjectResult.missingVariables, ...bodyResult.missingVariables])
  );

  if (missingVariables.length > 0) {
    return {
      ok: false,
      missingVariables,
      subject: subjectResult.text,
      text: bodyResult.text,
      html: '',
    };
  }

  const unsubUrl = previewMode
    ? `${resolvePreviewAppUrl({ baseUrl })}/api/unsubscribe?preview=1`
    : buildUnsubscribeUrl({
        campaignId: campaign.id || '',
        campaignLeadId,
        leadId: lead.id || '',
        email: lead.email || '',
        baseUrl,
      });

  const unsubLabel = (campaign.unsubscribe_text || 'Unsubscribe').trim();
  const physicalAddress = (campaign.physical_address || '').trim();
  const includeUnsubFooter = campaign.include_unsubscribe_footer !== false;

  const hasFooter = Boolean(physicalAddress) || includeUnsubFooter;
  const footerLinesText = hasFooter
    ? [
        '',
        '---',
        physicalAddress ? physicalAddress : null,
        includeUnsubFooter ? `${unsubLabel}: ${unsubUrl}` : null,
      ].filter((line) => line !== null)
    : [];

  const fullText =
    footerLinesText.length > 0
      ? `${bodyResult.text.trimEnd()}\n${footerLinesText.join('\n')}`
      : bodyResult.text.trimEnd();

  const bodyHtml = escapeHtml(bodyResult.text.trimEnd()).replace(/\r?\n/g, '<br />');
  const addressHtml = physicalAddress
    ? `<div>${escapeHtml(physicalAddress)}</div>`
    : '';
  const unsubHtml = includeUnsubFooter
    ? `<div><a href="${escapeHtml(unsubUrl)}" style="color:#6b7280;text-decoration:underline;">${escapeHtml(unsubLabel)}</a></div>`
    : '';
  const footerHtml = hasFooter
    ? `\n  <hr style="margin:24px 0 12px;border:none;border-top:1px solid #e5e7eb;" />\n  <div style="font-size:12px;color:#6b7280;line-height:1.4;">\n    ${addressHtml}\n    ${unsubHtml}\n  </div>`
    : '';

  const fullHtml = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#111827;">
  <div>${bodyHtml}</div>${footerHtml}
</div>`;

  return {
    ok: true,
    missingVariables: [],
    subject: subjectResult.text.trim(),
    text: fullText,
    html: fullHtml,
    unsubscribeUrl: unsubUrl,
  };
}
