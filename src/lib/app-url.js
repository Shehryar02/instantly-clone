export const PUBLIC_APP_URL_ENV = 'NEXT_PUBLIC_APP_URL';
const DEV_FALLBACK_ORIGIN = 'http://localhost:3000';

export function isLocalhostHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host.startsWith('127.') ||
    host === '0.0.0.0' ||
    host === '::1'
  );
}

function makeConfigError(message) {
  const error = new Error(message);
  error.code = 'INVALID_PUBLIC_APP_URL';
  error.definitivelyRejected = true;
  return error;
}

/**
 * Resolves the canonical public origin from `NEXT_PUBLIC_APP_URL` (used by both
 * the Next.js web app and standalone `src/workers/runner.js`).
 *
 * In production (`NODE_ENV === 'production'`), missing, invalid, non-HTTPS, or
 * localhost/loopback values throw a clear error instead of falling back to localhost.
 */
export function resolvePublicAppUrl({
  baseUrl,
  requirePublic = process.env.NODE_ENV === 'production',
  allowFallback = process.env.NODE_ENV !== 'production',
} = {}) {
  const raw = String(baseUrl ?? process.env[PUBLIC_APP_URL_ENV] ?? '').trim();

  if (!raw) {
    if (requirePublic) {
      throw makeConfigError(
        `${PUBLIC_APP_URL_ENV} is required in production and must be a public https:// URL (for example https://app.yourdomain.com).`
      );
    }
    return allowFallback ? DEV_FALLBACK_ORIGIN : '';
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw makeConfigError(
      `${PUBLIC_APP_URL_ENV} must be a valid URL (received "${raw}").`
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw makeConfigError(
      `${PUBLIC_APP_URL_ENV} must use http:// or https:// (received "${raw}").`
    );
  }

  if (requirePublic) {
    if (isLocalhostHostname(parsed.hostname)) {
      throw makeConfigError(
        `${PUBLIC_APP_URL_ENV} cannot point to localhost or a loopback address in production (received "${parsed.origin}"). Set ${PUBLIC_APP_URL_ENV} to your public https:// domain.`
      );
    }
    if (parsed.protocol !== 'https:') {
      throw makeConfigError(
        `${PUBLIC_APP_URL_ENV} must use https:// in production for RFC 8058 one-click unsubscribe links (received "${parsed.origin}").`
      );
    }
  }

  return parsed.origin.replace(/\/+$/, '');
}

/**
 * Resolves a display origin for non-sending draft previews (`previewMode: true`),
 * preferring `NEXT_PUBLIC_APP_URL` when valid without blocking local/unconfigured drafts.
 */
export function resolvePreviewAppUrl({ baseUrl } = {}) {
  try {
    return resolvePublicAppUrl({ baseUrl, requirePublic: false, allowFallback: true });
  } catch {
    return DEV_FALLBACK_ORIGIN;
  }
}

/**
 * Validates an already-built unsubscribe URL before handing it to an outbound mail
 * transport in production.
 */
export function assertPublicUnsubscribeUrl(urlString, { requirePublic = process.env.NODE_ENV === 'production' } = {}) {
  const raw = String(urlString || '').trim();
  if (!raw) {
    if (requirePublic) {
      throw makeConfigError(
        `A public https:// unsubscribe URL is required in production. Set ${PUBLIC_APP_URL_ENV} to your public https:// domain.`
      );
    }
    return;
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw makeConfigError(
      `Invalid unsubscribe URL. Set ${PUBLIC_APP_URL_ENV} to a valid public https:// URL.`
    );
  }

  if (requirePublic) {
    if (isLocalhostHostname(parsed.hostname)) {
      throw makeConfigError(
        `Refusing to send an email with a localhost unsubscribe URL (${parsed.origin}). Set ${PUBLIC_APP_URL_ENV} to your public https:// domain.`
      );
    }
    if (parsed.protocol !== 'https:') {
      throw makeConfigError(
        `Refusing to send an email with a non-HTTPS unsubscribe URL (${parsed.origin}). Set ${PUBLIC_APP_URL_ENV} to an https:// domain.`
      );
    }
  }
}
