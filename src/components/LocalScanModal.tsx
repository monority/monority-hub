import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  FolderOpen,
  FolderSearch,
  KeyRound,
  Package,
  Upload,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Checkbox } from '@monority/ui/checkbox';
import { Input } from '@monority/ui/input';
import { Modal } from '@monority/ui/modal';
import { Select } from '@monority/ui/select';
import { Spinner } from '@monority/ui/spinner';
import { scanLocalFolderServer } from '../lib/apiClient';
import {
  collectDroppedFiles,
  collectFromDirectoryHandle,
  scanLocalFiles,
  scanRawLocalFiles,
  type DirectoryHandleLike,
  type LocalScanResult,
} from '../lib/localScanner';
import type { RepoEntry } from '../types';

interface LocalScanModalProps {
  open: boolean;
  projects: RepoEntry[];
  defaultProjectId?: string | null;
  onClose: () => void;
  onApplyScan: (payload: {
    targetProjectId: string | '__new__';
    newProjectName: string;
    result: LocalScanResult;
    importDeps: boolean;
    importEnv: boolean;
    runAuditAfter: boolean;
  }) => Promise<void>;
}

export function LocalScanModal({
  open,
  projects,
  defaultProjectId,
  onClose,
  onApplyScan,
}: LocalScanModalProps) {
  const folderInputId = useId();
  const filesInputId = useId();

  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [scanResult, setScanResult] = useState<LocalScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [folderPathInput, setFolderPathInput] = useState('');
  const [targetProjectId, setTargetProjectId] = useState<string>(
    defaultProjectId || projects[0]?.id || '__new__'
  );
  const [newProjectName, setNewProjectName] = useState('');
  const [importDeps, setImportDeps] = useState(true);
  const [importEnv, setImportEnv] = useState(true);
  const [runAuditAfter, setRunAuditAfter] = useState(true);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  // Explicitly set webkitdirectory + directory DOM attributes so Firefox/Zen & Chromium always open folder picker
  const bindFolderInputRef = useCallback((el: HTMLInputElement | null) => {
    folderInputRef.current = el;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, []);

  useEffect(() => {
    if (open) {
      const nextTarget = defaultProjectId || projects[0]?.id || '__new__';
      setTargetProjectId(nextTarget);
      const matched = projects.find((p) => p.id === nextTarget);
      setFolderPathInput(matched?.localPath ?? '');
      setError(null);
    }
  }, [open, defaultProjectId, projects]);

  const applyDetectedResult = (result: LocalScanResult) => {
    if (
      result.packageJsonFiles.length === 0 &&
      result.cargoTomlFiles.length === 0 &&
      result.envFiles.length === 0
    ) {
      setError(
        'Aucun fichier package.json, Cargo.toml ou .env* détecté dans la sélection (node_modules, target et .git sont ignorés automatiquement).'
      );
      setScanResult(null);
      return;
    }

    setScanResult(result);
    setNewProjectName(result.detectedName || result.rootFolderName);
    if (defaultProjectId && projects.some((p) => p.id === defaultProjectId)) {
      setTargetProjectId(defaultProjectId);
    } else {
      const needle = (result.detectedName || result.rootFolderName || '').toLowerCase();
      const matched = projects.find(
        (p) =>
          p.slug.toLowerCase() === needle ||
          p.name.toLowerCase().includes(needle) ||
          (p.npmPackage && p.npmPackage.toLowerCase() === needle)
      );
      if (matched) setTargetProjectId(matched.id);
    }
  };

  const processCollectedFiles = async (list: Array<{ file: File; path: string }>) => {
    setError(null);
    setScanning(true);
    try {
      const result = await scanLocalFiles(list);
      applyDetectedResult(result);
    } catch {
      setError('Impossible de lire les fichiers sélectionnés.');
    } finally {
      setScanning(false);
    }
  };

  const handleServerPathScan = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = folderPathInput.trim();
    if (!trimmed) {
      setError('Colle le chemin d’un dossier projet sur ton PC (ex. C:\\Users\\monority\\Desktop\\Dev\\projects\\monority-hub).');
      return;
    }
    setError(null);
    setScanning(true);
    try {
      const res = await scanLocalFolderServer(trimmed);
      if (res.error || !res.data) {
        setError(res.error || 'Impossible de scanner ce chemin sur le serveur local.');
        setScanResult(null);
        return;
      }
      const parsed = scanRawLocalFiles(res.data.files, {
        rootFolderName: res.data.rootFolderName,
        scannedPath: res.data.resolvedPath,
        skippedCount: res.data.skippedCount,
      });
      applyDetectedResult(parsed);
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
        const result = await scanLocalFiles(collected);
        applyDetectedResult(result);
        setScanning(false);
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
    const arr = Array.from(fileList).map((file) => ({
      file,
      path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    }));
    void processCollectedFiles(arr);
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
          'Aucun fichier lisible reçu lors du glisser-déposer. Utilise le chemin local ci-dessus ou "Choisir des fichiers".'
        );
        return;
      }
      const result = await scanLocalFiles(collected);
      applyDetectedResult(result);
    } catch {
      setError('Impossible de lire le dossier ou les fichiers déposés.');
    } finally {
      setScanning(false);
    }
  };

  const handleConfirm = async () => {
    if (!scanResult) return;
    setApplying(true);
    try {
      await onApplyScan({
        targetProjectId: targetProjectId === '__new__' ? '__new__' : targetProjectId,
        newProjectName: newProjectName.trim() || scanResult.rootFolderName,
        result: scanResult,
        importDeps,
        importEnv,
        runAuditAfter,
      });
      setScanResult(null);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const npmCount =
    scanResult?.dependencies.filter((d) => (d.ecosystem ?? 'npm') === 'npm').length ?? 0;
  const cargoCount =
    scanResult?.dependencies.filter((d) => d.ecosystem === 'crates.io').length ?? 0;
  const totalEnvVars = scanResult?.envFiles.reduce((acc, f) => acc + f.vars.length, 0) ?? 0;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title="Scanner un dossier local (PC)"
      description="Lit package.json, Cargo.toml et .env* sans jamais toucher à node_modules ni .git."
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Fermer
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={applying}
            disabled={!scanResult || applying}
            iconLeading={<Check className="h-3.5 w-3.5" />}
            onClick={() => void handleConfirm()}
          >
            {applying ? 'Import & audit…' : 'Importer dans le hub'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Method 1: Instant PC Path Scan via local server (fastest on Windows/Zen, skips node_modules natively) */}
        <form
          onSubmit={(e) => void handleServerPathScan(e)}
          className="rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3.5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Input
                size="sm"
                label="Scan instantané par chemin dossier (recommandé sur PC)"
                value={folderPathInput}
                onChange={(e) => setFolderPathInput(e.target.value)}
                placeholder="Ex. C:\Users\monority\Desktop\Dev\projects\monority-hub ou ~/Desktop/Dev/..."
                className="font-mono"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={scanning}
              iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
            >
              Scanner ce dossier
            </Button>
          </div>
          <p className="mt-1.5 text-[11px] text-[var(--mr-text-tertiary)]">
            Ignore automatiquement <span className="font-mono">node_modules</span>,{' '}
            <span className="font-mono">.git</span> et <span className="font-mono">target</span> (instantané, même sur gros projets).
          </p>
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
          className={`rounded-lg border border-dashed p-5 text-center transition-colors ${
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
            onChange={(e) => {
              handleFileInput(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            id={filesInputId}
            ref={filesInputRef}
            type="file"
            multiple
            className="sr-only"
            onChange={(e) => {
              handleFileInput(e.target.files);
              e.target.value = '';
            }}
          />

          {scanning ? (
            <div className="flex flex-col items-center py-2">
              <Spinner size="md" label="Analyse en cours" />
              <p className="mt-2 text-xs text-[var(--mr-text-secondary)]">
                Analyse des manifestes et fichiers .env…
              </p>
            </div>
          ) : (
            <>
              <Upload className="mx-auto h-5 w-5 text-[var(--mr-text-secondary)]" />
              <p className="mt-2 text-sm font-medium text-[var(--mr-text-primary)]">
                Ou glisse des fichiers / un dossier ici
              </p>
              <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">
                Détecte <span className="font-mono">package.json</span>,{' '}
                <span className="font-mono">Cargo.toml</span> et{' '}
                <span className="font-mono">.env*</span>.
              </p>
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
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
                  <span>Choisir des fichiers (.json, .toml, .env)</span>
                </label>
              </div>
            </>
          )}
        </div>

        {error && <Callout size="sm" tone="danger" description={error} />}

        {scanResult && (
          <div className="space-y-4 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[var(--mr-text-primary)]">
                  Dossier détecté : {scanResult.rootFolderName}
                </p>
                <p className="truncate font-mono text-xs text-[var(--mr-text-secondary)]">
                  {scanResult.detectedName ? `Paquet ${scanResult.detectedName}` : 'Manifeste local'}
                  {scanResult.detectedVersion ? ` · v${scanResult.detectedVersion}` : ''}
                </p>
                {scanResult.scannedPath && (
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                    {scanResult.scannedPath}
                  </p>
                )}
              </div>
              <span className="font-mono text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Prêt à importer
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)] p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-primary)]">
                  <Package className="h-3.5 w-3.5" />
                  <span>Dépendances ({scanResult.dependencies.length})</span>
                </div>
                <p className="mt-1 font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
                  {npmCount} npm · {cargoCount} Rust (Cargo.toml)
                </p>
                <p className="mt-1 truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                  {[...scanResult.packageJsonFiles, ...scanResult.cargoTomlFiles].join(', ') || 'Aucun'}
                </p>
              </div>

              <div className="rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)] p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-primary)]">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Fichiers .env ({scanResult.envFiles.length})</span>
                </div>
                <p className="mt-1 font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
                  {totalEnvVars} variable{totalEnvVars > 1 ? 's' : ''} extraite
                  {totalEnvVars > 1 ? 's' : ''}
                </p>
                <p className="mt-1 truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                  {scanResult.envFiles.map((f) => `${f.path} (${f.scope})`).join(', ') || 'Aucun'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Projet de destination"
                size="sm"
                value={targetProjectId}
                onChange={(e) => setTargetProjectId(e.target.value)}
                options={[
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                  { value: '__new__', label: '+ Créer un nouveau projet local' },
                ]}
              />

              {targetProjectId === '__new__' && (
                <Input
                  label="Nom du nouveau projet"
                  size="sm"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="Ex. mon-app-privee"
                />
              )}
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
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
                label="Fusionner les variables .env"
              />
              <Checkbox
                size="sm"
                checked={runAuditAfter}
                onChange={(e) => setRunAuditAfter(e.target.checked)}
                label="Audit npm + CVE (OSV.dev) immédiat"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
