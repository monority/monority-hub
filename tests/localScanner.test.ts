import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { DATA_DIR } from '../server/config.ts';
import {
  extractGitHubSlugFromRemoteUrl,
  parseGitConfigForGitHubRepo,
  scanLocalDirectoryOnServer,
} from '../server/localScanner.ts';

describe('server/localScanner — confinement, symlinks & workspace detection', () => {
  let sandboxRoot = '';
  let outsideFile = '';
  const prevScanRoot = process.env.HUB_LOCAL_SCAN_ROOT;

  before(async () => {
    sandboxRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'monority-scan-root-'));
    outsideFile = path.join(os.tmpdir(), `monority-outside-${Date.now()}.txt`);
    await fs.writeFile(outsideFile, 'TOP_SECRET=do-not-read\n', 'utf8');

    // Create a single project with package.json, .env, node_modules, and a symlinked .env.prod
    const projA = path.join(sandboxRoot, 'alpha-app');
    await fs.mkdir(path.join(projA, 'node_modules', 'fake-pkg'), { recursive: true });
    await fs.writeFile(
      path.join(projA, 'package.json'),
      JSON.stringify({ name: 'alpha-app', version: '1.2.3', dependencies: { react: '^19.0.0' } }),
      'utf8'
    );
    await fs.writeFile(path.join(projA, '.env.local'), 'PORT=3000\nAPI_KEY=demo\n', 'utf8');
    await fs.writeFile(
      path.join(projA, 'node_modules', 'fake-pkg', 'package.json'),
      JSON.stringify({ name: 'should-be-ignored' }),
      'utf8'
    );
    await fs.symlink(outsideFile, path.join(projA, '.env.prod'));

    // Create a second project (Rust crate + .git/config with embedded token that must be stripped)
    const projB = path.join(sandboxRoot, 'beta-rust');
    await fs.mkdir(path.join(projB, '.git'), { recursive: true });
    await fs.writeFile(
      path.join(projB, 'Cargo.toml'),
      '[package]\nname = "beta-rust"\nversion = "0.4.0"\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(projB, '.git', 'config'),
      '[remote "origin"]\n\turl = https://ghp_superSecret123@github.com/monority/beta-rust-app.git\n',
      'utf8'
    );
    await fs.writeFile(path.join(projB, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');

    // Create a third Git-only project (no package.json / Cargo.toml, e.g. font repo)
    const projC = path.join(sandboxRoot, 'monority-font');
    await fs.mkdir(path.join(projC, '.git'), { recursive: true });
    await fs.writeFile(
      path.join(projC, '.git', 'config'),
      '[remote "origin"]\n\turl = git@github.com:monority/monority-font.git\n',
      'utf8'
    );
    await fs.writeFile(path.join(projC, '.git', 'HEAD'), 'ref: refs/heads/dev\n', 'utf8');

    process.env.HUB_LOCAL_SCAN_ROOT = sandboxRoot;
  });

  after(async () => {
    if (prevScanRoot === undefined) {
      delete process.env.HUB_LOCAL_SCAN_ROOT;
    } else {
      process.env.HUB_LOCAL_SCAN_ROOT = prevScanRoot;
    }
    await fs.rm(sandboxRoot, { recursive: true, force: true });
    await fs.rm(outsideFile, { force: true });
  });

  it('blocks scanning paths outside the configured scan root', async () => {
    await assert.rejects(
      () => scanLocalDirectoryOnServer('/etc'),
      /Accès restreint|Dossier introuvable/
    );
    await assert.rejects(
      () => scanLocalDirectoryOnServer(path.join(sandboxRoot, '..')),
      /Accès restreint/
    );
  });

  it('blocks scanning Monority Hub internal DATA_DIR even if root includes it', async () => {
    const saved = process.env.HUB_LOCAL_SCAN_ROOT;
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      process.env.HUB_LOCAL_SCAN_ROOT = path.dirname(DATA_DIR);
      await assert.rejects(
        () => scanLocalDirectoryOnServer(DATA_DIR),
        /dossier interne du coffre/i
      );
    } finally {
      process.env.HUB_LOCAL_SCAN_ROOT = saved;
    }
  });

  it('scans a single project while skipping node_modules and rejecting symlinked .env files', async () => {
    const res = await scanLocalDirectoryOnServer(path.join(sandboxRoot, 'alpha-app'));
    assert.equal(res.mode, 'single');
    assert.equal(res.projects.length, 1);

    const paths = res.files.map((f) => f.path);
    assert.ok(paths.includes('alpha-app/package.json'));
    assert.ok(paths.includes('alpha-app/.env.local'));
    assert.ok(!paths.some((p) => p.includes('.env.prod')), 'Symlinked .env.prod must be skipped');
    assert.ok(!paths.some((p) => p.includes('node_modules')), 'node_modules must be skipped');
  });

  it('scans a parent workspace directory and detects multiple projects including Git remotes and Git-only repos', async () => {
    const res = await scanLocalDirectoryOnServer(sandboxRoot);
    assert.equal(res.mode, 'workspace');
    const names = res.projects.map((p) => p.folderName).sort();
    assert.deepEqual(names, ['alpha-app', 'beta-rust', 'monority-font']);

    const beta = res.projects.find((p) => p.folderName === 'beta-rust');
    assert.equal(beta?.gitRemoteRepo, 'monority/beta-rust-app');
    assert.equal(beta?.gitBranch, 'main');

    const font = res.projects.find((p) => p.folderName === 'monority-font');
    assert.equal(font?.gitRemoteRepo, 'monority/monority-font');
    assert.equal(font?.gitBranch, 'dev');
  });

  it('extracts sanitized GitHub owner/repo slugs from HTTPS, SSH, and credentialed URLs', () => {
    assert.equal(
      extractGitHubSlugFromRemoteUrl('git@github.com:monority/lib-monority-react.git'),
      'monority/lib-monority-react'
    );
    assert.equal(
      extractGitHubSlugFromRemoteUrl('ssh://git@github.com/monority/monority-hub.git'),
      'monority/monority-hub'
    );
    assert.equal(
      extractGitHubSlugFromRemoteUrl('https://ghp_secret@github.com/monority/ortium.git'),
      'monority/ortium'
    );
    assert.equal(
      parseGitConfigForGitHubRepo(
        '[remote "upstream"]\n url = https://github.com/other/base.git\n[remote "origin"]\n url = git@github.com:monority/skillswap.git\n'
      ),
      'monority/skillswap'
    );
  });
});
