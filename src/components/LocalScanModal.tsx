import { useEffect, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  FolderOpen,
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

  useEffect(() => {
    if (open) {
      setTargetProjectId(defaultProjectId || projects[0]?.id || '__new__');
      setError(null);
    }
  }, [open, defaultProjectId, projects]);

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
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title="Scanner un dossier local (PC)"
      description="Lecture 100 % locale dans le navigateur · compare ta version PC, tes dépendances et tes .env avec GitHub."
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
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => void handleDrop(e)}
          className={`rounded-lg border border-dashed p-6 text-center transition-colors ${
            dragging
              ? 'border-[var(--mr-accent-solid)] bg-[var(--mr-bg-sunken)]'
              : 'border-[var(--mr-border-control)] bg-[var(--mr-bg-sunken)]'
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
              <Spinner size="md" label="Analyse en cours" />
              <p className="mt-2 text-xs text-[var(--mr-text-secondary)]">
                Analyse des manifestes et fichiers .env…
              </p>
            </div>
          ) : (
            <>
              <Upload className="mx-auto h-5 w-5 text-[var(--mr-text-secondary)]" />
              <p className="mt-2 text-sm font-medium text-[var(--mr-text-primary)]">
                Glisse un dossier projet ou des fichiers ici
              </p>
              <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">
                Détecte automatiquement <span className="font-mono">package.json</span>,{' '}
                <span className="font-mono">Cargo.toml</span>,{' '}
                <span className="font-mono">.env</span>,{' '}
                <span className="font-mono">.env.local</span>,{' '}
                <span className="font-mono">.env.production</span> et{' '}
                <span className="font-mono">.env.example</span>.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  iconLeading={<FolderOpen className="h-3.5 w-3.5" />}
                  onClick={() => folderInputRef.current?.click()}
                >
                  Sélectionner un dossier
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  iconLeading={<FileCode2 className="h-3.5 w-3.5" />}
                  onClick={() => filesInputRef.current?.click()}
                >
                  Choisir des fichiers
                </Button>
              </div>
            </>
          )}
        </div>

        {error && <Callout size="sm" tone="danger" description={error} />}

        {scanResult && (
          <div className="space-y-4 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  Dossier détecté : {scanResult.rootFolderName}
                </p>
                <p className="font-mono text-xs text-[var(--mr-text-secondary)]">
                  {scanResult.detectedName ? `Paquet ${scanResult.detectedName}` : 'Manifeste local'}
                  {scanResult.detectedVersion ? ` · v${scanResult.detectedVersion}` : ''}
                </p>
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
                  {totalEnvVars} variable{totalEnvVars > 1 ? 's' : ''} extraite{totalEnvVars > 1 ? 's' : ''}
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
