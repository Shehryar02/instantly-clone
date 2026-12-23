import crypto from 'node:crypto';
import { getEnv } from '../env.js';

function encryptionKey() {
  return Buffer.from(getEnv().CREDENTIALS_ENCRYPTION_KEY, 'hex');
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
  if (!value?.encrypted_v1) {
    if (process.env.CREDENTIALS_ENCRYPTED_ONLY === '1' && value && Object.keys(value).length) {
      throw new Error('Plaintext inbox credentials rejected by encrypted-only policy');
    }
    return value;
  }
  try {
    return decryptWith(value, encryptionKey());
  } catch (error) {
    const failed = new Error('Inbox credentials could not be decrypted. CREDENTIALS_ENCRYPTION_KEY does not match the key that encrypted them.');
    failed.cause = error;
    throw failed;
  }
}

export function credentialStorageStatus(value) {
  if (!value || !Object.keys(value).length) return 'empty';
  if (!value.encrypted_v1) return 'plaintext';
  try {
    decryptCredentials(value);
    return 'encrypted_valid';
  } catch {
    return 'encrypted_unreadable';
  }
}
