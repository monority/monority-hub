import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  getEnvVaultKey,
  LOGIN_WINDOW_MS,
  MAX_LOGIN_ATTEMPTS,
  SESSION_SECRET,
  SESSION_TTL_MS,
} from './config.ts';
import type { AuthHashRecord } from './store.ts';
import { deriveVaultKey } from './vaultCrypto.ts';

export interface SessionPayload {
  jti: string;
  iat: number;
  exp: number;
}

const revokedTokens = new Map<string, number>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

// Active AES-256 key held strictly in server memory (never written to disk)
let activeVaultKey: Buffer | null = null;

export function pruneInMemorySecurityMaps(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (now > exp) revokedTokens.delete(jti);
  }
  for (const [ip, rec] of loginAttempts.entries()) {
    if (now > rec.resetAt) loginAttempts.delete(ip);
  }
}

export function initializeVaultKeyFromSecret(masterPassword: string, vaultSalt: string): Buffer {
  const envVaultKey = getEnvVaultKey();
  const key = deriveVaultKey(envVaultKey || masterPassword, vaultSalt);
  activeVaultKey = key;
  return key;
}

export function getActiveVaultKey(vaultSalt?: string): Buffer | null {
  if (activeVaultKey) return activeVaultKey;
  const envVaultKey = getEnvVaultKey();
  if (envVaultKey && vaultSalt) {
    activeVaultKey = deriveVaultKey(envVaultKey, vaultSalt);
    return activeVaultKey;
  }
  return null;
}

export function hashPasswordScrypt(password: string): AuthHashRecord {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived, createdAt: new Date().toISOString() };
}

export function verifyPasswordScrypt(password: string, record: AuthHashRecord): boolean {
  try {
    const derived = crypto.scryptSync(password, record.salt, 64);
    const expected = Buffer.from(record.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyEnvPassword(candidate: string, envPass: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(envPass).digest();
  return crypto.timingSafeEqual(a, b);
}

export function issueSessionToken(): { token: string; expiresAt: string } {
  const now = Date.now();
  const payload: SessionPayload = {
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

export function verifySessionToken(token?: string): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.jti || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  return auth.slice(7).trim();
}

export function clearActiveVaultKey(): void {
  if (activeVaultKey) {
    activeVaultKey.fill(0);
    activeVaultKey = null;
  }
}

export function revokeSessionToken(token?: string): void {
  pruneInMemorySecurityMaps();
  const payload = verifySessionToken(token);
  if (payload) {
    revokedTokens.set(payload.jti, payload.exp);
  }
  clearActiveVaultKey();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const payload = verifySessionToken(extractBearerToken(req));
  if (!payload) {
    res.status(401).json({ error: 'Session verrouillée ou expirée.' });
    return;
  }
  next();
}

export function checkLoginRateLimit(ip: string): boolean {
  pruneInMemorySecurityMaps();
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

export function clearLoginAttempts(ip: string): void {
  loginAttempts.delete(ip);
}
