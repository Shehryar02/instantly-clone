const DEFAULT_SITE_URL = 'http://localhost:3000';

export function getSiteUrl() {
  const raw = (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_SITE_URL).trim();
  try {
    return new URL(raw).toString().replace(/\/$/, '');
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export const SITE_NAME = 'OutreachFlow';
export const SITE_TITLE = 'Cold Email Outreach Software & Follow-ups | OutreachFlow';
export const SITE_DESCRIPTION =
  'Cold email outreach software for multi-step sequences, SMTP/IMAP and Gmail OAuth rotation, automatic reply detection, and signed one-click unsubscribes.';
