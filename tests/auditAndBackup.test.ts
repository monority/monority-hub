import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifySemverDiff,
  computeProjectHealth,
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
import { parseGitHubRepo } from '../src/lib/github.ts';
import { createUniqueId } from '../src/lib/id.ts';
import {
  findDuplicateProjectPairs,
  matchLocalProjectForGitHubRepo,
  matchProjectForScan,
  scanRawLocalFiles,
} from '../src/lib/localScanner.ts';
import type { EnvVarEntry, RepoEntry } from '../src/types.ts';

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

function makeRepo(overrides: Partial<RepoEntry>): RepoEntry {
  return {
    id: overrides.id ?? 'p-1',
    slug: overrides.slug ?? 'sample',
    name: overrides.name ?? 'Sample',
    category: overrides.category ?? 'app',
    repo: overrides.repo ?? '',
    summary: '',
    latestVersion: '—',
    licenseSpdx: 'MIT',
    licenseText: '',
    docPath: 'README.md',
    docMarkdown: '',
    releases: [],
    ...overrides,
  };
}

describe('PC <-> GitHub linking & duplicate detection', () => {
  it('parses HTTPS, SSH, git+https, and owner/repo GitHub identifiers', () => {
    assert.equal(parseGitHubRepo('monority/monority-hub'), 'monority/monority-hub');
    assert.equal(parseGitHubRepo('https://github.com/monority/monority-hub.git'), 'monority/monority-hub');
    assert.equal(parseGitHubRepo('git@github.com:monority/lib-monority-react.git'), 'monority/lib-monority-react');
    assert.equal(parseGitHubRepo('ssh://git@github.com/monority/ortium.git'), 'monority/ortium');
    assert.equal(parseGitHubRepo('git+https://github.com/monority/gym-empire.git'), 'monority/gym-empire');
  });

  it('matches a local folder to a differently named Hub project using .git/config remote or package.json repository', () => {
    const projects: RepoEntry[] = [
      makeRepo({ id: 'skillswap', slug: 'skillswap', name: 'SkillSwap', repo: 'monority/fullstack-skyllswap-react' }),
      makeRepo({ id: 'horloge', slug: 'horloge', name: 'HORLOGÉ', repo: 'monority/frontend-horloges-react' }),
    ];

    const viaGitRemote = scanRawLocalFiles(
      [{ path: 'mon-projet-v2/package.json', content: JSON.stringify({ name: 'web-client', version: '1.1.0' }) }],
      { rootFolderName: 'mon-projet-v2', gitRemoteRepo: 'monority/fullstack-skyllswap-react', gitBranch: 'main' }
    );
    assert.equal(viaGitRemote.detectedRepo, 'monority/fullstack-skyllswap-react');
    assert.equal(matchProjectForScan(viaGitRemote, projects)?.id, 'skillswap');

    const viaPkgRepo = scanRawLocalFiles(
      [
        {
          path: 'watch-store/package.json',
          content: JSON.stringify({
            name: 'watch-store',
            version: '2.0.0',
            repository: { type: 'git', url: 'git+https://github.com/monority/frontend-horloges-react.git' },
          }),
        },
      ],
      { rootFolderName: 'watch-store' }
    );
    assert.equal(viaPkgRepo.detectedRepo, 'monority/frontend-horloges-react');
    assert.equal(matchProjectForScan(viaPkgRepo, projects)?.id, 'horloge');
  });

  it('matches local-only projects when scanning GitHub and flags existing duplicate pairs', () => {
    const localHorloge = makeRepo({
      id: 'local-horloge',
      slug: 'horloge',
      name: 'horloge',
      repo: '',
      localPath: 'C:\\Users\\monority\\Desktop\\Dev\\projects\\horloge',
      localScannedAt: '2026-12-27T00:00:00Z',
    });
    const ghHorloge = makeRepo({
      id: 'gh-horloge',
      slug: 'horloge',
      name: 'HORLOGÉ',
      repo: 'monority/frontend-horloges-react',
    });

    assert.equal(
      matchLocalProjectForGitHubRepo('monority/frontend-horloges-react', [localHorloge])?.id,
      'local-horloge'
    );

    const pairs = findDuplicateProjectPairs([localHorloge, ghHorloge]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].localProject.id, 'local-horloge');
    assert.equal(pairs[0].githubProject.id, 'gh-horloge');
  });
});

describe('computeProjectHealth — structured actionable diagnostics', () => {
  it('returns explicit actionable issues explaining why a project is flagged attention', () => {
    const project = makeRepo({
      id: 'proj-diag',
      name: 'Monority Hub',
      repo: 'monority/monority-hub',
      installedVersion: '1.0.0',
      latestVersion: '1.2.0',
      syncError: 'Dépôt privé inaccessible : token GitHub manquant (401)',
      dependencies: [
        {
          name: 'vite',
          ecosystem: 'npm',
          section: 'devDependencies',
          currentSpec: '^7.0.0',
          currentClean: '7.0.0',
          latestVersion: '8.0.0',
          updateKind: 'major',
          vulnerabilities: [
            {
              id: 'GHSA-test-1234',
              summary: 'Test advisory',
              severity: 'high',
              url: 'https://osv.dev/vulnerability/GHSA-test-1234',
            },
          ],
        },
      ],
    });
    const envVars: EnvVarEntry[] = [
      {
        id: 'env-1',
        projectId: 'proj-diag',
        key: 'GITHUB_TOKEN',
        value: '',
        scope: 'local',
        required: true,
        isSecret: true,
        configured: false,
        updatedAt: '2026-12-27T00:00:00Z',
      },
    ];

    const health = computeProjectHealth(project, envVars);
    assert.equal(health.status, 'attention');
    assert.deepEqual(
      health.issues.map((i) => ({ kind: i.kind, target: i.target })),
      [
        { kind: 'cve', target: 'dependencies' },
        { kind: 'missing_env', target: 'env' },
        { kind: 'major_deps', target: 'dependencies' },
        { kind: 'version_behind', target: 'pc-sync' },
        { kind: 'sync_error', target: 'github-auth' },
      ]
    );
  });
});

