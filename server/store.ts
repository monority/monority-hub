import crypto from 'node:crypto';
import fs from 'node:fs';
import { DATA_DIR, STORE_FILE } from './config.ts';

export interface AuthHashRecord {
  salt: string;
  hash: string;
  createdAt: string;
}

export interface DiskStore {
  version: number;
  authHash?: AuthHashRecord;
  vaultSalt?: string;
  updatedAt?: string;
  state?: Record<string, unknown>;
}

export function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

export function readDiskStore(): DiskStore {
  ensureDataDir();
  if (!fs.existsSync(STORE_FILE)) {
    return { version: 2 };
  }
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DiskStore;
    return parsed && typeof parsed === 'object' ? parsed : { version: 2 };
  } catch {
    return { version: 2 };
  }
}

export function writeDiskStore(next: DiskStore): void {
  ensureDataDir();
  const tmpFile = `${STORE_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify({ ...next, version: 2 }, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, STORE_FILE);
}

export function getOrCreateVaultSalt(store: DiskStore): { salt: string; created: boolean } {
  if (typeof store.vaultSalt === 'string' && /^[a-f0-9]{32,}$/i.test(store.vaultSalt)) {
    return { salt: store.vaultSalt, created: false };
  }
  return { salt: crypto.randomBytes(16).toString('hex'), created: true };
}
