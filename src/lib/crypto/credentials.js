import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getEnv } from '../env.js';

function encryptionKey() {
  return Buffer.from(getEnv().CREDENTIALS_ENCRYPTION_KEY, 'hex');
}

function legacyKey() {
  try {
    const file = path.resolve(process.env.WORKER_STATE_DIR || '.runtime', 'credentials.key');
    const key = fs.readFileSync(file);
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

function decryptWith(value, key) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(value.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.encrypted_v1, 'base64')), decipher.final()]).toString('utf8'));
}

export function encryptCredentials(value) {
  if (!value || Object.keys(value).length === 0 || value.encrypted_v1) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { encrypted_v1: data.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}

export function decryptCredentials(value) {
  if (!value?.encrypted_v1) return value;
  const keys = [encryptionKey(), legacyKey()].filter(Boolean);
  let lastError = null;
  for (const key of keys) {
    try {
      return decryptWith(value, key);
    } catch (error) {
      lastError = error;
    }
  }
  const failed = new Error('Inbox credentials could not be decrypted. CREDENTIALS_ENCRYPTION_KEY does not match the key that encrypted them.');
  failed.cause = lastError;
  throw failed;
}
