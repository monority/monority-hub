import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  FileCode2,
  FolderOpen,
  FolderSearch,
  GitBranch,
  KeyRound,
  Package,
  RotateCcw,
  Terminal,
  Upload,
  Zap,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Checkbox } from '@monority/ui/checkbox';
import { CopyButton } from '@monority/ui/copy-button';
import { Input } from '@monority/ui/input';
import { Modal } from '@monority/ui/modal';
import { Select } from '@monority/ui/select';
import { Spinner } from '@monority/ui/spinner';
import { Textarea } from '@monority/ui/textarea';
import type { LocalScanBatchItem } from '../hooks/useHubSync';
import {
  fetchLocalEnvInfo,
  isTauriRuntime,
  pickLocalFolderNative,
  scanLocalFolderServer,
} from '../lib/apiClient';
import {
  collectDroppedFiles,
  collectFromDirectoryHandle,
  filterCandidateFileList,
  matchProjectForScan,
  parseMultiProjectSnapshot,
  scanLocalFilesAutoGroup,
  scanRawLocalFiles,
  type DirectoryHandleLike,
  type LocalScanResult,
} from '../lib/localScanner';
import type { RepoEntry } from '../types';

interface ScanPreviewItem {
  key: string;
  selected: boolean;
  targetProjectId: string | '__new__';
  newProjectName: string;
  result: LocalScanResult;
}

interface LocalScanModalProps {
  open: boolean;
  projects: RepoEntry[];
  workspacePath?: string;
  defaultProjectId?: string | null;
  onClose: () => void;
  onApplyBatch: (payload: {
    items: LocalScanBatchItem[];
    importDeps: boolean;
    importEnv: boolean;
    runAuditAfter: boolean;
    workspacePath?: string;
    durationMs?: number;
  }) => Promise<void>;
}

// Fast, read-only Node one-liner (zero regex/$-escaping issues across PowerShell & cmd.exe; extracts sanitized GitHub remote without tokens)
const WINDOWS_QUICK_SCAN_CMD = `node -e "const fs=require('fs'),p=require('path'),ok=n=>{const l=n.toLowerCase();return n==='package.json'||n==='Cargo.toml'||l==='.env'||l.startsWith('.env.')},git=d=>{try{const c=fs.readFileSync(p.join(d,'.git','config'),'utf8'),m=c.match(/github\\.com[:/]([A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+?)(?:\\.git)?(?:\\s|$)/i);return m?m[1].replace(/\\.git$/i,''):undefined}catch{return undefined}},read=d=>{const f=[];for(const e of fs.readdirSync(d,{withFileTypes:true}))if(e.isFile()&&ok(e.name))try{f.push({path:p.basename(d)+'/'+e.name,content:fs.readFileSync(p.join(d,e.name),'utf8')})}catch{}return f},root=process.cwd(),top=read(root),projs=top.length?[{folderName:p.basename(root),resolvedPath:root,gitRemoteRepo:git(root),files:top}]:fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&!['node_modules','.git','target','dist','build'].includes(e.name)&&!e.name.startsWith('.')).map(e=>{const d=p.join(root,e.name);return{folderName:e.name,resolvedPath:d,gitRemoteRepo:git(d),files:read(d)}}).filter(x=>x.files.length||x.gitRemoteRepo);process.stdout.write(JSON.stringify({monorityScanV1:true,projects:projs}))" | clip`;

function detectIsLocalMachine(): boolean {
  if (isTauriRuntime()) return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function LocalScanModal({
  open,
  projects,
  workspacePath,
  defaultProjectId,
  onClose,
  onApplyBatch,
}: LocalScanModalProps) {
  const isDesktopRust = isTauriRuntime();
  const isLocalHost = detectIsLocalMachine();
  const canUseDirPicker =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function' &&
    window.self === window.top;

  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [previewItems, setPreviewItems] = useState<ScanPreviewItem[]>([]);
  const [detectedWorkspacePath, setDetectedWorkspacePath] = useState<string | undefined>(undefined);
  const [scanDurationMs, setScanDurationMs] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const [folderPathInput, setFolderPathInput] = useState('');
  const [suggestedDirs, setSuggestedDirs] = useState<string[]>([]);
  const [showCliHelper, setShowCliHelper] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [showOptions, setShowOptions] = useState(false);
  const [importDeps, setImportDeps] = useState(true);
  const [importEnv, setImportEnv] = useState(true);
  const [runAuditAfter, setRunAuditAfter] = useState(true);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const matched = defaultProjectId ? projects.find((p) => p.id === defaultProjectId) : undefined;
      setFolderPathInput(matched?.localPath || workspacePath || '');
      setPreviewItems([]);
      setDetectedWorkspacePath(undefined);
      setScanDurationMs(undefined);
      setShowCliHelper(false);
      setPastedText('');
      setShowOptions(false);
      setError(null);

      if (isLocalHost) {
        void fetchLocalEnvInfo().then((res) => {
          if (res.data?.suggestedDirs) {
            setSuggestedDirs(res.data.suggestedDirs);
            if (!matched?.localPath && !workspacePath && res.data.suggestedDirs[0]) {
              setFolderPathInput(res.data.suggestedDirs[0]);
            }
          }
        });
      }
    }
    wasOpenRef.current = open;
  }, [open, defaultProjectId, projects, workspacePath, isLocalHost]);

  const buildPreviewItems = (results: LocalScanResult[]): ScanPreviewItem[] => {
    const forcedProject =
      results.length === 1 && defaultProjectId
        ? projects.find((p) => p.id === defaultProjectId) ?? null
        : null;

    return results.map((result, idx) => {
      const matched = forcedProject ?? matchProjectForScan(result, projects);
      return {
        key: `${result.scannedPath || result.rootFolderName}-${idx}`,
        selected: true,
        targetProjectId: matched ? matched.id : '__new__',
        newProjectName: result.detectedName || result.rootFolderName,
        result,
      };
    });
  };

  const commitBatchImmediately = async (
    items: ScanPreviewItem[],
    meta?: { workspacePath?: string; durationMs?: number }
  ) => {
    const chosen = items.filter((it) => it.selected);
    if (chosen.length === 0) return;

    setApplying(true);
    try {
      await onApplyBatch({
        items: chosen.map((it) => ({
          targetProjectId: it.targetProjectId,
          newProjectName: it.newProjectName.trim() || it.result.rootFolderName,
          result: it.result,
        })),
        importDeps,
        importEnv,
        runAuditAfter,
        workspacePath: meta?.workspacePath,
        durationMs: meta?.durationMs,
      });
      setPreviewItems([]);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const runServerPathScan = async (autoImport: boolean, explicitPath?: string) => {
    const trimmed = (explicitPath ?? folderPathInput).trim();
    if (!trimmed) {
      setError(
        'Colle le chemin de ton dossier projets (ex. C:\\Users\\monority\\Desktop\\Dev\\projects) ou d’un projet précis.'
      );
      return;
    }

    setError(null);
    setScanning(true);
    try {
      const res = await scanLocalFolderServer(trimmed);
      if (res.error || !res.data) {
        setError(res.error || 'Impossible de scanner ce chemin sur cette machine.');
        setPreviewItems([]);
        return;
      }

      const rawProjects =
        res.data.projects.length > 0
          ? res.data.projects
          : res.data.files.length > 0
            ? [
                {
                  folderName: res.data.rootFolderName,
                  resolvedPath: res.data.resolvedPath,
                  files: res.data.files,
                  skippedCount: res.data.skippedCount,
                  gitRemoteRepo: undefined,
                  gitBranch: undefined,
                },
              ]
            : [];

      const parsedList = rawProjects
        .map((proj) =>
          scanRawLocalFiles(proj.files, {
            rootFolderName: proj.folderName,
            scannedPath: proj.resolvedPath,
            skippedCount: proj.skippedCount,
            gitRemoteRepo: proj.gitRemoteRepo,
            gitBranch: proj.gitBranch,
          })
        )
        .filter(
          (r) =>
            r.packageJsonFiles.length > 0 ||
            r.cargoTomlFiles.length > 0 ||
            r.envFiles.length > 0 ||
            Boolean(r.detectedRepo)
        );

      if (parsedList.length === 0) {
        setError(
          `Aucun package.json, Cargo.toml, .env* ou dépôt Git détecté dans ${res.data.resolvedPath}.`
        );
        setPreviewItems([]);
        return;
      }

      const built = buildPreviewItems(parsedList);
      const wsPath = res.data.mode === 'workspace' ? res.data.resolvedPath : undefined;

      if (autoImport) {
        await commitBatchImmediately(built, {
          workspacePath: wsPath,
          durationMs: res.data.durationMs,
        });
        return;
      }

      setDetectedWorkspacePath(wsPath);
      setScanDurationMs(res.data.durationMs);
      setPreviewItems(built);
    } finally {
      setScanning(false);
    }
  };

  const processBrowserFiles = async (list: Array<{ file: File; path: string }>) => {
    setError(null);
    setScanning(true);
    const t0 = performance.now();
    try {
      const grouped = await scanLocalFilesAutoGroup(list);
      const elapsed = Math.max(1, Math.round(performance.now() - t0));

      if (grouped.results.length === 0) {
        setError(
          'Aucun fichier package.json, Cargo.toml ou .env* détecté dans la sélection.'
        );
        setPreviewItems([]);
        return;
      }

      setDetectedWorkspacePath(undefined);
      setScanDurationMs(elapsed);
      setPreviewItems(buildPreviewItems(grouped.results));
    } catch {
      setError('Impossible de lire les fichiers sélectionnés.');
    } finally {
      setScanning(false);
    }
  };

  const handlePickFolderApi = async () => {
    setError(null);
    const picker = (
      window as unknown as { showDirectoryPicker?: () => Promise<DirectoryHandleLike> }
    ).showDirectoryPicker;
    if (!canUseDirPicker || typeof picker !== 'function') return;

    try {
      const dirHandle = await picker();
      setScanning(true);
      const collected = await collectFromDirectoryHandle(dirHandle);
      await processBrowserFiles(collected);
    } catch (err) {
      setScanning(false);
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError('Sélection de dossier annulée ou bloquée par le navigateur.');
    }
  };

  const handleFileInput = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const candidates = filterCandidateFileList(fileList);
    if (candidates.length === 0) {
      setError(
        `Aucun package.json, Cargo.toml ou .env* reconnu parmi les ${fileList.length} fichier(s) sélectionnés.`
      );
      setPreviewItems([]);
      return;
    }
    void processBrowserFiles(candidates);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    setError(null);
    setScanning(true);
    try {
      const collected = await collectDroppedFiles(e.dataTransfer);
      if (collected.length === 0) {
        setError(
          'Aucun fichier package.json, Cargo.toml ou .env* reçu. Sélectionne directement ces fichiers ou utilise le scan express ci-dessous.'
        );
        return;
      }
      await processBrowserFiles(collected);
    } catch {
      setError('Impossible de lire le dossier ou les fichiers déposés.');
    } finally {
      setScanning(false);
    }
  };

  const parseTextContent = (rawInput: string) => {
    const raw = rawInput.trim();
    if (!raw) {
      setError('Colle le résultat de la commande PC ou le contenu d’un package.json / Cargo.toml / .env.');
      return;
    }
    setError(null);
    const t0 = performance.now();

    // 1. Check multi-project JSON snapshot generated by the 1-line PC command
    const multi = parseMultiProjectSnapshot(raw);
    if (multi) {
      if (multi.length === 0) {
        setError('Snapshot valide, mais aucun package.json, Cargo.toml ou .env* détecté dedans.');
        return;
      }
      setDetectedWorkspacePath(undefined);
      setScanDurationMs(Math.max(1, Math.round(performance.now() - t0)));
      setPreviewItems(buildPreviewItems(multi));
      return;
    }

    // 2. Otherwise parse raw package.json, Cargo.toml, or .env text directly
    let fileName = '.env.local';
    if (raw.startsWith('{')) {
      fileName = 'package.json';
    } else if (/^\[package\]/m.test(raw) || /^\[dependencies\]/m.test(raw)) {
      fileName = 'Cargo.toml';
    }

    const parsed = scanRawLocalFiles([{ path: fileName, content: raw }], {
      rootFolderName:
        (defaultProjectId && projects.find((p) => p.id === defaultProjectId)?.slug) ||
        'Projet collé',
    });

    if (
      parsed.packageJsonFiles.length === 0 &&
      parsed.cargoTomlFiles.length === 0 &&
      parsed.envFiles.length === 0
    ) {
      setError(
        'Contenu non reconnu : colle un snapshot Monority, un package.json valide, un Cargo.toml ou des lignes CLE=VALEUR.'
      );
      return;
    }

    setDetectedWorkspacePath(undefined);
    setScanDurationMs(Math.max(1, Math.round(performance.now() - t0)));
    setPreviewItems(buildPreviewItems([parsed]));
  };

  const selectedCount = previewItems.filter((it) => it.selected).length;
  const totalDepsFound = previewItems
    .filter((it) => it.selected)
    .reduce((acc, it) => acc + it.result.dependencies.length, 0);
  const totalEnvFound = previewItems
    .filter((it) => it.selected)
    .reduce((acc, it) => acc + it.result.envFiles.reduce((s, f) => s + f.vars.length, 0), 0);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title="Scanner ton PC"
      description={
        isLocalHost
          ? 'Scan natif ultra-rapide sur ton PC (sans charger node_modules dans le navigateur).'
          : 'Sélectionne uniquement tes manifestes (package.json, Cargo.toml, .env) ou lance la commande express PC sans jamais charger node_modules.'
      }
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className="text-xs text-[var(--mr-text-tertiary)] underline-offset-2 hover:text-[var(--mr-text-primary)] hover:underline"
          >
            {showOptions ? 'Masquer les options' : 'Options d’import'}
          </button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Fermer
            </Button>
            {previewItems.length > 0 && (
              <Button
                variant="primary"
                size="sm"
                loading={applying}
                disabled={selectedCount === 0 || applying}
                iconLeading={<Check className="h-3.5 w-3.5" />}
                onClick={() =>
                  void commitBatchImmediately(previewItems, {
                    workspacePath: detectedWorkspacePath,
                    durationMs: scanDurationMs,
                  })
                }
              >
                {selectedCount > 1
                  ? `Tout importer (${selectedCount})`
                  : 'Importer dans le hub'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <Callout size="sm" tone="danger" description={error} />}

        {previewItems.length > 0 ? (
          <div className="space-y-3 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  {previewItems.length > 1
                    ? `${previewItems.length} projets détectés`
                    : `Projet détecté : ${previewItems[0].result.rootFolderName}`}
                </p>
                <p className="font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
                  {totalDepsFound} dép. · {totalEnvFound} var. .env
                  {scanDurationMs ? ` · ${scanDurationMs} ms` : ''}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                iconLeading={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => {
                  setPreviewItems([]);
                  setError(null);
                }}
              >
                Autre scan
              </Button>
            </div>

            <div className="max-h-64 divide-y divide-[var(--mr-border-default)] overflow-y-auto rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)]">
              {previewItems.map((item, idx) => {
                const envCount = item.result.envFiles.reduce((acc, f) => acc + f.vars.length, 0);
                return (
                  <div
                    key={item.key}
                    className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Checkbox
                        size="sm"
                        checked={item.selected}
                        onChange={(e) =>
                          setPreviewItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, selected: e.target.checked } : row
                            )
                          )
                        }
                        aria-label={`Sélectionner ${item.result.rootFolderName}`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--mr-text-primary)]">
                          {item.result.rootFolderName}
                          {item.result.detectedVersion && (
                            <span className="ml-1.5 font-mono font-normal text-[var(--mr-text-secondary)]">
                              v{item.result.detectedVersion}
                            </span>
                          )}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2.5 font-mono text-[11px] tabular-nums text-[var(--mr-text-tertiary)]">
                          {item.result.detectedRepo && (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <GitBranch className="h-3 w-3" />
                              {item.result.detectedRepo}
                              {item.result.gitBranch ? ` (${item.result.gitBranch})` : ''}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Package className="h-3 w-3" />
                            {item.result.dependencies.length} dép.
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <KeyRound className="h-3 w-3" />
                            {envCount} .env
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="w-full shrink-0 sm:w-52">
                      <Select
                        size="sm"
                        aria-label={`Destination pour ${item.result.rootFolderName}`}
                        value={item.targetProjectId}
                        onChange={(e) =>
                          setPreviewItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx
                                ? { ...row, targetProjectId: e.target.value }
                                : row
                            )
                          )
                        }
                        options={[
                          ...projects.map((p) => ({ value: p.id, label: p.name })),
                          {
                            value: '__new__',
                            label: `+ Nouveau (${item.newProjectName})`,
                          },
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            {/* Method 1 (Local PC): Native Node.js filesystem scan — 10 ms, zero browser memory */}
            {isLocalHost && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runServerPathScan(true);
                }}
                className="rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3.5"
              >
                <Input
                  size="sm"
                  label="Dossier projets ou dossier unique sur ton PC"
                  value={folderPathInput}
                  onChange={(e) => setFolderPathInput(e.target.value)}
                  placeholder="Ex. C:\Users\monority\Desktop\Dev\projects"
                  className="font-mono"
                />

                {suggestedDirs.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--mr-text-tertiary)]">Détectés :</span>
                    {suggestedDirs.map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => {
                          setFolderPathInput(dir);
                          void runServerPathScan(true, dir);
                        }}
                        className="rounded border border-[var(--mr-border-control)] bg-[var(--mr-bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--mr-text-secondary)] transition-colors hover:border-[var(--mr-accent-solid)] hover:text-[var(--mr-text-primary)]"
                      >
                        {dir}
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                    {isDesktopRust
                      ? 'Scan natif Rust : quelques millisecondes, 0 crash, ignore node_modules.'
                      : 'Scan côté serveur local : ~10 ms, 0 crash, ignore node_modules.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {isDesktopRust && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={scanning || applying}
                        iconLeading={<FolderOpen className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          setError(null);
                          const picked = await pickLocalFolderNative();
                          if (picked.error) {
                            setError(picked.error);
                            return;
                          }
                          if (picked.data) {
                            setFolderPathInput(picked.data);
                            await runServerPathScan(true, picked.data);
                          }
                        }}
                      >
                        Parcourir (Windows)
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={scanning || applying}
                      iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                      onClick={() => void runServerPathScan(false)}
                    >
                      Aperçu
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      variant="primary"
                      loading={scanning || applying}
                      iconLeading={<Zap className="h-3.5 w-3.5" />}
                    >
                      Scanner & importer
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* Method 2: Crash-proof file selection & bounded drag-and-drop (NO webkitdirectory bomb!) */}
            <div
              onDragEnter={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              className={`rounded-lg border border-dashed p-5 text-center transition-colors ${
                dragging
                  ? 'border-[var(--mr-accent-solid)] bg-[var(--mr-bg-sunken)]'
                  : 'border-[var(--mr-border-control)] bg-[var(--mr-bg-sunken)]'
              }`}
            >
              {scanning ? (
                <div className="flex flex-col items-center py-2">
                  <Spinner size="md" label="Analyse rapide" />
                  <p className="mt-2 text-xs text-[var(--mr-text-secondary)]">
                    Lecture des manifestes…
                  </p>
                </div>
              ) : (
                <>
                  <Upload className="mx-auto h-5 w-5 text-[var(--mr-text-secondary)]" />
                  <p className="mt-2 text-sm font-medium text-[var(--mr-text-primary)]">
                    Sélectionne ou glisse tes fichiers manifestes
                  </p>
                  <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">
                    <span className="font-mono">package.json</span>,{' '}
                    <span className="font-mono">Cargo.toml</span> et{' '}
                    <span className="font-mono">.env*</span> — léger et instantané (jamais de{' '}
                    <span className="font-mono">node_modules</span> chargé).
                  </p>

                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                    <Button
                      as="span"
                      size="sm"
                      variant="primary"
                      iconLeading={<FileCode2 className="h-3.5 w-3.5" />}
                      className="relative overflow-hidden"
                    >
                      Choisir des fichiers (.json, .toml, .env)
                      <input
                        type="file"
                        multiple
                        aria-label="Choisir des fichiers"
                        className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                        onClick={(e) => {
                          e.currentTarget.value = '';
                        }}
                        onChange={(e) => handleFileInput(e.target.files)}
                      />
                    </Button>

                    {/* Only expose directory picker when File System Access API is natively available (skips node_modules before reading) */}
                    {canUseDirPicker && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        iconLeading={<FolderOpen className="h-3.5 w-3.5" />}
                        onClick={() => void handlePickFolderApi()}
                      >
                        Choisir un dossier
                      </Button>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      iconLeading={<Terminal className="h-3.5 w-3.5" />}
                      onClick={() => setShowCliHelper((v) => !v)}
                    >
                      Scan multi-projets / Coller
                    </Button>
                  </div>
                </>
              )}
            </div>

            {/* Method 3: Zero-crash multi-project PC command + instant paste box */}
            {(showCliHelper || !isLocalHost) && (
              <div className="space-y-3 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-primary)]">
                    <ClipboardPaste className="h-3.5 w-3.5 text-[var(--mr-text-secondary)]" />
                    <span>Scanner tous tes projets PC sans crash (1 commande → Ctrl+V)</span>
                  </div>
                  <CopyButton
                    value={WINDOWS_QUICK_SCAN_CMD}
                    size="sm"
                    label="Copier commande"
                    copiedLabel="Copié !"
                  />
                </div>
                <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                  Lance la commande dans ton dossier{' '}
                  <span className="font-mono">Desktop\Dev\projects</span> (elle copie le résultat dans le presse-papiers sans toucher à{' '}
                  <span className="font-mono">node_modules</span>), puis fais{' '}
                  <span className="font-mono">Ctrl+V</span> ci-dessous. Tu peux aussi coller un{' '}
                  <span className="font-mono">package.json</span> ou{' '}
                  <span className="font-mono">.env</span> directement.
                </p>
                <Textarea
                  size="sm"
                  rows={3}
                  aria-label="Coller un snapshot Monority, package.json, Cargo.toml ou .env"
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  onPaste={(e) => {
                    const clip = e.clipboardData.getData('text');
                    if (clip.trim()) {
                      window.setTimeout(() => parseTextContent(clip), 0);
                    }
                  }}
                  placeholder="Colle ici (Ctrl+V) le résultat de la commande, un package.json, un Cargo.toml ou un .env…"
                  className="font-mono text-xs"
                />
                {pastedText.trim().length > 0 && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      iconLeading={<Zap className="h-3.5 w-3.5" />}
                      onClick={() => parseTextContent(pastedText)}
                    >
                      Analyser ce texte
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {showOptions && (
          <div className="flex flex-wrap gap-4 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)] px-3.5 py-2.5">
            <Checkbox
              size="sm"
              checked={importDeps}
              onChange={(e) => setImportDeps(e.target.checked)}
              label="Importer les dépendances"
            />
            <Checkbox
              size="sm"
              checked={importEnv}
              onChange={(e) => setImportEnv(e.target.checked)}
              label="Fusionner les .env"
            />
            <Checkbox
              size="sm"
              checked={runAuditAfter}
              onChange={(e) => setRunAuditAfter(e.target.checked)}
              label="Audit npm + CVE en arrière-plan"
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
