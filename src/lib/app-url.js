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
        `Campaign launch and outbound sending are blocked because ${PUBLIC_APP_URL_ENV} is missing. Production emails require a public HTTPS domain for one-click unsubscribe links. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
      );
    }
    return allowFallback ? DEV_FALLBACK_ORIGIN : '';
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw makeConfigError(
      `Campaign launch and outbound sending are blocked because ${PUBLIC_APP_URL_ENV} is not a valid URL (received "${raw}"). Production emails require a valid public HTTPS domain for unsubscribe links. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw makeConfigError(
      `Campaign launch and outbound sending are blocked because ${PUBLIC_APP_URL_ENV} uses an unsupported protocol (received "${raw}"). Unsubscribe links must use an http:// or https:// URL. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
    );
  }

  if (requirePublic) {
    if (isLocalhostHostname(parsed.hostname)) {
      throw makeConfigError(
        `Campaign launch and outbound sending are blocked because ${PUBLIC_APP_URL_ENV} points to localhost or a loopback address (${parsed.origin}). Recipients cannot open localhost unsubscribe links in production. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
      );
    }
    if (parsed.protocol !== 'https:') {
      throw makeConfigError(
        `Campaign launch and outbound sending are blocked because ${PUBLIC_APP_URL_ENV} uses HTTP instead of HTTPS (${parsed.origin}). RFC 8058 one-click unsubscribe links require HTTPS in production. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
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
        `Outbound email was blocked because the unsubscribe URL is missing. Production emails require a public HTTPS one-click unsubscribe link. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
      );
    }
    return;
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw makeConfigError(
      `Outbound email was blocked because the unsubscribe URL is invalid. Production emails require a valid public HTTPS unsubscribe link. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
    );
  }

  if (requirePublic) {
    if (isLocalhostHostname(parsed.hostname)) {
      throw makeConfigError(
        `Outbound email was blocked because its unsubscribe URL points to localhost (${parsed.origin}). Recipients cannot reach localhost links in production. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
      );
    }
    if (parsed.protocol !== 'https:') {
      throw makeConfigError(
        `Outbound email was blocked because its unsubscribe URL uses HTTP instead of HTTPS (${parsed.origin}). RFC 8058 one-click unsubscribe links require HTTPS in production. Set ${PUBLIC_APP_URL_ENV}=https://your-domain.com in your server env file, rebuild the web app (npm run build), and restart both web and worker.`
      );
    }
  }
}
