import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifySemverDiff,
  isLikelySecretKey,
  mergeParsedEnvVars,
  parseEnvFileContent,
  safeExternalUrl,
} from '../src/lib/audit.ts';
import {
  decryptVaultData,
  encryptVaultData,
  isEncryptedVaultPayload,
} from '../src/lib/cryptoVault.ts';
import { createUniqueId } from '../src/lib/id.ts';

describe('src/lib/cryptoVault — Web Crypto encrypted backups', () => {
  it('round-trips JSON snapshots with AES-256-GCM and rejects wrong passwords', async () => {
    const sample = { schemaVersion: 3, projects: [{ id: 'p1', name: 'Monority' }] };
    const envelope = await encryptVaultData(sample, 'BackupPass!2026');

    assert.equal(isEncryptedVaultPayload(envelope), true);
    assert.equal(envelope.cipher, 'AES-256-GCM');

    const restored = await decryptVaultData<typeof sample>(envelope, 'BackupPass!2026');
    assert.deepEqual(restored, sample);

    await assert.rejects(
      () => decryptVaultData(envelope, 'WrongPassword!'),
      /Mot de passe incorrect/
    );
  });

  it('rejects crafted envelopes with out-of-range PBKDF2 iteration counts', async () => {
    const envelope = await encryptVaultData({ ok: true }, 'BackupPass!2026');

    await assert.rejects(
      () => decryptVaultData({ ...envelope, iterations: 999_999_999 }, 'BackupPass!2026'),
      /PBKDF2 invalide/
    );
    await assert.rejects(
      () => decryptVaultData({ ...envelope, iterations: 10 }, 'BackupPass!2026'),
      /PBKDF2 invalide/
    );
  });
});

describe('src/lib/audit — .env parsing, semver & URL hygiene', () => {
  it('parses .env files with comments, export prefixes, and quoted values', () => {
    const raw = [
      '# Database connection',
      'DATABASE_URL="postgres://user:pass@localhost:5432/db"',
      'export PORT=3000',
      "PUBLIC_SITE='https://monority.dev'",
    ].join('\n');

    const parsed = parseEnvFileContent(raw);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].key, 'DATABASE_URL');
    assert.equal(parsed[0].value, 'postgres://user:pass@localhost:5432/db');
    assert.equal(parsed[0].comment, 'Database connection');
    assert.equal(parsed[1].key, 'PORT');
    assert.equal(parsed[1].value, '3000');
    assert.equal(isLikelySecretKey('DATABASE_URL'), false);
    assert.equal(isLikelySecretKey('GITHUB_TOKEN'), true);
    assert.equal(isLikelySecretKey('JWT_SECRET'), true);
  });

  it('merges parsed .env entries with unique UUIDs and respects template-only mode', () => {
    const parsed = parseEnvFileContent('API_KEY=real-secret\nPORT=3000\n');
    const templateMerged = mergeParsedEnvVars([], parsed, 'proj-1', 'local', true);
    assert.equal(templateMerged.length, 2);
    assert.equal(templateMerged[0].value, '');
    assert.equal(templateMerged[0].configured, false);

    const realMerged = mergeParsedEnvVars(templateMerged, parsed, 'proj-1', 'local', false);
    assert.equal(realMerged.length, 2);
    assert.equal(realMerged[0].value, 'real-secret');
    assert.equal(realMerged[0].configured, true);
  });

  it('classifies semver dependency updates accurately', () => {
    assert.equal(classifySemverDiff('^1.2.3', '1.2.3'), 'up_to_date');
    assert.equal(classifySemverDiff('^1.2.3', '1.2.9'), 'patch');
    assert.equal(classifySemverDiff('^1.2.3', '1.5.0'), 'minor');
    assert.equal(classifySemverDiff('^1.2.3', '2.0.0'), 'major');
  });

  it('allows only http/https URLs in safeExternalUrl', () => {
    assert.equal(safeExternalUrl('https://monority.dev/docs'), 'https://monority.dev/docs');
    assert.equal(safeExternalUrl('javascript:alert(1)'), null);
    assert.equal(safeExternalUrl('data:text/html,hi'), null);
    assert.equal(safeExternalUrl('//evil.example'), null);
  });
});

describe('src/lib/id — collision-free UUID generation', () => {
  it('generates 1,000 unique prefixed IDs synchronously without collisions', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      const id = createUniqueId('proj');
      assert.ok(id.startsWith('proj-'));
      ids.add(id);
    }
    assert.equal(ids.size, 1000);
  });
});
