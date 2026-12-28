import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from './config.ts';

const execFileAsync = promisify(execFile);

const MAX_OUTPUT_CHARS = 48_000;
const GIT_TIMEOUT_MS = 15_000;
const CMD_TIMEOUT_MS = 60_000;
const MAX_CHAINED_STEPS = 5;

const ALLOWED_BINARIES = new Set([
  'git',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'bun',
  'cargo',
  'node',
  'docker',
]);

const ALLOWED_PM_SUBCOMMANDS = new Set([
  'install',
  'i',
  'ci',
  'run',
  'test',
  't',
  'build',
  'outdated',
  'audit',
  'update',
  'up',
  'ls',
  'list',
  'info',
  'version',
  '--version',
  '-v',
  'cache',
  'prune',
  'dedupe',
  'check',
  'typecheck',
  'lint',
  'dev',
  'start',
]);

const BLOCKED_GIT_FLAGS = new Set([
  '-c',
  '--config-env',
  '--upload-pack',
  '--receive-pack',
  '--exec',
  '--exec-path',
  '--git-dir',
  '--work-tree',
]);

const BLOCKED_NODE_FLAGS = new Set(['-e', '--eval', '-p', '--print', '--input-type', '-r', '--require']);

const BLOCKED_SYSTEM_ROOTS = new Set([
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib64',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/sys',
  '/usr',
  '/var',
]);

export interface LocalGitCommitInfo {
  hash: string;
  subject: string;
  date: string;
}

export interface LocalGitStatus {
  isGitRepo: boolean;
  resolvedPath: string;
  branch?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  dirtyCount: number;
  modifiedFiles: string[];
  lastCommit?: LocalGitCommitInfo;
  checkedAt: string;
  error?: string;
}

export interface LocalCommandResult {
  ok: boolean;
  command: string;
  resolvedPath: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  truncated?: boolean;
  fallbackCommand?: string;
}

export interface LocalGitActionResult extends LocalCommandResult {
  action: 'status' | 'fetch' | 'pull';
  gitStatus?: LocalGitStatus;
}

export interface LocalOpenResult {
  ok: boolean;
  target: 'vscode' | 'terminal' | 'folder';
  resolvedPath: string;
  message: string;
  fallbackCommand?: string;
}

export interface ParsedCommandStep {
  bin: string;
  args: string[];
  display: string;
}

function expandHomeDir(rawInput: string): string {
  const trimmed = rawInput.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return '';
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

function buildSanitizedChildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  const blockedKeyRe = /(PASSWORD|SECRET|TOKEN|PRIVATE_KEY|API_KEY|AUTH|COOKIE|VAULT)/i;
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v !== 'string') continue;
    if (blockedKeyRe.test(k)) continue;
    env[k] = v;
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.CI = 'true';
  return env;
}

function scrubOutputSecrets(text: string): string {
  return text
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED_TOKEN]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]');
}

function truncateText(text: string, maxChars = MAX_OUTPUT_CHARS): { text: string; truncated: boolean } {
  const clean = scrubOutputSecrets(text);
  if (clean.length <= maxChars) return { text: clean, truncated: false };
  return {
    text: `${clean.slice(0, maxChars)}\n… [sortie tronquée à ${maxChars} caractères]`,
    truncated: true,
  };
}

export async function resolveSafeLocalDirectory(rawPath: string): Promise<string> {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Aucun chemin local renseigné pour ce projet.');
  }
  if (rawPath.includes('\0')) {
    throw new Error('Chemin local invalide.');
  }

  const expanded = expandHomeDir(rawPath);
  const resolved = path.resolve(expanded);

  // Block root & OS system directories
  const normalizedLower = resolved.replace(/\\/g, '/').toLowerCase();
  if (
    BLOCKED_SYSTEM_ROOTS.has(normalizedLower) ||
    /^[a-z]:\/?$/.test(normalizedLower) ||
    normalizedLower.startsWith('c:/windows') ||
    normalizedLower.startsWith('c:/program files')
  ) {
    throw new Error('Ce dossier système ne peut pas être utilisé comme répertoire projet.');
  }

  // Block Hub internal data directory
  const resolvedDataDir = path.resolve(DATA_DIR);
  if (resolved === resolvedDataDir || resolved.startsWith(resolvedDataDir + path.sep)) {
    throw new Error('Le dossier interne de données du Hub est protégé.');
  }

  let realPath: string;
  try {
    realPath = await fs.realpath(resolved);
    const st = await fs.stat(realPath);
    if (!st.isDirectory()) {
      throw new Error(`Le chemin n’est pas un dossier : ${resolved}`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('n’est pas un dossier')) throw err;
    throw new Error(
      `Dossier local introuvable sur cette machine : ${resolved}`
    );
  }

  if (realPath === resolvedDataDir || realPath.startsWith(resolvedDataDir + path.sep)) {
    throw new Error('Le dossier interne de données du Hub est protégé.');
  }

  // Respect optional HUB_LOCAL_SCAN_ROOT workspace confinement when configured
  const allowedBaseRaw = process.env.HUB_LOCAL_SCAN_ROOT?.trim();
  if (allowedBaseRaw) {
    const allowedBase = await fs.realpath(path.resolve(expandHomeDir(allowedBaseRaw))).catch(() =>
      path.resolve(expandHomeDir(allowedBaseRaw))
    );
    if (realPath !== allowedBase && !realPath.startsWith(allowedBase + path.sep)) {
      throw new Error('Ce dossier est en dehors du répertoire autorisé (HUB_LOCAL_SCAN_ROOT).');
    }
  }

  return realPath;
}

/**
 * Tokenizes a single shell-free command segment (supports single/double quotes)
 * and rejects dangerous shell metacharacters.
 */
function tokenizeSingleSegment(segment: string): string[] {
  const forbiddenRe = /[|;<>`$()\\\r\n\0]/;
  if (forbiddenRe.test(segment)) {
    throw new Error(
      'Caractères shell non autorisés (|, ;, >, <, $, backticks). Utilise une commande simple ou un enchaînement &&.'
    );
  }

  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    if (ch === '&') {
      throw new Error('Opérateur & isolé non autorisé.');
    }

    current += ch;
  }

  if (quote) {
    throw new Error('Guillemet non fermé dans la commande.');
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Parses and validates a command string against the strict binary & flag allowlist.
 * Supports chaining up to 5 safe commands via `&&`.
 */
export function parseAndValidateSafeCommand(rawCommand: string): ParsedCommandStep[] {
  if (typeof rawCommand !== 'string' || !rawCommand.trim()) {
    throw new Error('Commande vide.');
  }
  if (rawCommand.length > 400) {
    throw new Error('Commande trop longue (400 caractères max).');
  }

  const segments = rawCommand
    .split('&&')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    throw new Error('Commande vide.');
  }
  if (segments.length > MAX_CHAINED_STEPS) {
    throw new Error(`Maximum ${MAX_CHAINED_STEPS} étapes chaînées avec &&.`);
  }

  const steps: ParsedCommandStep[] = [];

  for (const seg of segments) {
    const tokens = tokenizeSingleSegment(seg);
    if (tokens.length === 0) continue;

    const bin = tokens[0].toLowerCase();
    const args = tokens.slice(1);

    if (!ALLOWED_BINARIES.has(bin)) {
      throw new Error(
        `Exécutable "${tokens[0]}" non autorisé en exécution directe (autorisés : ${Array.from(ALLOWED_BINARIES).join(', ')}). Utilise Copier pour le lancer dans ton terminal.`
      );
    }

    if (bin === 'git') {
      for (const a of args) {
        const lower = a.toLowerCase();
        if (
          BLOCKED_GIT_FLAGS.has(lower) ||
          lower.startsWith('--upload-pack=') ||
          lower.startsWith('--receive-pack=') ||
          lower.startsWith('--exec=') ||
          lower.startsWith('--git-dir=') ||
          lower.startsWith('--work-tree=')
        ) {
          throw new Error(`Option git "${a}" bloquée par sécurité.`);
        }
      }
    }

    if (bin === 'node') {
      for (const a of args) {
        const lower = a.toLowerCase();
        if (BLOCKED_NODE_FLAGS.has(lower) || lower.startsWith('--eval=') || lower.startsWith('--require=')) {
          throw new Error(`Option node "${a}" bloquée par sécurité.`);
        }
      }
    }

    if (bin === 'npm' || bin === 'pnpm' || bin === 'yarn' || bin === 'bun') {
      const sub = (args[0] ?? '').toLowerCase();
      if (!sub || !ALLOWED_PM_SUBCOMMANDS.has(sub)) {
        throw new Error(
          `Sous-commande "${bin} ${sub || '(vide)'}" non autorisée en exécution directe.`
        );
      }
    }

    steps.push({
      bin,
      args,
      display: [bin, ...args].join(' '),
    });
  }

  if (steps.length === 0) {
    throw new Error('Aucune commande valide détectée.');
  }

  return steps;
}

async function execSingleBinary(
  bin: string,
  args: string[],
  cwd: string,
  timeoutMs: number
): Promise<{ ok: boolean; stdout: string; stderr: string; exitCode: number; durationMs: number }> {
  const started = Date.now();
  const executable =
    process.platform === 'win32' && ['npm', 'npx', 'pnpm', 'yarn'].includes(bin)
      ? `${bin}.cmd`
      : bin;

  try {
    const { stdout, stderr } = await execFileAsync(executable, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: buildSanitizedChildEnv(),
    });
    return {
      ok: true,
      stdout: stdout ?? '',
      stderr: stderr ?? '',
      exitCode: 0,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
    };
    const exitCode = typeof e.code === 'number' ? e.code : 1;
    const fallbackErr =
      e.code === 'ENOENT'
        ? `Binaire "${bin}" introuvable dans le PATH de cette machine.`
        : e.killed
          ? `Commande interrompue après le délai maximal (${Math.round(timeoutMs / 1000)} s).`
          : e.message || 'Erreur d’exécution.';
    return {
      ok: false,
      stdout: typeof e.stdout === 'string' ? e.stdout : '',
      stderr:
        typeof e.stderr === 'string' && e.stderr.trim()
          ? e.stderr
          : fallbackErr,
      exitCode,
      durationMs: Date.now() - started,
    };
  }
}

export async function getLocalGitStatus(rawPath: string): Promise<LocalGitStatus> {
  const resolvedPath = await resolveSafeLocalDirectory(rawPath);
  const checkedAt = new Date().toISOString();

  const statusRun = await execSingleBinary(
    'git',
    ['status', '--porcelain=v2', '--branch'],
    resolvedPath,
    GIT_TIMEOUT_MS
  );

  if (!statusRun.ok) {
    const notRepo = /not a git repository/i.test(statusRun.stderr);
    return {
      isGitRepo: false,
      resolvedPath,
      ahead: 0,
      behind: 0,
      dirtyCount: 0,
      modifiedFiles: [],
      checkedAt,
      error: notRepo ? 'Ce dossier n’est pas un dépôt Git.' : statusRun.stderr.trim(),
    };
  }

  let branch: string | undefined;
  let upstream: string | undefined;
  let ahead = 0;
  let behind = 0;
  const modifiedFiles: string[] = [];

  for (const rawLine of statusRun.stdout.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (line.startsWith('# branch.head ')) {
      const val = line.slice('# branch.head '.length).trim();
      if (val && val !== '(detached)') branch = val;
    } else if (line.startsWith('# branch.upstream ')) {
      upstream = line.slice('# branch.upstream '.length).trim();
    } else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+)\s+-(\d+)/.exec(line);
      if (m) {
        ahead = Number.parseInt(m[1], 10) || 0;
        behind = Number.parseInt(m[2], 10) || 0;
      }
    } else if (!line.startsWith('#')) {
      // Porcelain v2 changed/untracked entry
      const parts = line.split(' ');
      const fileLabel = parts[parts.length - 1] || line;
      modifiedFiles.push(fileLabel);
    }
  }

  const logRun = await execSingleBinary(
    'git',
    ['log', '-1', '--format=%h|%s|%cI'],
    resolvedPath,
    GIT_TIMEOUT_MS
  );

  let lastCommit: LocalGitCommitInfo | undefined;
  if (logRun.ok && logRun.stdout.trim()) {
    const [hash, subject, date] = logRun.stdout.trim().split('|');
    if (hash) {
      lastCommit = {
        hash,
        subject: subject ?? '',
        date: date ?? '',
      };
    }
  }

  return {
    isGitRepo: true,
    resolvedPath,
    branch,
    upstream,
    ahead,
    behind,
    dirtyCount: modifiedFiles.length,
    modifiedFiles: modifiedFiles.slice(0, 20),
    lastCommit,
    checkedAt,
  };
}

export async function runLocalGitAction(
  rawPath: string,
  action: 'status' | 'fetch' | 'pull'
): Promise<LocalGitActionResult> {
  const resolvedPath = await resolveSafeLocalDirectory(rawPath);

  const argMap: Record<'status' | 'fetch' | 'pull', string[]> = {
    status: ['status', '--short', '--branch'],
    fetch: ['fetch', '--all', '--prune'],
    pull: ['pull', '--ff-only'],
  };

  const args = argMap[action];
  const command = `git ${args.join(' ')}`;
  const run = await execSingleBinary('git', args, resolvedPath, CMD_TIMEOUT_MS);
  const gitStatus = await getLocalGitStatus(resolvedPath).catch(() => undefined);

  const outTrunc = truncateText(run.stdout);
  const errTrunc = truncateText(run.stderr);

  return {
    ok: run.ok,
    action,
    command,
    resolvedPath,
    stdout: outTrunc.text,
    stderr: errTrunc.text,
    exitCode: run.exitCode,
    durationMs: run.durationMs,
    truncated: outTrunc.truncated || errTrunc.truncated,
    gitStatus,
  };
}

export async function runSafeLocalCommand(
  rawPath: string,
  rawCommand: string
): Promise<LocalCommandResult> {
  const steps = parseAndValidateSafeCommand(rawCommand);
  const resolvedPath = await resolveSafeLocalDirectory(rawPath);

  const started = Date.now();
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  let lastExit = 0;
  let allOk = true;

  for (const step of steps) {
    if (steps.length > 1) {
      stdoutChunks.push(`$ ${step.display}`);
    }
    const res = await execSingleBinary(step.bin, step.args, resolvedPath, CMD_TIMEOUT_MS);
    if (res.stdout.trim()) stdoutChunks.push(res.stdout.trimEnd());
    if (res.stderr.trim()) stderrChunks.push(res.stderr.trimEnd());
    lastExit = res.exitCode;
    if (!res.ok) {
      allOk = false;
      break;
    }
  }

  const outTrunc = truncateText(stdoutChunks.join('\n'));
  const errTrunc = truncateText(stderrChunks.join('\n'));

  return {
    ok: allOk,
    command: steps.map((s) => s.display).join(' && '),
    resolvedPath,
    stdout: outTrunc.text,
    stderr: errTrunc.text,
    exitCode: lastExit,
    durationMs: Date.now() - started,
    truncated: outTrunc.truncated || errTrunc.truncated,
  };
}

function buildFallbackOpenCommand(target: 'vscode' | 'terminal' | 'folder', resolvedPath: string): string {
  const quoted = JSON.stringify(resolvedPath);
  if (target === 'vscode') return `code ${quoted}`;
  if (target === 'folder') {
    if (process.platform === 'darwin') return `open ${quoted}`;
    if (process.platform === 'win32') return `explorer ${quoted}`;
    return `xdg-open ${quoted}`;
  }
  return `cd ${quoted}`;
}

export async function openLocalProjectTool(
  rawPath: string,
  target: 'vscode' | 'terminal' | 'folder'
): Promise<LocalOpenResult> {
  const resolvedPath = await resolveSafeLocalDirectory(rawPath);
  const fallbackCommand = buildFallbackOpenCommand(target, resolvedPath);

  // Headless Linux containers / remote cloud servers cannot spawn GUI windows
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    return {
      ok: false,
      target,
      resolvedPath,
      fallbackCommand,
      message:
        'Serveur sans interface graphique (environnement distant/conteneur). Copie la commande ci-dessous sur ton PC local.',
    };
  }

  let bin: string;
  let args: string[];

  if (target === 'vscode') {
    bin = process.platform === 'win32' ? 'code.cmd' : 'code';
    args = [resolvedPath];
  } else if (target === 'folder') {
    if (process.platform === 'darwin') {
      bin = 'open';
      args = [resolvedPath];
    } else if (process.platform === 'win32') {
      bin = 'explorer';
      args = [resolvedPath];
    } else {
      bin = 'xdg-open';
      args = [resolvedPath];
    }
  } else {
    if (process.platform === 'darwin') {
      bin = 'open';
      args = ['-a', 'Terminal', resolvedPath];
    } else if (process.platform === 'win32') {
      bin = 'wt';
      args = ['-d', resolvedPath];
    } else {
      bin = 'x-terminal-emulator';
      args = ['--working-directory', resolvedPath];
    }
  }

  return new Promise<LocalOpenResult>((resolve) => {
    try {
      const child = spawn(bin, args, {
        cwd: resolvedPath,
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: false,
        env: buildSanitizedChildEnv(),
      });

      let settled = false;
      child.once('error', () => {
        if (settled) return;
        settled = true;
        resolve({
          ok: false,
          target,
          resolvedPath,
          fallbackCommand,
          message: `Impossible de lancer "${bin}" automatiquement sur cette machine. Copie la commande ci-dessous.`,
        });
      });

      // If no immediate spawn error occurs within 250ms, consider launched
      setTimeout(() => {
        if (settled) return;
        settled = true;
        child.unref();
        resolve({
          ok: true,
          target,
          resolvedPath,
          message:
            target === 'vscode'
              ? `Ouvert dans VS Code : ${resolvedPath}`
              : target === 'terminal'
                ? `Terminal système ouvert dans : ${resolvedPath}`
                : `Dossier ouvert : ${resolvedPath}`,
        });
      }, 250);
    } catch {
      resolve({
        ok: false,
        target,
        resolvedPath,
        fallbackCommand,
        message: 'Ouverture native indisponible sur cet environnement.',
      });
    }
  });
}
