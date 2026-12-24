import type { DependencyCheck, EnvScope } from '../types';
import { cleanSemverSpec, parseEnvFileContent, parsePackageJsonDeps, type ParsedEnvLine } from './audit';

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
  detectedName?: string;
  detectedVersion?: string;
  packageJsonFiles: string[];
  cargoTomlFiles: string[];
  dependencies: DependencyCheck[];
  envFiles: ScannedEnvFile[];
  skippedCount: number;
}

function shouldIgnorePath(relativePath: string): boolean {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length > 5) return true; // Keep scan focused near project root & src-tauri
  return parts.some((seg) => IGNORED_SEGMENTS.has(seg));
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

export function parseCargoTomlDeps(rawToml: string): {
  name?: string;
  version?: string;
  deps: DependencyCheck[];
} {
  const lines = rawToml.replace(/\r\n/g, '\n').split('\n');
  let section = '';
  let pkgName: string | undefined;
  let pkgVersion: string | undefined;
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

  return { name: pkgName, version: pkgVersion, deps };
}

export async function scanLocalFiles(files: Array<{ file: File; path: string }>): Promise<LocalScanResult> {
  let rootFolderName = '';
  let detectedName: string | undefined;
  let detectedVersion: string | undefined;
  const packageJsonFiles: string[] = [];
  const cargoTomlFiles: string[] = [];
  const envFiles: ScannedEnvFile[] = [];
  const depMap = new Map<string, DependencyCheck>();
  let skippedCount = 0;

  for (const item of files) {
    const cleanPath = (item.path || item.file.name).replace(/\\/g, '/').replace(/^\/+/, '');
    const segments = cleanPath.split('/').filter(Boolean);
    if (!rootFolderName && segments.length > 1) {
      rootFolderName = segments[0];
    }

    const fileName = segments[segments.length - 1] || item.file.name;
    const envInfo = detectEnvFileInfo(fileName);
    const isPkgJson = fileName === 'package.json';
    const isCargo = fileName === 'Cargo.toml';

    if (!isPkgJson && !isCargo && !envInfo) {
      skippedCount += 1;
      continue;
    }

    if (shouldIgnorePath(cleanPath) || item.file.size > MAX_FILE_BYTES) {
      skippedCount += 1;
      continue;
    }

    let text = '';
    try {
      text = await item.file.text();
    } catch {
      skippedCount += 1;
      continue;
    }

    if (isPkgJson) {
      packageJsonFiles.push(cleanPath);
      const parsed = parsePackageJsonDeps(text);
      if (!parsed.error) {
        if (!detectedName && parsed.name && segments.length <= 2) detectedName = parsed.name;
        if (!detectedVersion && parsed.version && segments.length <= 2) detectedVersion = parsed.version;
        for (const dep of parsed.deps) {
          const key = `npm:${dep.name}`;
          if (!depMap.has(key)) {
            depMap.set(key, { ...dep, ecosystem: 'npm' });
          }
        }
      }
    } else if (isCargo) {
      cargoTomlFiles.push(cleanPath);
      const parsed = parseCargoTomlDeps(text);
      if (!detectedName && parsed.name) detectedName = parsed.name;
      if (!detectedVersion && parsed.version) detectedVersion = parsed.version;
      for (const dep of parsed.deps) {
        const key = `crates.io:${dep.name}`;
        if (!depMap.has(key)) {
          depMap.set(key, dep);
        }
      }
    } else if (envInfo) {
      const vars = parseEnvFileContent(text);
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
    detectedName,
    detectedVersion,
    packageJsonFiles,
    cargoTomlFiles,
    dependencies: Array.from(depMap.values()),
    envFiles,
    skippedCount,
  };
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
  prefix = ''
): Promise<Array<{ file: File; path: string }>> {
  const currentPath = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isDirectory) {
    if (IGNORED_SEGMENTS.has(entry.name) || currentPath.split('/').length > 4) {
      return [];
    }
    const reader = entry.createReader?.();
    if (!reader) return [];

    const allChildren: WebKitEntryLike[] = [];
    await new Promise<void>((resolve) => {
      const readBatch = () => {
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

    const nested = await Promise.all(allChildren.map((child) => readEntryRecursively(child, currentPath)));
    return nested.flat();
  }

  if (entry.isFile && entry.file) {
    const file = await new Promise<File | null>((resolve) => {
      entry.file?.(
        (f) => resolve(f),
        () => resolve(null)
      );
    });
    return file ? [{ file, path: currentPath }] : [];
  }

  return [];
}

export async function collectDroppedFiles(
  dataTransfer: DataTransfer
): Promise<Array<{ file: File; path: string }>> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries: WebKitEntryLike[] = [];
  for (const item of items) {
    const fn = (item as unknown as { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry;
    if (typeof fn === 'function') {
      const raw = fn.call(item) as WebKitEntryLike | null;
      if (raw) entries.push(raw);
    }
  }

  if (entries.length > 0) {
    const collected = await Promise.all(entries.map((entry) => readEntryRecursively(entry)));
    return collected.flat();
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({
    file,
    path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
  }));
}
