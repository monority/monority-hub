const VAULT_FORMAT = 'monority-vault-v1';
const PBKDF2_ITERATIONS = 250_000;

export interface EncryptedVaultEnvelope {
  format: typeof VAULT_FORMAT;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedVaultPayload(obj: unknown): obj is EncryptedVaultEnvelope {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  return (
    candidate.format === VAULT_FORMAT &&
    candidate.cipher === 'AES-256-GCM' &&
    typeof candidate.salt === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.ciphertext === 'string'
  );
}

export async function encryptVaultData(
  data: unknown,
  password: string
): Promise<EncryptedVaultEnvelope> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('L’API Web Crypto n’est pas disponible dans ce navigateur.');
  }
  if (password.length < 8) {
    throw new Error('Choisis un mot de passe d’au moins 8 caractères.');
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);

  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    format: VAULT_FORMAT,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    createdAt: new Date().toISOString(),
  };
}

export async function decryptVaultData<T = unknown>(
  envelope: EncryptedVaultEnvelope,
  password: string
): Promise<T> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('L’API Web Crypto n’est pas disponible dans ce navigateur.');
  }
  if (!password) {
    throw new Error('Mot de passe requis pour déchiffrer cette sauvegarde.');
  }

  const MIN_PBKDF2_ITERATIONS = 100_000;
  const MAX_PBKDF2_ITERATIONS = 1_000_000;
  let iterations = PBKDF2_ITERATIONS;
  if (envelope.iterations !== undefined) {
    if (
      typeof envelope.iterations !== 'number' ||
      !Number.isFinite(envelope.iterations) ||
      envelope.iterations < MIN_PBKDF2_ITERATIONS ||
      envelope.iterations > MAX_PBKDF2_ITERATIONS
    ) {
      throw new Error(
        `Paramètre d’itérations PBKDF2 invalide (autorisé : ${MIN_PBKDF2_ITERATIONS} à ${MAX_PBKDF2_ITERATIONS}).`
      );
    }
    iterations = Math.floor(envelope.iterations);
  }

  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  try {
    const key = await deriveAesKey(password, salt, iterations);
    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const decoded = new TextDecoder().decode(decryptedBuffer);
    return JSON.parse(decoded) as T;
  } catch {
    throw new Error('Mot de passe incorrect ou fichier de sauvegarde altéré.');
  }
}
