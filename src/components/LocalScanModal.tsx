import { useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  FolderOpen,
  FolderSearch,
  KeyRound,
  Loader2,
  Package,
  Upload,
  X,
} from 'lucide-react';
import {
  collectDroppedFiles,
  scanLocalFiles,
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
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [scanResult, setScanResult] = useState<LocalScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [targetProjectId, setTargetProjectId] = useState<string>(
    defaultProjectId || projects[0]?.id || '__new__'
  );
  const [newProjectName, setNewProjectName] = useState('');
  const [importDeps, setImportDeps] = useState(true);
  const [importEnv, setImportEnv] = useState(true);
  const [runAuditAfter, setRunAuditAfter] = useState(true);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const processCollectedFiles = async (list: Array<{ file: File; path: string }>) => {
    setError(null);
    setScanning(true);
    try {
      const result = await scanLocalFiles(list);
      if (
        result.packageJsonFiles.length === 0 &&
        result.cargoTomlFiles.length === 0 &&
        result.envFiles.length === 0
      ) {
        setError(
          'Aucun fichier package.json, Cargo.toml ou .env* détecté dans la sélection (node_modules, target et .git sont ignorés automatiquement).'
        );
        setScanResult(null);
      } else {
        setScanResult(result);
        setNewProjectName(result.detectedName || result.rootFolderName);
        // Auto-match existing project by name or slug if possible
        const needle = (result.detectedName || result.rootFolderName || '').toLowerCase();
        const matched = projects.find(
          (p) =>
            p.slug.toLowerCase() === needle ||
            p.name.toLowerCase().includes(needle) ||
            (p.npmPackage && p.npmPackage.toLowerCase() === needle)
        );
        if (matched) {
          setTargetProjectId(matched.id);
        } else if (defaultProjectId && projects.some((p) => p.id === defaultProjectId)) {
          setTargetProjectId(defaultProjectId);
        }
      }
    } catch {
      setError('Impossible de lire les fichiers sélectionnés.');
    } finally {
      setScanning(false);
    }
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
    setDragging(false);
    const collected = await collectDroppedFiles(e.dataTransfer);
    if (collected.length > 0) {
      await processCollectedFiles(collected);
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

  const npmCount = scanResult?.dependencies.filter((d) => (d.ecosystem ?? 'npm') === 'npm').length ?? 0;
  const cargoCount = scanResult?.dependencies.filter((d) => d.ecosystem === 'crates.io').length ?? 0;
  const totalEnvVars = scanResult?.envFiles.reduce((acc, f) => acc + f.vars.length, 0) ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4">
      <div className="w-full max-w-2xl rounded-lg border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <FolderSearch className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Scanner un dossier local (projets privés)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Lecture 100 % locale dans le navigateur · rien n’est envoyé sur un serveur.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
          {/* Dropzone + Pickers */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => void handleDrop(e)}
            className={`rounded-lg border border-dashed p-6 text-center transition-colors ${
              dragging
                ? 'border-zinc-900 bg-zinc-100 dark:border-zinc-200 dark:bg-zinc-800'
                : 'border-zinc-300 bg-zinc-50/70 dark:border-zinc-700 dark:bg-zinc-950/40'
            }`}
          >
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory=""
              multiple
              className="hidden"
              onChange={(e) => {
                handleFileInput(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={filesInputRef}
              type="file"
              multiple
              accept=".json,.toml,.env,.example,.sample,.template,*"
              className="hidden"
              onChange={(e) => {
                handleFileInput(e.target.files);
                e.target.value = '';
              }}
            />

            {scanning ? (
              <div className="flex flex-col items-center py-2">
                <Loader2 className="h-5 w-5 animate-spin text-zinc-600 dark:text-zinc-300" />
                <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
                  Analyse des manifestes et fichiers .env…
                </p>
              </div>
            ) : (
              <>
                <Upload className="mx-auto h-5 w-5 text-zinc-500 dark:text-zinc-400" />
                <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Glisse un dossier projet ou des fichiers ici
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Détecte automatiquement <span className="font-mono">package.json</span>,{' '}
                  <span className="font-mono">Cargo.toml</span>,{' '}
                  <span className="font-mono">.env</span>,{' '}
                  <span className="font-mono">.env.local</span>,{' '}
                  <span className="font-mono">.env.production</span> et{' '}
                  <span className="font-mono">.env.example</span>.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Sélectionner un dossier</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => filesInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>Choisir des fichiers</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {error && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {scanResult && (
            <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Dossier détecté : {scanResult.rootFolderName}
                  </p>
                  <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                    {scanResult.detectedName ? `Paquet ${scanResult.detectedName}` : 'Manifeste local'}
                    {scanResult.detectedVersion ? ` · v${scanResult.detectedVersion}` : ''}
                  </p>
                </div>
                <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                  Prêt à importer
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Package className="h-3.5 w-3.5" />
                    <span>Dépendances ({scanResult.dependencies.length})</span>
                  </div>
                  <p className="mt-1 font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {npmCount} npm · {cargoCount} Rust (Cargo.toml)
                  </p>
                  <p className="mt-1 truncate font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                    {[...scanResult.packageJsonFiles, ...scanResult.cargoTomlFiles].join(', ') || 'Aucun'}
                  </p>
                </div>

                <div className="rounded-md border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Fichiers .env ({scanResult.envFiles.length})</span>
                  </div>
                  <p className="mt-1 font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {totalEnvVars} variable{totalEnvVars > 1 ? 's' : ''} extraite{totalEnvVars > 1 ? 's' : ''}
                  </p>
                  <p className="mt-1 truncate font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                    {scanResult.envFiles.map((f) => `${f.path} (${f.scope})`).join(', ') || 'Aucun'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Projet de destination
                  </label>
                  <select
                    value={targetProjectId}
                    onChange={(e) => setTargetProjectId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="__new__">+ Créer un nouveau projet local</option>
                  </select>
                </div>

                {targetProjectId === '__new__' && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Nom du nouveau projet
                    </label>
                    <input
                      type="text"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="Ex. mon-app-privee"
                      className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs text-zinc-700 dark:text-zinc-300">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={importDeps}
                    onChange={(e) => setImportDeps(e.target.checked)}
                    className="rounded border-zinc-300"
                  />
                  <span>Importer les dépendances</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={importEnv}
                    onChange={(e) => setImportEnv(e.target.checked)}
                    className="rounded border-zinc-300"
                  />
                  <span>Fusionner les variables .env</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={runAuditAfter}
                    onChange={(e) => setRunAuditAfter(e.target.checked)}
                    className="rounded border-zinc-300"
                  />
                  <span>Lancer l’audit npm + CVE (OSV.dev) immédiatement</span>
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Fermer
          </button>
          <button
            type="button"
            disabled={!scanResult || applying}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>{applying ? 'Import & audit…' : 'Importer dans le hub'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
