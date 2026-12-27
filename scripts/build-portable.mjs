#!/usr/bin/env node
/**
 * Builds a standalone, zero-installer portable package of Monority Hub (Tauri v2 + Rust).
 *
 * Output:
 *   release-portable/Monority-Hub-Portable/
 *     ├── Monority-Hub-Portable.exe   (or Monority-Hub-Portable on Linux/macOS)
 *     ├── portable.flag               (forces vault storage inside ./data/)
 *     ├── data/                       (encrypted Argon2id + AES-256-GCM vault stored here)
 *     └── LISEZ-MOI.txt
 *   release-portable/Monority-Hub-Portable-v<version>-<platform>-<arch>.zip
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const version = pkgJson.version || '1.0.0';
const isWin = process.platform === 'win32';
const exeExt = isWin ? '.exe' : '';
const extraArgs = process.argv.slice(2);

const tauriCliEntry = path.join(ROOT_DIR, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
if (!fs.existsSync(tauriCliEntry)) {
  console.error('Erreur : @tauri-apps/cli introuvable. Lance d’abord "npm install".');
  process.exit(1);
}

console.log('1/3 Compilation du binaire natif Rust (Tauri v2 --no-bundle)...');
const buildResult = spawnSync(
  process.execPath,
  [tauriCliEntry, 'build', '--no-bundle', ...extraArgs],
  {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  }
);

if (buildResult.status !== 0) {
  process.exit(buildResult.status ?? 1);
}

// Resolve compiled release binary (supports optional --target <triple>)
let targetTriple = null;
for (let i = 0; i < extraArgs.length; i += 1) {
  if (extraArgs[i] === '--target' && extraArgs[i + 1]) {
    targetTriple = extraArgs[i + 1];
  } else if (extraArgs[i].startsWith('--target=')) {
    targetTriple = extraArgs[i].slice('--target='.length);
  }
}

const targetReleaseDir = targetTriple
  ? path.join(ROOT_DIR, 'src-tauri', 'target', targetTriple, 'release')
  : path.join(ROOT_DIR, 'src-tauri', 'target', 'release');

const binaryExt = targetTriple?.includes('windows') ? '.exe' : exeExt;
const sourceBin = path.join(targetReleaseDir, `monority-hub${binaryExt}`);

if (!fs.existsSync(sourceBin)) {
  console.error(`Erreur : binaire compilé introuvable à ${sourceBin}`);
  process.exit(1);
}

console.log('2/3 Assemblage du dossier portable autonome...');
const outRoot = path.join(ROOT_DIR, 'release-portable');
const portableFolderName = 'Monority-Hub-Portable';
const portableDir = path.join(outRoot, portableFolderName);
const portableDataDir = path.join(portableDir, 'data');
const targetBinName = `Monority-Hub-Portable${binaryExt}`;
const targetBinPath = path.join(portableDir, targetBinName);

fs.rmSync(portableDir, { recursive: true, force: true });
fs.mkdirSync(portableDataDir, { recursive: true });
fs.copyFileSync(sourceBin, targetBinPath);
if (!binaryExt) {
  fs.chmodSync(targetBinPath, 0o755);
}

fs.writeFileSync(
  path.join(portableDir, 'portable.flag'),
  'Mode portable actif : le coffre chiffré est stocké dans ./data/monority-hub-store.json\n',
  'utf8'
);

const readmeText = [
  `Monority Hub v${version} — Édition Portable`,
  '========================================',
  '',
  `1. Double-clique simplement sur ${targetBinName} pour lancer l'application (aucune installation requise).`,
  '2. Tes données et secrets .env (chiffrés Argon2id + AES-256-GCM) sont enregistrés dans le dossier ./data/ juste à côté.',
  '3. Tu peux déplacer tout le dossier Monority-Hub-Portable sur un autre PC ou une clé USB.',
  '',
].join('\n');
fs.writeFileSync(path.join(portableDir, 'LISEZ-MOI.txt'), readmeText, 'utf8');

console.log('3/3 Création de l’archive .zip portable...');
const zip = new JSZip();
const rootFolder = zip.folder(portableFolderName);
rootFolder.file(targetBinName, fs.readFileSync(targetBinPath), {
  unixPermissions: binaryExt ? undefined : '755',
});
rootFolder.file('portable.flag', fs.readFileSync(path.join(portableDir, 'portable.flag')));
rootFolder.file('LISEZ-MOI.txt', readmeText);
rootFolder.folder('data');

const platformTag = targetTriple || `${process.platform}-${process.arch}`;
const zipName = `Monority-Hub-Portable-v${version}-${platformTag}.zip`;
const zipPath = path.join(outRoot, zipName);

const zipBuffer = await zip.generateAsync({
  type: 'nodebuffer',
  compression: 'DEFLATE',
  compressionOptions: { level: 9 },
});
fs.writeFileSync(zipPath, zipBuffer);

const sizeMb = (fs.statSync(targetBinPath).size / (1024 * 1024)).toFixed(2);
const zipMb = (zipBuffer.byteLength / (1024 * 1024)).toFixed(2);

console.log('');
console.log('Build portable terminé !');
console.log(`  Dossier prêt à lancer : ${portableDir}`);
console.log(`  Exécutable autonome   : ${targetBinPath} (${sizeMb} Mo)`);
console.log(`  Archive ZIP portable  : ${zipPath} (${zipMb} Mo)`);
