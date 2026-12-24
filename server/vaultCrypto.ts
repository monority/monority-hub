import crypto from 'node:crypto';

export interface EncryptedFieldEnvelope {
  __enc: 'aes-256-gcm-v1';
  iv: string;
  tag: string;
  ct: string;
}

const ENC_MARKER = 'aes-256-gcm-v1' as const;

export function deriveVaultKey(secret: string, saltHex: string): Buffer {
  return crypto.scryptSync(secret, Buffer.from(saltHex, 'hex'), 32);
}

export function isEncryptedField(value: unknown): value is EncryptedFieldEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.__enc === ENC_MARKER &&
    typeof obj.iv === 'string' &&
    typeof obj.tag === 'string' &&
    typeof obj.ct === 'string'
  );
}

export function encryptStringAtRest(plaintext: string, key: Buffer): EncryptedFieldEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    __enc: ENC_MARKER,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

export function decryptStringAtRest(envelope: EncryptedFieldEnvelope, key: Buffer): string | null {
  try {
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ct = Buffer.from(envelope.ct, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return pt.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Encrypts all non-empty `.env` values inside `state.envVars` before persisting to disk.
 * Non-secret metadata (keys, scopes, projectIds, notes) stays readable for clean structure.
 */
export function encryptStateEnvSecrets(
  state: Record<string, unknown>,
  key: Buffer
): Record<string, unknown> {
  if (!Array.isArray(state.envVars)) return state;

  const encryptedEnvVars = state.envVars.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const entry = item as Record<string, unknown>;
    const rawVal = entry.value;
    if (typeof rawVal === 'string' && rawVal.length > 0) {
      return {
        ...entry,
        value: encryptStringAtRest(rawVal, key),
      };
    }
    return entry;
  });

  return {
    ...state,
    envVars: encryptedEnvVars,
  };
}

/**
 * Decrypts encrypted `.env` values inside `state.envVars` when serving an authenticated GET /api/state.
 * Gracefully preserves already-plaintext legacy values so existing disk stores migrate automatically on next save.
 */
export function decryptStateEnvSecrets(
  state: Record<string, unknown>,
  key: Buffer
): Record<string, unknown> {
  if (!Array.isArray(state.envVars)) return state;

  const decryptedEnvVars = state.envVars.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const entry = item as Record<string, unknown>;
    const rawVal = entry.value;
    if (isEncryptedField(rawVal)) {
      const decrypted = decryptStringAtRest(rawVal, key);
      return {
        ...entry,
        value: decrypted ?? '',
      };
    }
    return entry;
  });

  return {
    ...state,
    envVars: decryptedEnvVars,
  };
}
