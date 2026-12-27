import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  resolveGitHubToken,
  sanitizeGitHubTokenInput,
  validateGitHubApiPath,
} from '../server/githubProxy.ts';
import type { DiskStore } from '../server/store.ts';
import { deriveVaultKey, encryptStringAtRest } from '../server/vaultCrypto.ts';

test('validateGitHubApiPath allows strict read-only GitHub REST paths', () => {
  assert.equal(validateGitHubApiPath('/user'), '/user');
  assert.equal(
    validateGitHubApiPath('/user/repos?affiliation=owner,collaborator&per_page=100&sort=updated'),
    '/user/repos?affiliation=owner,collaborator&per_page=100&sort=updated'
  );
  assert.equal(
    validateGitHubApiPath('/users/monority/repos?per_page=100&sort=updated'),
    '/users/monority/repos?per_page=100&sort=updated'
  );
  assert.equal(validateGitHubApiPath('/repos/monority/monority-hub'), '/repos/monority/monority-hub');
  assert.equal(
    validateGitHubApiPath('/repos/monority/monority-hub/releases?per_page=8'),
    '/repos/monority/monority-hub/releases?per_page=8'
  );
  assert.equal(
    validateGitHubApiPath('/repos/monority/monority-hub/contents/src-tauri/Cargo.toml'),
    '/repos/monority/monority-hub/contents/src-tauri/Cargo.toml'
  );
  assert.equal(validateGitHubApiPath('/rate_limit'), '/rate_limit');
});

test('validateGitHubApiPath blocks host overrides, traversal, CRLF, and unlisted routes', () => {
  const forbidden = [
    '',
    'https://evil.com/user',
    'http://127.0.0.1/user',
    '//evil.com/user',
    '/user@evil.com',
    '/repos/monority/hub/../../user/keys',
    '/repos/monority/hub/%2e%2e/keys',
    '/repos/monority/hub/hooks',
    '/user/keys',
    '/user/emails',
    '/gists',
    '/repos/monority/hub\r\nAuthorization: evil',
    '/repos/monority/hub#fragment',
  ];

  for (const bad of forbidden) {
    assert.throws(() => validateGitHubApiPath(bad), `Expected rejection for: ${bad}`);
  }
});

test('sanitizeGitHubTokenInput validates format and blocks whitespace/control chars', () => {
  assert.equal(
    sanitizeGitHubTokenInput('  test_fixture_token_0123456789  '),
    'test_fixture_token_0123456789'
  );
  assert.throws(() => sanitizeGitHubTokenInput(''));
  assert.throws(() => sanitizeGitHubTokenInput('short'));
  assert.throws(() => sanitizeGitHubTokenInput('test_fixture_token with spaces'));
  assert.throws(() => sanitizeGitHubTokenInput('test_fixture_token\nnewline'));
});

test('resolveGitHubToken prioritizes encrypted vault token and falls back to GITHUB_TOKEN env var', () => {
  const previousEnv = process.env.GITHUB_TOKEN;
  const salt = crypto.randomBytes(16).toString('hex');
  const key = deriveVaultKey('MonorityMaster#2026', salt);
  const wrongKey = deriveVaultKey('WrongMaster#2026', salt);

  try {
    delete process.env.GITHUB_TOKEN;
    const emptyStore: DiskStore = { version: 2 };
    assert.deepEqual(resolveGitHubToken(emptyStore, key), { token: null, source: 'none' });

    // Env fallback when vault has no token
    const envFixtureToken = 'test_env_fallback_token_1234567890';
    process.env.GITHUB_TOKEN = envFixtureToken;
    assert.deepEqual(resolveGitHubToken(emptyStore, key), {
      token: envFixtureToken,
      source: 'env',
    });

    // Vault encrypted token overrides env var and never stores plaintext
    const vaultFixtureToken = 'test_vault_primary_token_9876543210';
    const encrypted = encryptStringAtRest(vaultFixtureToken, key);
    assert.equal(JSON.stringify(encrypted).includes(vaultFixtureToken), false);

    const storeWithVault: DiskStore = { version: 2, githubToken: encrypted };
    assert.deepEqual(resolveGitHubToken(storeWithVault, key), {
      token: vaultFixtureToken,
      source: 'vault',
    });

    // Wrong key cannot decrypt vault token and safely falls back to env
    assert.deepEqual(resolveGitHubToken(storeWithVault, wrongKey), {
      token: envFixtureToken,
      source: 'env',
    });
  } finally {
    if (previousEnv === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = previousEnv;
  }
});
