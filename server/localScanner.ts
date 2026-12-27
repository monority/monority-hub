import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './config.ts';

// Skip heavy & non-manifest directories BEFORE entering them so scans finish in a few milliseconds
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'target',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.vite',
  '.cache',
  'coverage',
  'out',
  '.turbo',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  '.vscode',
  '.idea',
  '.github',
  '.husky',
  'src',
  'public',
  'assets',
  'docs',
  'licenses',
  'test',
  'tests',
  '__tests__',
  'e2e',
  'scripts',
  'stories',
  'storybook-static',
  'android',
  'ios',
  'tmp',
  'temp',
  'logs',
  'data',
]);

// Subdirectories inside a project that commonly hold nested manifests (monorepos & Tauri apps)
const MONOREPO_CONTAINER_DIRS = new Set(['apps', 'packages', 'services', 'crates', 'src-tauri']);

const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES_PER_PROJECT = 30;
const MAX_WORKSPACE_PROJECTS = 40;

export interface RawScannedManifestFile {
  path: string;
  content: string;
}

export interface ServerScannedProject {
  folderName: string;
  resolvedPath: string;
  files: RawScannedManifestFile[];
  skippedCount: number;
  gitRemoteRepo?: string;
  gitBranch?: string;
}

export interface ServerLocalScanPayload {
  mode: 'single' | 'workspace';
  resolvedPath: string;
  rootFolderName: string;
  durationMs: number;
  /** Backwards-compatible flat list (populated for single-project scans) */
  files: RawScannedManifestFile[];
  skippedCount: number;
  /** Always populated: 1 item for single project, N items for a parent projects workspace */
  projects: ServerScannedProject[];
}

function isAllowedManifestOrEnv(fileName: string): boolean {
  if (fileName === 'package.json' || fileName === 'Cargo.toml') return true;
  if (!fileName.startsWith('.env') && !fileName.startsWith('.ENV')) return false;
  const lower = fileName.toLowerCase();
  return (
    lower === '.env' ||
    lower === '.env.local' ||
    lower === '.env.example' ||
    lower === '.env.sample' ||
    lower === '.env.template' ||
    lower.startsWith('.env.dev') ||
    lower.startsWith('.env.development') ||
    lower.startsWith('.env.staging') ||
    lower.startsWith('.env.preview') ||
    lower.startsWith('.env.prod') ||
    lower.startsWith('.env.production')
  );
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

export async function detectLocalWorkspaceSuggestions(): Promise<{
  platform: string;
  homeDir: string;
  suggestedDirs: string[];
}> {
  const homeDir = os.homedir();
  const candidates = [
    path.join(homeDir, 'Desktop', 'Dev', 'projects'),
    path.join(homeDir, 'Desktop', 'Dev'),
    path.join(homeDir, 'Desktop', 'projects'),
    path.join(homeDir, 'Projects'),
    path.join(homeDir, 'projects'),
    path.join(homeDir, 'Dev', 'projects'),
    path.join(homeDir, 'Dev'),
    path.join(homeDir, 'dev'),
    path.join(homeDir, 'Documents', 'Projects'),
    path.join(homeDir, 'code'),
  ];

  const checks = await Promise.all(
    candidates.map(async (dir) => {
      try {
        const st = await fs.stat(dir);
        return st.isDirectory() ? dir : null;
      } catch {
        return null;
      }
    })
  );

  const unique = Array.from(new Set(checks.filter((d): d is string => d !== null)));
  return {
    platform: process.platform,
    homeDir,
    suggestedDirs: unique.slice(0, 5),
  };
}

async function readManifestFileSafe(
  fullPath: string,
  relPath: string
): Promise<RawScannedManifestFile | null> {
  try {
    const st = await fs.lstat(fullPath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_FILE_BYTES) return null;
    const content = await fs.readFile(fullPath, 'utf8');
    return { path: relPath, content };
  } catch {
    return null;
  }
}

const MAX_GIT_META_BYTES = 64 * 1024;
const GITHUB_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * Extracts a clean GitHub "owner/repo" slug from a git remote URL (HTTPS, SSH, git+https).
 * Intentionally strips any embedded credentials/tokens before returning.
 */
export function extractGitHubSlugFromRemoteUrl(rawUrl: string): string | undefined {
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;

  // Match github.com[:/]owner/repo(.git)? while ignoring any userinfo@ prefix
  const match = /github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(
    trimmed
  );
  if (!match) return undefined;
  const slug = match[1].replace(/\.git$/i, '');
  return GITHUB_SLUG_RE.test(slug) ? slug : undefined;
}

/**
 * Parses `.git/config` text locally and returns ONLY the sanitized GitHub "owner/repo" slug.
 * Prefers `[remote "origin"]`, falls back to the first GitHub remote found.
 */
export function parseGitConfigForGitHubRepo(rawConfig: string): string | undefined {
  const lines = rawConfig.replace(/\r\n/g, '\n').split('\n');
  let currentRemote: string | null = null;
  let originRepo: string | undefined;
  let fallbackRepo: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;

    const sectionMatch = /^\[remote\s+"([^"]+)"\]$/i.exec(line);
    if (sectionMatch) {
      currentRemote = sectionMatch[1];
      continue;
    }
    if (line.startsWith('[')) {
      currentRemote = null;
      continue;
    }

    if (!currentRemote) continue;
    const urlMatch = /^url\s*=\s*(.+)$/i.exec(line);
    if (!urlMatch) continue;

    const slug = extractGitHubSlugFromRemoteUrl(urlMatch[1]);
    if (!slug) continue;
    if (currentRemote.toLowerCase() === 'origin') {
      originRepo = slug;
      break;
    }
    if (!fallbackRepo) fallbackRepo = slug;
  }

  return originRepo ?? fallbackRepo;
}

async function readSafeTextSmall(fullPath: string): Promise<string | null> {
  try {
    const st = await fs.lstat(fullPath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_GIT_META_BYTES) return null;
    return await fs.readFile(fullPath, 'utf8');
  } catch {
    return null;
  }
}

async function extractGitInfoFromDir(
  projectDir: string
): Promise<{ gitRemoteRepo?: string; gitBranch?: string }> {
  const gitEntry = path.join(projectDir, '.git');
  let gitDir = gitEntry;
  try {
    const st = await fs.lstat(gitEntry);
    if (st.isSymbolicLink()) return {};
    if (st.isFile() && st.size <= 1024) {
      // Git worktree or submodule pointer: "gitdir: <path>"
      const pointer = await fs.readFile(gitEntry, 'utf8');
      const m = /^gitdir:\s*(.+)$/im.exec(pointer);
      if (!m) return {};
      gitDir = path.resolve(projectDir, m[1].trim());
    } else if (!st.isDirectory()) {
      return {};
    }
  } catch {
    return {};
  }

  const [configText, headText] = await Promise.all([
    readSafeTextSmall(path.join(gitDir, 'config')),
    readSafeTextSmall(path.join(gitDir, 'HEAD')),
  ]);

  const gitRemoteRepo = configText ? parseGitConfigForGitHubRepo(configText) : undefined;
  let gitBranch: string | undefined;
  if (headText) {
    const refMatch = /^ref:\s*refs\/heads\/(.+)$/im.exec(headText.trim());
    if (refMatch) {
      gitBranch = refMatch[1].trim().slice(0, 80);
    }
  }

  return { gitRemoteRepo, gitBranch };
}

/**
 * Ultra-fast shallow scan of ONE project directory:
 * - Reads root manifests & .env* in parallel
 * - Only peeks into src-tauri / apps/* / packages/* / services/* / crates/* (never walks src/ or node_modules/)
 */
async function scanSingleProjectDir(
  projectDir: string,
  folderName: string
): Promise<ServerScannedProject> {
  const files: RawScannedManifestFile[] = [];
  let skippedCount = 0;

  let rootEntries;
  try {
    rootEntries = await fs.readdir(projectDir, { withFileTypes: true });
  } catch {
    return { folderName, resolvedPath: projectDir, files, skippedCount };
  }

  const readTasks: Array<Promise<RawScannedManifestFile | null>> = [];
  const subDirsToInspect: Array<{ dirPath: string; prefix: string; isContainer: boolean }> = [];

  for (const entry of rootEntries) {
    if (entry.isSymbolicLink()) {
      skippedCount += 1;
      continue;
    }

    if (entry.isFile()) {
      if (isAllowedManifestOrEnv(entry.name)) {
        readTasks.push(
          readManifestFileSafe(
            path.join(projectDir, entry.name),
            `${folderName}/${entry.name}`
          )
        );
      } else {
        skippedCount += 1;
      }
      continue;
    }

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) {
        skippedCount += 1;
        continue;
      }
      if (MONOREPO_CONTAINER_DIRS.has(entry.name)) {
        subDirsToInspect.push({
          dirPath: path.join(projectDir, entry.name),
          prefix: `${folderName}/${entry.name}`,
          isContainer: entry.name !== 'src-tauri',
        });
      }
    }
  }

  // Inspect monorepo containers (apps/*, packages/*, src-tauri) in parallel
  const nestedTasks = subDirsToInspect.map(async ({ dirPath, prefix, isContainer }) => {
    let entries;
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      return [] as RawScannedManifestFile[];
    }

    const nestedReads: Array<Promise<RawScannedManifestFile | null>> = [];

    for (const child of entries) {
      if (child.isSymbolicLink()) continue;

      if (child.isFile() && isAllowedManifestOrEnv(child.name)) {
        nestedReads.push(
          readManifestFileSafe(path.join(dirPath, child.name), `${prefix}/${child.name}`)
        );
      } else if (isContainer && child.isDirectory() && !IGNORED_DIRS.has(child.name)) {
        const pkgDir = path.join(dirPath, child.name);
        nestedReads.push(
          (async () => {
            try {
              const inner = await fs.readdir(pkgDir, { withFileTypes: true });
              const found = await Promise.all(
                inner
                  .filter((e) => e.isFile() && !e.isSymbolicLink() && isAllowedManifestOrEnv(e.name))
                  .slice(0, 6)
                  .map((e) =>
                    readManifestFileSafe(
                      path.join(pkgDir, e.name),
                      `${prefix}/${child.name}/${e.name}`
                    )
                  )
              );
              return found.find((x): x is RawScannedManifestFile => x !== null) ?? null;
            } catch {
              return null;
            }
          })()
        );
      }
    }

    const resolved = await Promise.all(nestedReads);
    return resolved.filter((x): x is RawScannedManifestFile => x !== null);
  });

  const [rootFiles, nestedGroups, gitInfo] = await Promise.all([
    Promise.all(readTasks),
    Promise.all(nestedTasks),
    extractGitInfoFromDir(projectDir),
  ]);

  for (const f of rootFiles) {
    if (f && files.length < MAX_FILES_PER_PROJECT) files.push(f);
  }
  for (const group of nestedGroups) {
    for (const f of group) {
      if (files.length < MAX_FILES_PER_PROJECT) files.push(f);
    }
  }

  return {
    folderName,
    resolvedPath: projectDir,
    files,
    skippedCount,
    gitRemoteRepo: gitInfo.gitRemoteRepo,
    gitBranch: gitInfo.gitBranch,
  };
}

function isPathInside(candidate: string, baseDir: string): boolean {
  const normCandidate = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const normBase = process.platform === 'win32' ? baseDir.toLowerCase() : baseDir;
  const trimmedBase = normBase.endsWith(path.sep) ? normBase.slice(0, -1) : normBase;
  return normCandidate === trimmedBase || normCandidate.startsWith(trimmedBase + path.sep);
}

export async function scanLocalDirectoryOnServer(
  rawFolderPath: string
): Promise<ServerLocalScanPayload> {
  const startedAt = performance.now();
  const expanded = expandHomeDir(rawFolderPath);
  if (!expanded) {
    throw new Error('Renseigne un chemin de dossier local (ex. C:\\Users\\...\\projects).');
  }

  const candidatePath = path.resolve(expanded);
  let resolvedPath: string;
  try {
    resolvedPath = await fs.realpath(candidatePath);
  } catch {
    throw new Error(`Dossier introuvable sur cette machine : ${candidatePath}`);
  }

  // Enforce filesystem confinement: only allow scanning inside configured root or user home directory
  const allowedBaseRaw = process.env.HUB_LOCAL_SCAN_ROOT?.trim()
    ? path.resolve(expandHomeDir(process.env.HUB_LOCAL_SCAN_ROOT))
    : os.homedir();
  const allowedBase = await fs.realpath(allowedBaseRaw).catch(() => path.resolve(allowedBaseRaw));
  if (!isPathInside(resolvedPath, allowedBase)) {
    throw new Error(
      `Accès restreint : le scan local est limité à ton dossier utilisateur (${allowedBase}).`
    );
  }

  // Never allow scanning the hub's own vault data directory
  const realDataDir = await fs.realpath(DATA_DIR).catch(() => path.resolve(DATA_DIR));
  if (isPathInside(resolvedPath, realDataDir)) {
    throw new Error('Le dossier interne du coffre Monority Hub ne peut pas être scanné.');
  }

  let rootStat;
  try {
    rootStat = await fs.stat(resolvedPath);
  } catch {
    throw new Error(`Dossier introuvable sur cette machine : ${resolvedPath}`);
  }

  if (!rootStat.isDirectory()) {
    throw new Error(`Ce chemin n’est pas un dossier : ${resolvedPath}`);
  }

  const rootFolderName = path.basename(resolvedPath) || resolvedPath;

  let topEntries;
  try {
    topEntries = await fs.readdir(resolvedPath, { withFileTypes: true });
  } catch {
    throw new Error(`Accès refusé au dossier : ${resolvedPath}`);
  }

  // Does this folder ITSELF look like a project (has package.json, Cargo.toml, or .env* at root)?
  const hasRootManifest = topEntries.some(
    (e) => e.isFile() && !e.isSymbolicLink() && isAllowedManifestOrEnv(e.name)
  );

  if (hasRootManifest) {
    const single = await scanSingleProjectDir(resolvedPath, rootFolderName);
    return {
      mode: 'single',
      resolvedPath,
      rootFolderName,
      durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      files: single.files,
      skippedCount: single.skippedCount,
      projects: single.files.length > 0 ? [single] : [],
    };
  }

  // Otherwise treat it as a parent workspace folder (e.g. C:\Users\monority\Desktop\Dev\projects)
  // and scan all immediate child project folders in parallel!
  const candidateDirs = topEntries
    .filter((e) => e.isDirectory() && !e.isSymbolicLink() && !IGNORED_DIRS.has(e.name) && !e.name.startsWith('.'))
    .slice(0, MAX_WORKSPACE_PROJECTS);

  const scannedChildren = await Promise.all(
    candidateDirs.map((dir) => scanSingleProjectDir(path.join(resolvedPath, dir.name), dir.name))
  );

  const detectedProjects = scannedChildren.filter(
    (p) => p.files.length > 0 || Boolean(p.gitRemoteRepo)
  );
  const totalSkipped = scannedChildren.reduce((acc, p) => acc + p.skippedCount, 0);

  if (detectedProjects.length === 0) {
    const rootGit = await extractGitInfoFromDir(resolvedPath);
    if (rootGit.gitRemoteRepo) {
      const single: ServerScannedProject = {
        folderName: rootFolderName,
        resolvedPath,
        files: [],
        skippedCount: totalSkipped,
        gitRemoteRepo: rootGit.gitRemoteRepo,
        gitBranch: rootGit.gitBranch,
      };
      return {
        mode: 'single',
        resolvedPath,
        rootFolderName,
        durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
        files: [],
        skippedCount: totalSkipped,
        projects: [single],
      };
    }
  }

  return {
    mode: 'workspace',
    resolvedPath,
    rootFolderName,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
    files: detectedProjects.length === 1 ? detectedProjects[0].files : [],
    skippedCount: totalSkipped,
    projects: detectedProjects,
  };
}
