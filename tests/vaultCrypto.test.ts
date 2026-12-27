import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  checkLoginRateLimit,
  clearLoginAttempts,
  getActiveVaultKey,
  hashPasswordScrypt,
  initializeVaultKeyFromSecret,
  issueSessionToken,
  revokeSessionToken,
  verifyPasswordScrypt,
  verifySessionToken,
} from '../server/auth.ts';
import { MAX_LOGIN_ATTEMPTS } from '../server/config.ts';
import {
  decryptStateEnvSecrets,
  decryptStringAtRest,
  deriveVaultKey,
  encryptStateEnvSecrets,
  encryptStringAtRest,
  isEncryptedField,
} from '../server/vaultCrypto.ts';

describe('server/vaultCrypto — AES-256-GCM at rest', () => {
  it('encrypts and decrypts secrets and detects tampering or wrong keys', () => {
    const salt = crypto.randomBytes(16).toString('hex');
    const key = deriveVaultKey('super-secret-master-pass', salt);
    const wrongKey = deriveVaultKey('wrong-master-pass', salt);

    const sampleValue = 'test_encrypted_payload_value_123';
    const envelope = encryptStringAtRest(sampleValue, key);
    assert.equal(isEncryptedField(envelope), true);
    assert.notEqual(envelope.ct, sampleValue);
    assert.equal(decryptStringAtRest(envelope, key), sampleValue);

    // Wrong key must fail authentication tag verification
    assert.equal(decryptStringAtRest(envelope, wrongKey), null);

    // Tampered ciphertext must fail authentication tag verification
    const tampered = { ...envelope, ct: Buffer.from('tampered').toString('base64') };
    assert.equal(decryptStringAtRest(tampered, key), null);
  });

  it('encrypts only non-empty .env values inside Hub state and decrypts cleanly', () => {
    const key = deriveVaultKey('vault-pass-1234', crypto.randomBytes(16).toString('hex'));
    const rawState = {
      projects: [{ id: 'p1', name: 'Monority' }],
      envVars: [
        { id: 'e1', key: 'DATABASE_URL', value: 'postgres://secret', scope: 'prod' },
        { id: 'e2', key: 'EMPTY_KEY', value: '', scope: 'local' },
      ],
    };

    const encrypted = encryptStateEnvSecrets(rawState, key);
    const encVars = encrypted.envVars as Array<Record<string, unknown>>;
    assert.equal(isEncryptedField(encVars[0].value), true);
    assert.equal(encVars[1].value, '');

    const decrypted = decryptStateEnvSecrets(encrypted, key);
    const decVars = decrypted.envVars as Array<Record<string, unknown>>;
    assert.equal(decVars[0].value, 'postgres://secret');
    assert.equal(decVars[1].value, '');
  });
});

describe('server/auth — scrypt, session tokens & RAM key zeroing', () => {
  it('hashes and verifies master passwords with scrypt', () => {
    const record = hashPasswordScrypt('MonorityMaster#2026');
    assert.equal(verifyPasswordScrypt('MonorityMaster#2026', record), true);
    assert.equal(verifyPasswordScrypt('WrongPassword', record), false);
  });

  it('revokes session tokens and zeroes the active AES vault key in memory', () => {
    const salt = crypto.randomBytes(16).toString('hex');
    const keyRef = initializeVaultKeyFromSecret('MonorityMaster#2026', salt);
    assert.equal(getActiveVaultKey(salt), keyRef);
    assert.equal(keyRef.some((b) => b !== 0), true);

    const { token } = issueSessionToken();
    assert.notEqual(verifySessionToken(token), null);

    revokeSessionToken(token);
    assert.equal(verifySessionToken(token), null);
    assert.equal(getActiveVaultKey(salt), null);
    // Underlying buffer bytes must be wiped to 0
    assert.equal(keyRef.every((b) => b === 0), true);
  });

  it('enforces login rate limiting per IP and clears after reset', () => {
    const testIp = '198.51.100.42';
    clearLoginAttempts(testIp);
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i += 1) {
      assert.equal(checkLoginRateLimit(testIp), true);
    }
    assert.equal(checkLoginRateLimit(testIp), false);
    clearLoginAttempts(testIp);
    assert.equal(checkLoginRateLimit(testIp), true);
    clearLoginAttempts(testIp);
  });
});
