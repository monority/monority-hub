import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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
]);

const MAX_DEPTH = 4;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_SCANNED_FILES = 60;

export interface RawScannedManifestFile {
  path: string;
  content: string;
}

export interface ServerLocalScanPayload {
  resolvedPath: string;
  rootFolderName: string;
  files: RawScannedManifestFile[];
  skippedCount: number;
}

function isAllowedManifestOrEnv(fileName: string): boolean {
  if (fileName === 'package.json' || fileName === 'Cargo.toml') return true;
  const lower = fileName.toLowerCase();
  if (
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
  ) {
    return true;
  }
  return false;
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

export async function scanLocalDirectoryOnServer(
  rawFolderPath: string
): Promise<ServerLocalScanPayload> {
  const expanded = expandHomeDir(rawFolderPath);
  if (!expanded) {
    throw new Error('Renseigne un chemin de dossier local (ex. C:\\Users\\... ou ~/Desktop/Dev/...).');
  }

  const resolvedPath = path.resolve(expanded);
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
  const collected: RawScannedManifestFile[] = [];
  let skippedCount = 0;

  async function walk(currentDir: string, relativePrefix: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || collected.length >= MAX_SCANNED_FILES) return;

    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (collected.length >= MAX_SCANNED_FILES) break;
      if (entry.isSymbolicLink()) {
        skippedCount += 1;
        continue;
      }

      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) {
          skippedCount += 1;
          continue;
        }
        const nextPrefix = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
        await walk(path.join(currentDir, entry.name), nextPrefix, depth + 1);
        continue;
      }

      if (!entry.isFile()) continue;

      if (!isAllowedManifestOrEnv(entry.name)) {
        skippedCount += 1;
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);
      try {
        const st = await fs.stat(fullPath);
        if (st.size > MAX_FILE_BYTES) {
          skippedCount += 1;
          continue;
        }
        const content = await fs.readFile(fullPath, 'utf8');
        const relPath = relativePrefix
          ? `${rootFolderName}/${relativePrefix}/${entry.name}`
          : `${rootFolderName}/${entry.name}`;
        collected.push({ path: relPath, content });
      } catch {
        skippedCount += 1;
      }
    }
  }

  await walk(resolvedPath, '', 0);

  return {
    resolvedPath,
    rootFolderName,
    files: collected,
    skippedCount,
  };
}
