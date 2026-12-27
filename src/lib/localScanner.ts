import type { DependencyCheck, EnvScope, RepoEntry } from '../types';
import { cleanSemverSpec, parseEnvFileContent, parsePackageJsonDeps, type ParsedEnvLine } from './audit';
import { parseGitHubRepo } from './github';

// Skip heavy & non-manifest directories BEFORE entering them
const IGNORED_SEGMENTS = new Set([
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
  'tmp',
  'temp',
  'logs',
  'data',
]);

const MAX_FILE_BYTES = 512 * 1024; // 512 KB cap per scanned manifest

export interface ScannedEnvFile {
  path: string;
  scope: EnvScope;
  isTemplate: boolean;
  vars: ParsedEnvLine[];
}

export interface LocalScanResult {
  rootFolderName: string;
  scannedPath?: string;
  detectedName?: string;
  detectedVersion?: string;
  detectedRepo?: string;
  gitBranch?: string;
  packageJsonFiles: string[];
  cargoTomlFiles: string[];
  dependencies: DependencyCheck[];
  envFiles: ScannedEnvFile[];
  skippedCount: number;
}

function isCandidateFileName(fileName: string): boolean {
  if (fileName === 'package.json' || fileName === 'Cargo.toml') return true;
  if (!fileName.startsWith('.env') && !fileName.startsWith('.ENV')) return false;
  return detectEnvFileInfo(fileName) !== null;
}

function shouldIgnorePath(relativePath: string): boolean {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length > 5) return true;
  // Never ignore the very last segment (the filename itself)
  for (let i = 0; i < parts.length - 1; i++) {
    if (IGNORED_SEGMENTS.has(parts[i])) return true;
  }
  return false;
}

function detectEnvFileInfo(fileName: string): { scope: EnvScope; isTemplate: boolean } | null {
  const lower = fileName.toLowerCase();
  if (lower === '.env.example' || lower === '.env.sample' || lower === '.env.template') {
    return { scope: 'local', isTemplate: true };
  }
  if (lower === '.env' || lower === '.env.local') {
    return { scope: 'local', isTemplate: false };
  }
  if (lower.startsWith('.env.dev') || lower.startsWith('.env.development')) {
    return { scope: 'dev', isTemplate: lower.includes('example') };
  }
  if (lower.startsWith('.env.staging') || lower.startsWith('.env.preview')) {
    return { scope: 'staging', isTemplate: lower.includes('example') };
  }
  if (lower.startsWith('.env.prod') || lower.startsWith('.env.production')) {
    return { scope: 'prod', isTemplate: lower.includes('example') };
  }
  return null;
}

/**
 * Fast-path filter on raw FileList: checks file.name BEFORE allocating objects or splitting paths.
 * Rejects 99.9% of 30,000+ node_modules files in ~1-2 ms without blocking the main thread.
 */
export function filterCandidateFileList(fileList: FileList): Array<{ file: File; path: string }> {
  const candidates: Array<{ file: File; path: string }> = [];
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    if (!file || file.size > MAX_FILE_BYTES) continue;
    if (!isCandidateFileName(file.name)) continue;
    const rawPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (shouldIgnorePath(rawPath)) continue;
    candidates.push({ file, path: rawPath });
  }
  return candidates;
}

export function parseCargoTomlDeps(rawToml: string): {
  name?: string;
  version?: string;
  repository?: string;
  deps: DependencyCheck[];
} {
  const lines = rawToml.replace(/\r\n/g, '\n').split('\n');
  let section = '';
  let pkgName: string | undefined;
  let pkgVersion: string | undefined;
  let pkgRepository: string | undefined;
  const deps: DependencyCheck[] = [];

  for (const rawLine of lines) {
    const withoutComment = rawLine.replace(/#.*$/, '').trim();
    if (!withoutComment) continue;

    const headerMatch = /^\[([^\]]+)\]$/.exec(withoutComment);
    if (headerMatch) {
      section = headerMatch[1].trim();
      continue;
    }

    if (section === 'package') {
      const nameMatch = /^name\s*=\s*"([^"]+)"/.exec(withoutComment);
      if (nameMatch) pkgName = nameMatch[1];
      const verMatch = /^version\s*=\s*"([^"]+)"/.exec(withoutComment);
      if (verMatch) pkgVersion = verMatch[1];
      const repoMatch = /^repository\s*=\s*"([^"]+)"/.exec(withoutComment);
      if (repoMatch) pkgRepository = repoMatch[1];
      continue;
    }

    const isDepSection =
      section === 'dependencies' ||
      section === 'dev-dependencies' ||
      section === 'build-dependencies' ||
      section === 'workspace.dependencies';

    if (!isDepSection) continue;

    const kvMatch = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(withoutComment);
    if (!kvMatch) continue;
    const crateName = kvMatch[1];
    const rhs = kvMatch[2].trim();

    let versionSpec = '';
    const simpleStr = /^"([^"]+)"$/.exec(rhs);
    if (simpleStr) {
      versionSpec = simpleStr[1];
    } else {
      const tableVer = /version\s*=\s*"([^"]+)"/.exec(rhs);
      if (tableVer) versionSpec = tableVer[1];
    }

    if (!versionSpec) continue;

    deps.push({
      name: crateName,
      ecosystem: 'crates.io',
      section: section === 'dependencies' || section === 'workspace.dependencies' ? 'dependencies' : 'devDependencies',
      currentSpec: versionSpec,
      currentClean: cleanSemverSpec(versionSpec),
      updateKind: 'unknown',
    });
  }

  return { name: pkgName, version: pkgVersion, repository: pkgRepository, deps };
}

export function scanRawLocalFiles(
  files: Array<{ path: string; content: string }>,
  meta?: {
    rootFolderName?: string;
    scannedPath?: string;
    skippedCount?: number;
    gitRemoteRepo?: string;
    gitBranch?: string;
  }
): LocalScanResult {
  let rootFolderName = meta?.rootFolderName || '';
  let detectedName: string | undefined;
  let detectedVersion: string | undefined;
  let detectedRepo: string | undefined = meta?.gitRemoteRepo
    ? parseGitHubRepo(meta.gitRemoteRepo) ?? undefined
    : undefined;
  const packageJsonFiles: string[] = [];
  const cargoTomlFiles: string[] = [];
  const envFiles: ScannedEnvFile[] = [];
  const depMap = new Map<string, DependencyCheck>();
  let skippedCount = meta?.skippedCount ?? 0;

  for (const item of files) {
    const cleanPath = item.path.replace(/\\/g, '/').replace(/^\/+/, '');
    const segments = cleanPath.split('/').filter(Boolean);
    if (!rootFolderName && segments.length > 1) {
      rootFolderName = segments[0];
    }

    const fileName = segments[segments.length - 1] || cleanPath;
    const envInfo = detectEnvFileInfo(fileName);
    const isPkgJson = fileName === 'package.json';
    const isCargo = fileName === 'Cargo.toml';

    if ((!isPkgJson && !isCargo && !envInfo) || shouldIgnorePath(cleanPath)) {
      skippedCount += 1;
      continue;
    }

    if (isPkgJson) {
      packageJsonFiles.push(cleanPath);
      const parsed = parsePackageJsonDeps(item.content);
      if (!parsed.error) {
        if (!detectedName && parsed.name && segments.length <= 2) detectedName = parsed.name;
        if (
          (!detectedVersion || detectedVersion === '0.0.0') &&
          parsed.version &&
          segments.length <= 2
        ) {
          detectedVersion = parsed.version;
        }
        if (!detectedRepo && parsed.repository && segments.length <= 2) {
          detectedRepo = parseGitHubRepo(parsed.repository) ?? undefined;
        }
        for (const dep of parsed.deps) {
          const key = `npm:${dep.name}`;
          if (!depMap.has(key)) depMap.set(key, { ...dep, ecosystem: 'npm' });
        }
      }
    } else if (isCargo) {
      cargoTomlFiles.push(cleanPath);
      const parsed = parseCargoTomlDeps(item.content);
      if (!detectedName && parsed.name) detectedName = parsed.name;
      if ((!detectedVersion || detectedVersion === '0.0.0') && parsed.version) {
        detectedVersion = parsed.version;
      }
      if (!detectedRepo && parsed.repository) {
        detectedRepo = parseGitHubRepo(parsed.repository) ?? undefined;
      }
      for (const dep of parsed.deps) {
        const key = `crates.io:${dep.name}`;
        if (!depMap.has(key)) depMap.set(key, dep);
      }
    } else if (envInfo) {
      const vars = parseEnvFileContent(item.content);
      if (vars.length > 0) {
        envFiles.push({
          path: cleanPath,
          scope: envInfo.scope,
          isTemplate: envInfo.isTemplate,
          vars,
        });
      }
    }
  }

  return {
    rootFolderName: rootFolderName || detectedName || 'Projet local',
    scannedPath: meta?.scannedPath,
    detectedName,
    detectedVersion,
    detectedRepo,
    gitBranch: meta?.gitBranch,
    packageJsonFiles,
    cargoTomlFiles,
    dependencies: Array.from(depMap.values()),
    envFiles,
    skippedCount,
  };
}

/**
 * Automatically detects whether browser-selected/dropped files represent ONE project
 * or a parent workspace folder (e.g. projects/monority-hub, projects/gym-empire, ...).
 */
export async function scanLocalFilesAutoGroup(
  files: Array<{ file: File; path: string }>
): Promise<{ mode: 'single' | 'workspace'; results: LocalScanResult[] }> {
  const validItems: Array<{ file: File; cleanPath: string; segments: string[] }> = [];
  let skippedCount = 0;

  for (const item of files) {
    const cleanPath = (item.path || item.file.name).replace(/\\/g, '/').replace(/^\/+/, '');
    const segments = cleanPath.split('/').filter(Boolean);
    const fileName = segments[segments.length - 1] || item.file.name;

    if (!isCandidateFileName(fileName) || shouldIgnorePath(cleanPath) || item.file.size > MAX_FILE_BYTES) {
      skippedCount += 1;
      continue;
    }
    validItems.push({ file: item.file, cleanPath, segments });
  }

  if (validItems.length === 0) {
    return { mode: 'single', results: [] };
  }

  // Check if there is a root-level manifest (depth <= 2, e.g. "my-app/package.json" or "package.json")
  const hasRootManifest = validItems.some(
    (it) =>
      it.segments.length <= 2 &&
      (it.segments[it.segments.length - 1] === 'package.json' ||
        it.segments[it.segments.length - 1] === 'Cargo.toml')
  );

  const readPairs = (
    await Promise.all(
      validItems.map(async (it) => {
        try {
          const content = await it.file.text();
          return { path: it.cleanPath, segments: it.segments, content };
        } catch {
          return null;
        }
      })
    )
  ).filter((x): x is { path: string; segments: string[]; content: string } => x !== null);

  if (hasRootManifest || readPairs.every((p) => p.segments.length <= 2)) {
    const single = scanRawLocalFiles(
      readPairs.map((p) => ({ path: p.path, content: p.content })),
      { skippedCount }
    );
    const hasData =
      single.packageJsonFiles.length > 0 ||
      single.cargoTomlFiles.length > 0 ||
      single.envFiles.length > 0;
    return { mode: 'single', results: hasData ? [single] : [] };
  }

  // Group by second segment (parent workspace: root/project-a/package.json -> group "project-a")
  const groups = new Map<string, Array<{ path: string; content: string }>>();
  for (const item of readPairs) {
    const subProjectName = item.segments.length >= 3 ? item.segments[1] : item.segments[0];
    const relSubPath = item.segments.length >= 3 ? item.segments.slice(1).join('/') : item.path;
    const list = groups.get(subProjectName) ?? [];
    list.push({ path: relSubPath, content: item.content });
    groups.set(subProjectName, list);
  }

  const results: LocalScanResult[] = [];
  for (const [folderName, groupFiles] of groups.entries()) {
    const parsed = scanRawLocalFiles(groupFiles, { rootFolderName: folderName });
    if (
      parsed.packageJsonFiles.length > 0 ||
      parsed.cargoTomlFiles.length > 0 ||
      parsed.envFiles.length > 0
    ) {
      results.push(parsed);
    }
  }

  return {
    mode: results.length > 1 ? 'workspace' : 'single',
    results,
  };
}

function normalizeMatchKey(value?: string): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .replace(/[^a-z0-9]+/g, '');
}

function normalizeFsPath(value?: string): string {
  return (value ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function getPathBaseName(value?: string): string {
  const norm = normalizeFsPath(value);
  if (!norm) return '';
  const parts = norm.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

function tokenizeName(value?: string): string[] {
  const STOPWORDS = new Set([
    'app',
    'web',
    'site',
    'lib',
    'frontend',
    'backend',
    'fullstack',
    'react',
    'vite',
    'next',
    'tauri',
    'node',
    'cli',
    'api',
    'ui',
    'dev',
    'client',
    'server',
    'project',
    'repo',
    'monorepo',
  ]);
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok));
}

function fuzzyNamesMatch(a?: string, b?: string): boolean {
  const keyA = normalizeMatchKey(a);
  const keyB = normalizeMatchKey(b);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;

  // Strip common prefix/suffix tokens like frontend-horloges-react <-> horloge
  const toksA = tokenizeName(a);
  const toksB = tokenizeName(b);
  if (toksA.length === 0 || toksB.length === 0) return false;

  const coreA = toksA.join('');
  const coreB = toksB.join('');
  if (coreA.length >= 4 && coreB.length >= 4) {
    if (coreA === coreB) return true;
    // Allow plural 's' difference (e.g. horloges <-> horloge)
    if (coreA.replace(/s$/, '') === coreB.replace(/s$/, '')) return true;
  }
  return false;
}

/**
 * Automatically finds the best matching Hub project for a scanned folder:
 * 1. Exact GitHub repo slug (from `.git/config` or `package.json` `repository`)
 * 2. Exact `localPath` match
 * 3. Exact `npmPackage`, repo short name, or slug match
 * 4. Normalized alphanumeric match
 * 5. Smart core-token match (ignores prefixes/suffixes like frontend-*-react)
 */
export function matchProjectForScan(
  scan: LocalScanResult,
  projects: RepoEntry[]
): RepoEntry | null {
  // Pass 0: deterministic match via `.git/config` or manifest `repository` GitHub slug
  const detectedSlug = scan.detectedRepo ? parseGitHubRepo(scan.detectedRepo)?.toLowerCase() : null;
  if (detectedSlug) {
    const byGitRemote = projects.find((p) => {
      const repoSlug = parseGitHubRepo(p.repo)?.toLowerCase();
      const relSlug = p.releaseRepo ? parseGitHubRepo(p.releaseRepo)?.toLowerCase() : null;
      return repoSlug === detectedSlug || relSlug === detectedSlug;
    });
    if (byGitRemote) return byGitRemote;
  }

  // Pass 1: exact normalized localPath
  const scannedPathNorm = normalizeFsPath(scan.scannedPath);
  if (scannedPathNorm) {
    const byPath = projects.find((p) => p.localPath && normalizeFsPath(p.localPath) === scannedPathNorm);
    if (byPath) return byPath;
  }

  const folderRaw = (scan.rootFolderName || '').trim().toLowerCase();
  const pkgRaw = (scan.detectedName || '').trim().toLowerCase();
  const folderKey = normalizeMatchKey(scan.rootFolderName);
  const pkgKey = normalizeMatchKey(scan.detectedName);

  // Pass 2: exact npmPackage, repo short name, localPath basename, or slug match
  for (const p of projects) {
    const repoShort = (parseGitHubRepo(p.repo)?.split('/')[1] || p.repo.split('/')[1] || '').toLowerCase();
    const npmPkg = (p.npmPackage || '').toLowerCase();
    const slug = p.slug.toLowerCase();
    const existingBase = getPathBaseName(p.localPath);
    if (
      (pkgRaw && npmPkg && pkgRaw === npmPkg) ||
      (folderRaw && repoShort && folderRaw === repoShort) ||
      (folderRaw && existingBase && folderRaw === existingBase) ||
      (folderRaw && slug && folderRaw === slug) ||
      (pkgRaw && slug && pkgRaw === slug)
    ) {
      return p;
    }
  }

  // Pass 3: normalized alphanumeric match (e.g. "lib-monority-react" / "monority-ui" / "Gym Empire")
  for (const p of projects) {
    const repoShort = parseGitHubRepo(p.repo)?.split('/')[1] || p.repo.split('/')[1];
    const candidates = [
      normalizeMatchKey(repoShort),
      normalizeMatchKey(p.name),
      normalizeMatchKey(p.slug),
      normalizeMatchKey(p.npmPackage),
      normalizeMatchKey(getPathBaseName(p.localPath)),
    ].filter(Boolean);

    if (
      (folderKey && candidates.includes(folderKey)) ||
      (pkgKey && candidates.includes(pkgKey))
    ) {
      return p;
    }
  }

  // Pass 4: core-token match (e.g. "frontend-horloges-react" <-> "horloge")
  for (const p of projects) {
    const repoShort = parseGitHubRepo(p.repo)?.split('/')[1] || p.repo.split('/')[1];
    const targets = [repoShort, p.name, p.slug, p.npmPackage];
    if (
      targets.some(
        (t) =>
          (scan.rootFolderName && fuzzyNamesMatch(scan.rootFolderName, t)) ||
          (scan.detectedName && fuzzyNamesMatch(scan.detectedName, t))
      )
    ) {
      return p;
    }
  }

  return null;
}

/**
 * Finds an existing local-only project (`!p.repo`) that corresponds to a GitHub repository
 * so scanning/adding from GitHub links to the local PC entry instead of creating a duplicate.
 */
export function matchLocalProjectForGitHubRepo(
  repoFullName: string,
  projects: RepoEntry[]
): RepoEntry | null {
  const parsedSlug = parseGitHubRepo(repoFullName);
  if (!parsedSlug) return null;
  const repoShort = parsedSlug.split('/')[1] || parsedSlug;
  const repoKey = normalizeMatchKey(repoShort);

  const localOnly = projects.filter((p) => !p.repo.trim());
  for (const p of localOnly) {
    const base = getPathBaseName(p.localPath);
    const keys = [
      normalizeMatchKey(p.name),
      normalizeMatchKey(p.slug),
      normalizeMatchKey(base),
      normalizeMatchKey(p.npmPackage),
    ].filter(Boolean);
    if (repoKey && keys.includes(repoKey)) return p;
  }

  for (const p of localOnly) {
    const base = getPathBaseName(p.localPath);
    if (
      fuzzyNamesMatch(repoShort, p.name) ||
      fuzzyNamesMatch(repoShort, p.slug) ||
      fuzzyNamesMatch(repoShort, base)
    ) {
      return p;
    }
  }

  return null;
}

/**
 * Detects duplicate pairs currently in the Hub where one entry is local-only (PC)
 * and another is GitHub-only (not yet scanned locally) for the same project.
 */
export function findDuplicateProjectPairs(
  projects: RepoEntry[]
): Array<{ localProject: RepoEntry; githubProject: RepoEntry }> {
  const localOnly = projects.filter((p) => !p.repo.trim() && Boolean(p.localPath || p.localScannedAt));
  const githubOnly = projects.filter((p) => Boolean(p.repo.trim()) && !p.localPath);
  const usedGitHubIds = new Set<string>();
  const pairs: Array<{ localProject: RepoEntry; githubProject: RepoEntry }> = [];

  for (const loc of localOnly) {
    const fakeScan: LocalScanResult = {
      rootFolderName: getPathBaseName(loc.localPath) || loc.slug || loc.name,
      scannedPath: loc.localPath,
      detectedName: loc.name,
      packageJsonFiles: [],
      cargoTomlFiles: [],
      dependencies: [],
      envFiles: [],
      skippedCount: 0,
    };
    const candidates = githubOnly.filter((g) => !usedGitHubIds.has(g.id));
    const match = matchProjectForScan(fakeScan, candidates);
    if (match) {
      usedGitHubIds.add(match.id);
      pairs.push({ localProject: loc, githubProject: match });
    }
  }

  return pairs;
}

export interface DirectoryHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<
    | DirectoryHandleLike
    | {
        kind: 'file';
        name: string;
        getFile: () => Promise<File>;
      }
  >;
}

const MAX_BROWSER_DIRS = 25;
const MAX_BROWSER_FILES = 40;

export function parseMultiProjectSnapshot(rawText: string): LocalScanResult[] | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') || !trimmed.includes('monorityScanV1')) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      monorityScanV1?: boolean;
      projects?: Array<{
        folderName?: string;
        resolvedPath?: string;
        gitRemoteRepo?: string;
        gitBranch?: string;
        files?: Array<{ path: string; content: string }>;
      }>;
    };
    if (!parsed.monorityScanV1 || !Array.isArray(parsed.projects)) return null;

    const results: LocalScanResult[] = [];
    for (const proj of parsed.projects.slice(0, 40)) {
      const projFiles = Array.isArray(proj.files) ? proj.files : [];
      if (projFiles.length === 0 && !proj.gitRemoteRepo) continue;
      const scanned = scanRawLocalFiles(projFiles, {
        rootFolderName: proj.folderName || 'Projet local',
        scannedPath: proj.resolvedPath,
        gitRemoteRepo: proj.gitRemoteRepo,
        gitBranch: proj.gitBranch,
      });
      if (
        scanned.packageJsonFiles.length > 0 ||
        scanned.cargoTomlFiles.length > 0 ||
        scanned.envFiles.length > 0 ||
        Boolean(scanned.detectedRepo)
      ) {
        results.push(scanned);
      }
    }
    return results;
  } catch {
    return null;
  }
}

export async function collectFromDirectoryHandle(
  dirHandle: DirectoryHandleLike,
  prefix = dirHandle.name,
  depth = 0,
  budget = { dirs: 0, files: 0 }
): Promise<Array<{ file: File; path: string }>> {
  if (depth > 2 || budget.dirs >= MAX_BROWSER_DIRS || budget.files >= MAX_BROWSER_FILES) {
    return [];
  }
  budget.dirs += 1;

  const results: Array<{ file: File; path: string }> = [];
  const subDirs: Array<{ handle: DirectoryHandleLike; nextPrefix: string }> = [];

  for await (const handle of dirHandle.values()) {
    if (budget.files >= MAX_BROWSER_FILES) break;
    if (handle.kind === 'directory') {
      if (IGNORED_SEGMENTS.has(handle.name) || handle.name.startsWith('.')) continue;
      if (subDirs.length < MAX_BROWSER_DIRS) {
        subDirs.push({ handle, nextPrefix: `${prefix}/${handle.name}` });
      }
    } else if (handle.kind === 'file') {
      if (!isCandidateFileName(handle.name)) continue;
      try {
        const file = await handle.getFile();
        if (file.size <= MAX_FILE_BYTES) {
          budget.files += 1;
          results.push({ file, path: `${prefix}/${handle.name}` });
        }
      } catch {
        // skip unreadable file
      }
    }
  }

  for (const sub of subDirs) {
    if (budget.dirs >= MAX_BROWSER_DIRS || budget.files >= MAX_BROWSER_FILES) break;
    const nested = await collectFromDirectoryHandle(sub.handle, sub.nextPrefix, depth + 1, budget);
    results.push(...nested);
  }

  return results;
}

interface WebKitEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (success: (f: File) => void, error?: () => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: WebKitEntryLike[]) => void, error?: () => void) => void;
  };
}

async function readEntryRecursively(
  entry: WebKitEntryLike,
  prefix = '',
  depth = 0,
  budget = { dirs: 0, files: 0 }
): Promise<Array<{ file: File; path: string }>> {
  if (budget.files >= MAX_BROWSER_FILES) return [];

  const currentPath = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isDirectory) {
    if (
      depth > 2 ||
      budget.dirs >= MAX_BROWSER_DIRS ||
      IGNORED_SEGMENTS.has(entry.name) ||
      (depth > 0 && entry.name.startsWith('.'))
    ) {
      return [];
    }
    budget.dirs += 1;

    const reader = entry.createReader?.();
    if (!reader) return [];

    const allChildren: WebKitEntryLike[] = [];
    await new Promise<void>((resolve) => {
      let rounds = 0;
      const readBatch = () => {
        rounds += 1;
        if (rounds > 20) {
          resolve();
          return;
        }
        reader.readEntries(
          (batch) => {
            if (batch.length === 0) {
              resolve();
            } else {
              allChildren.push(...batch);
              readBatch();
            }
          },
          () => resolve()
        );
      };
      readBatch();
    });

    const results: Array<{ file: File; path: string }> = [];
    const subDirs: WebKitEntryLike[] = [];

    for (const child of allChildren) {
      if (budget.files >= MAX_BROWSER_FILES) break;
      if (child.isFile && isCandidateFileName(child.name)) {
        const one = await readEntryRecursively(child, currentPath, depth + 1, budget);
        results.push(...one);
      } else if (
        child.isDirectory &&
        !IGNORED_SEGMENTS.has(child.name) &&
        !child.name.startsWith('.')
      ) {
        subDirs.push(child);
      }
    }

    // Sequential bounded traversal avoids memory spikes and tab freezes in Firefox/Zen
    for (const dir of subDirs) {
      if (budget.dirs >= MAX_BROWSER_DIRS || budget.files >= MAX_BROWSER_FILES) break;
      const nested = await readEntryRecursively(dir, currentPath, depth + 1, budget);
      results.push(...nested);
    }

    return results;
  }

  if (entry.isFile && entry.file && isCandidateFileName(entry.name)) {
    const file = await new Promise<File | null>((resolve) => {
      entry.file?.(
        (f) => resolve(f),
        () => resolve(null)
      );
    });
    if (file && file.size <= MAX_FILE_BYTES) {
      budget.files += 1;
      return [{ file, path: currentPath }];
    }
  }

  return [];
}

export async function collectDroppedFiles(
  dataTransfer: DataTransfer
): Promise<Array<{ file: File; path: string }>> {
  const fallbackFiles = filterCandidateFileList(dataTransfer.files);

  const items = Array.from(dataTransfer.items ?? []);
  const entries: WebKitEntryLike[] = [];
  for (const item of items) {
    const fn = (item as unknown as { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry;
    if (typeof fn === 'function') {
      try {
        const raw = fn.call(item) as WebKitEntryLike | null;
        if (raw) entries.push(raw);
      } catch {
        // ignore unsupported entry API
      }
    }
  }

  if (entries.length > 0) {
    const budget = { dirs: 0, files: 0 };
    const collected: Array<{ file: File; path: string }> = [];
    for (const entry of entries) {
      if (budget.files >= MAX_BROWSER_FILES) break;
      const chunk = await readEntryRecursively(entry, '', 0, budget);
      collected.push(...chunk);
    }
    if (collected.length > 0) return collected;
  }

  return fallbackFiles;
}
