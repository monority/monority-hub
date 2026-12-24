import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
export const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral fallback signing key when HUB_SESSION_SECRET is not set
export const SESSION_SECRET: Buffer = process.env.HUB_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.HUB_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_LOGIN_ATTEMPTS = 12;
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;

export const DATA_DIR = path.resolve(process.cwd(), process.env.HUB_DATA_DIR || 'data');
export const STORE_FILE = path.join(DATA_DIR, 'hub-store.json');

export function getEnvMasterPassword(): string {
  return (process.env.HUB_MASTER_PASSWORD || '').trim();
}

export function getEnvVaultKey(): string {
  return (process.env.HUB_VAULT_KEY || '').trim();
}
