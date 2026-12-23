const REQUIRED = [
  'DATABASE_URL',
  'CRON_SECRET',
  'CREDENTIALS_ENCRYPTION_KEY',
  'UNSUBSCRIBE_SECRET',
  'SESSION_SECRET',
];

let cached = null;

export function getEnv() {
  if (cached) return cached;
  const missing = REQUIRED.filter((key) => !String(process.env[key] || '').trim());
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const encryptionKey = process.env.CREDENTIALS_ENCRYPTION_KEY.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(encryptionKey)) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY must be 64 hex characters');
  }
  if (process.env.UNSUBSCRIBE_SECRET === process.env.CRON_SECRET) {
    throw new Error('UNSUBSCRIBE_SECRET must be different from CRON_SECRET');
  }
  cached = {
    DATABASE_URL: process.env.DATABASE_URL.trim(),
    CRON_SECRET: process.env.CRON_SECRET,
    CREDENTIALS_ENCRYPTION_KEY: encryptionKey,
    UNSUBSCRIBE_SECRET: process.env.UNSUBSCRIBE_SECRET,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };
  return cached;
}

export function resetEnvCache() {
  cached = null;
}
