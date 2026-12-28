import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { DATA_DIR } from '../server/config.ts';
import {
  parseAndValidateSafeCommand,
  resolveSafeLocalDirectory,
} from '../server/localRunner.ts';

describe('server/localRunner — command allowlist & path confinement', () => {
  let sandboxRoot = '';
  let insideProj = '';
  let outsideDir = '';
  const prevScanRoot = process.env.HUB_LOCAL_SCAN_ROOT;

  before(async () => {
    sandboxRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'monority-runner-root-'));
    insideProj = path.join(sandboxRoot, 'demo-app');
    outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'monority-runner-outside-'));
    await fs.mkdir(insideProj, { recursive: true });
    process.env.HUB_LOCAL_SCAN_ROOT = sandboxRoot;
  });

  after(async () => {
    if (prevScanRoot === undefined) delete process.env.HUB_LOCAL_SCAN_ROOT;
    else process.env.HUB_LOCAL_SCAN_ROOT = prevScanRoot;
    await fs.rm(sandboxRoot, { recursive: true, force: true });
    await fs.rm(outsideDir, { recursive: true, force: true });
  });

  it('accepts safe chained git and npm commands', () => {
    const steps = parseAndValidateSafeCommand('git status -sb && npm run build && npm test');
    assert.equal(steps.length, 3);
    assert.equal(steps[0].bin, 'git');
    assert.deepEqual(steps[0].args, ['status', '-sb']);
    assert.equal(steps[1].bin, 'npm');
    assert.deepEqual(steps[1].args, ['run', 'build']);
    assert.equal(steps[2].bin, 'npm');
    assert.deepEqual(steps[2].args, ['test']);
  });

  it('blocks shell metacharacters, pipes, redirections, and command substitution', () => {
    assert.throws(() => parseAndValidateSafeCommand('git status | cat'));
    assert.throws(() => parseAndValidateSafeCommand('npm test; rm -rf /'));
    assert.throws(() => parseAndValidateSafeCommand('git status > out.txt'));
    assert.throws(() => parseAndValidateSafeCommand('git commit -m "$(whoami)"'));
    assert.throws(() => parseAndValidateSafeCommand('git status `id`'));
  });

  it('blocks non-allowlisted binaries and dangerous git/node flags', () => {
    assert.throws(() => parseAndValidateSafeCommand('bash -c "echo hi"'));
    assert.throws(() => parseAndValidateSafeCommand('rm -rf dist'));
    assert.throws(() => parseAndValidateSafeCommand('curl https://example.com'));
    assert.throws(() => parseAndValidateSafeCommand('git -c core.sshCommand=evil fetch'));
    assert.throws(() => parseAndValidateSafeCommand('node -e "process.exit(1)"'));
    assert.throws(() => parseAndValidateSafeCommand('npm publish'));
  });

  it('enforces directory confinement, blocks system roots and Hub DATA_DIR', async () => {
    const resolved = await resolveSafeLocalDirectory(insideProj);
    assert.equal(resolved, await fs.realpath(insideProj));

    await assert.rejects(() => resolveSafeLocalDirectory(outsideDir));
    await assert.rejects(() => resolveSafeLocalDirectory('/etc'));
    await assert.rejects(() => resolveSafeLocalDirectory('/'));
    await assert.rejects(() => resolveSafeLocalDirectory(DATA_DIR));
  });
});
