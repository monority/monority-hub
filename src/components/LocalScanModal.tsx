import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  FolderOpen,
  FolderSearch,
  KeyRound,
  Package,
  Upload,
  Zap,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Checkbox } from '@monority/ui/checkbox';
import { Input } from '@monority/ui/input';
import { Modal } from '@monority/ui/modal';
import { Select } from '@monority/ui/select';
import { Spinner } from '@monority/ui/spinner';
import type { LocalScanBatchItem } from '../hooks/useHubSync';
import { scanLocalFolderServer } from '../lib/apiClient';
import {
  collectDroppedFiles,
  collectFromDirectoryHandle,
  filterCandidateFileList,
  matchProjectForScan,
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
  autoMatchedLabel: string | null;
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

export function LocalScanModal({
  open,
  projects,
  workspacePath,
  defaultProjectId,
  onClose,
  onApplyBatch,
}: LocalScanModalProps) {
  const folderInputId = useId();
  const filesInputId = useId();

  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [previewItems, setPreviewItems] = useState<ScanPreviewItem[]>([]);
  const [detectedWorkspacePath, setDetectedWorkspacePath] = useState<string | undefined>(undefined);
  const [scanDurationMs, setScanDurationMs] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const [folderPathInput, setFolderPathInput] = useState('');
  const [showOptions, setShowOptions] = useState(false);
  const [importDeps, setImportDeps] = useState(true);
  const [importEnv, setImportEnv] = useState(true);
  const [runAuditAfter, setRunAuditAfter] = useState(true);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  const bindFolderInputRef = useCallback((el: HTMLInputElement | null) => {
    folderInputRef.current = el;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, []);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const matched = defaultProjectId ? projects.find((p) => p.id === defaultProjectId) : undefined;
      setFolderPathInput(matched?.localPath || workspacePath || '');
      setPreviewItems([]);
      setDetectedWorkspacePath(undefined);
      setScanDurationMs(undefined);
      setShowOptions(false);
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, defaultProjectId, projects, workspacePath]);

  useEffect(() => {
    if (previewItems.length > 0) {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [previewItems.length]);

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
        autoMatchedLabel: matched ? matched.name : null,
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

  const runServerPathScan = async (autoImport: boolean) => {
    const trimmed = folderPathInput.trim();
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
        setError(res.error || 'Impossible de scanner ce chemin sur le serveur local.');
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
                },
              ]
            : [];

      const parsedList = rawProjects
        .map((proj) =>
          scanRawLocalFiles(proj.files, {
            rootFolderName: proj.folderName,
            scannedPath: proj.resolvedPath,
            skippedCount: proj.skippedCount,
          })
        )
        .filter(
          (r) =>
            r.packageJsonFiles.length > 0 || r.cargoTomlFiles.length > 0 || r.envFiles.length > 0
        );

      if (parsedList.length === 0) {
        setError(
          `Aucun package.json, Cargo.toml ou .env* détecté dans ${res.data.resolvedPath}.`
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
          'Aucun fichier package.json, Cargo.toml ou .env* détecté dans la sélection (node_modules, target et .git sont ignorés).'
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

  const canUseDirPicker =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function' &&
    window.self === window.top;

  const handlePickFolderClick = async () => {
    setError(null);
    const picker = (
      window as unknown as { showDirectoryPicker?: () => Promise<DirectoryHandleLike> }
    ).showDirectoryPicker;

    if (canUseDirPicker && typeof picker === 'function') {
      try {
        const dirHandle = await picker();
        setScanning(true);
        const collected = await collectFromDirectoryHandle(dirHandle);
        await processBrowserFiles(collected);
        return;
      } catch (err) {
        setScanning(false);
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }

    folderInputRef.current?.click();
  };

  const handleFileInput = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    // Ultra-fast pre-filter on raw FileList before allocating anything (30k files -> ~2 ms)
    const candidates = filterCandidateFileList(fileList);
    if (candidates.length === 0) {
      setError(
        'Aucun package.json, Cargo.toml ou .env* trouvé dans ce dossier (node_modules, .git et target sont ignorés).'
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
          'Aucun manifeste lisible reçu lors du glisser-déposer. Utilise le champ chemin ci-dessus ou « Choisir des fichiers ».'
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

  const selectedCount = previewItems.filter((it) => it.selected).length;
  const totalDepsFound = previewItems
    .filter((it) => it.selected)
    .reduce((acc, it) => acc + it.result.dependencies.length, 0);
  const totalEnvFound = previewItems
    .filter((it) => it.selected)
    .reduce(
      (acc, it) => acc + it.result.envFiles.reduce((s, f) => s + f.vars.length, 0),
      0
    );

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title="Scanner ton PC"
      description="Colle ton dossier projets (tout scanner d'un coup) ou un dossier unique — tout est associé automatiquement."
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
        {/* Method 1: Zero-brain 1-click PC Path Scan (single project OR entire workspace folder) */}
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
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[var(--mr-text-tertiary)]">
              Détecte tout seul un projet unique ou tous les sous-dossiers, sans toucher à{' '}
              <span className="font-mono">node_modules</span>.
            </p>
            <div className="flex items-center gap-2">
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

        {/* Method 2: Browser Folder / File Picker + Drag & Drop */}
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
          className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
            dragging
              ? 'border-[var(--mr-accent-solid)] bg-[var(--mr-bg-sunken)]'
              : 'border-[var(--mr-border-control)] bg-[var(--mr-bg-sunken)]'
          }`}
        >
          <input
            id={folderInputId}
            ref={bindFolderInputRef}
            type="file"
            multiple
            className="sr-only"
            onClick={(e) => {
              e.currentTarget.value = '';
            }}
            onChange={(e) => {
              handleFileInput(e.target.files);
            }}
          />
          <input
            id={filesInputId}
            ref={filesInputRef}
            type="file"
            multiple
            className="sr-only"
            onClick={(e) => {
              e.currentTarget.value = '';
            }}
            onChange={(e) => {
              handleFileInput(e.target.files);
            }}
          />

          {scanning ? (
            <div className="flex flex-col items-center py-2">
              <Spinner size="md" label="Analyse rapide" />
              <p className="mt-2 text-xs text-[var(--mr-text-secondary)]">
                Lecture des manifestes et fichiers .env…
              </p>
            </div>
          ) : (
            <>
              <Upload className="mx-auto h-4 w-4 text-[var(--mr-text-secondary)]" />
              <p className="mt-1.5 text-xs font-medium text-[var(--mr-text-primary)]">
                Ou glisse / choisis un dossier ou des fichiers depuis le navigateur
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {canUseDirPicker ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    iconLeading={<FolderOpen className="h-3.5 w-3.5" />}
                    onClick={() => void handlePickFolderClick()}
                  >
                    Parcourir un dossier
                  </Button>
                ) : (
                  <label
                    htmlFor={folderInputId}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--mr-border-control)] bg-[var(--mr-bg-surface)] px-3 text-xs font-medium text-[var(--mr-text-primary)] transition-colors hover:bg-[var(--mr-bg-sunken)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Parcourir un dossier</span>
                  </label>
                )}
                <label
                  htmlFor={filesInputId}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--mr-border-control)] bg-[var(--mr-bg-surface)] px-3 text-xs font-medium text-[var(--mr-text-primary)] transition-colors hover:bg-[var(--mr-bg-sunken)]"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>Choisir des fichiers</span>
                </label>
              </div>
            </>
          )}
        </div>

        {/* Optional import toggles (hidden by default for zero-friction UX) */}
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

        {error && <Callout size="sm" tone="danger" description={error} />}

        {/* Detected projects preview (single or multi-project workspace) */}
        {previewItems.length > 0 && (
          <div
            ref={resultRef}
            className="space-y-3 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  {previewItems.length > 1
                    ? `${previewItems.length} projets détectés`
                    : `Projet détecté : ${previewItems[0].result.rootFolderName}`}
                </p>
                <p className="font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
                  {totalDepsFound} dép. · {totalEnvFound} var. .env
                  {scanDurationMs ? ` · scanné en ${scanDurationMs} ms` : ''}
                </p>
              </div>
              <span className="font-mono text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Prêt
              </span>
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
        )}
      </div>
    </Modal>
  );
}
