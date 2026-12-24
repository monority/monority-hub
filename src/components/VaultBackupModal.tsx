import { useRef, useState } from 'react';
import { Download, Lock, ShieldCheck, Unlock, Upload, X } from 'lucide-react';
import {
  decryptVaultData,
  encryptVaultData,
  isEncryptedVaultPayload,
  type EncryptedVaultEnvelope,
} from '../lib/cryptoVault';

interface VaultBackupModalProps {
  open: boolean;
  onClose: () => void;
  getFullSnapshot: () => Record<string, unknown>;
  onExportSanitizedJson: () => void;
  onRestoreSnapshot: (data: Record<string, unknown>, sourceLabel: string) => void;
}

export function VaultBackupModal({
  open,
  onClose,
  getFullSnapshot,
  onExportSanitizedJson,
  onRestoreSnapshot,
}: VaultBackupModalProps) {
  const [tab, setTab] = useState<'export' | 'import'>('export');

  // Export state
  const [exportPass, setExportPass] = useState('');
  const [exportConfirm, setExportConfirm] = useState('');
  const [exportBusy, setExportBusy] = useState(false);

  // Import state
  const [pendingEnvelope, setPendingEnvelope] = useState<EncryptedVaultEnvelope | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importBusy, setImportBusy] = useState(false);

  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusOk, setStatusOk] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleEncryptedExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setStatusOk(null);

    if (exportPass.length < 8) {
      setStatusError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (exportPass !== exportConfirm) {
      setStatusError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setExportBusy(true);
    try {
      const envelope = await encryptVaultData(getFullSnapshot(), exportPass);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `monority-hub-${new Date().toISOString().slice(0, 10)}.monority-vault.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportPass('');
      setExportConfirm('');
      setStatusOk('Archive chiffrée AES-256-GCM téléchargée (secrets .env inclus).');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Erreur lors du chiffrement.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleSelectImportFile = async (file?: File) => {
    if (!file) return;
    setStatusError(null);
    setStatusOk(null);
    setPendingEnvelope(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;

      if (isEncryptedVaultPayload(parsed)) {
        setPendingEnvelope(parsed);
        setPendingFileName(file.name);
        setImportPass('');
        return;
      }

      if (parsed && typeof parsed === 'object') {
        onRestoreSnapshot(parsed as Record<string, unknown>, file.name);
        onClose();
        return;
      }

      setStatusError('Format de fichier non reconnu.');
    } catch {
      setStatusError('Fichier JSON invalide ou corrompu.');
    }
  };

  const handleDecryptAndRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEnvelope) return;
    setStatusError(null);
    setImportBusy(true);
    try {
      const decrypted = await decryptVaultData<Record<string, unknown>>(
        pendingEnvelope,
        importPass
      );
      setImportPass('');
      setPendingEnvelope(null);
      onRestoreSnapshot(decrypted, pendingFileName);
      onClose();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Impossible de déchiffrer.');
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4">
      <div className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Coffre & Sauvegarde locale
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Chiffrement natif PBKDF2-SHA256 + AES-256-GCM dans ton navigateur.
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

        <div className="border-b border-zinc-200 px-5 pt-3 dark:border-zinc-800">
          <div className="flex gap-4 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setTab('export');
                setStatusError(null);
                setStatusOk(null);
              }}
              className={`border-b-2 pb-2.5 transition-colors ${
                tab === 'export'
                  ? 'border-zinc-900 text-zinc-900 dark:border-zinc-100 dark:text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              Exporter une sauvegarde
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('import');
                setStatusError(null);
                setStatusOk(null);
              }}
              className={`border-b-2 pb-2.5 transition-colors ${
                tab === 'import'
                  ? 'border-zinc-900 text-zinc-900 dark:border-zinc-100 dark:text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              Restaurer une sauvegarde
            </button>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {statusError && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {statusError}
            </div>
          )}
          {statusOk && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{statusOk}</span>
            </div>
          )}

          {tab === 'export' ? (
            <div className="space-y-5">
              <form onSubmit={(e) => void handleEncryptedExport(e)} className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Sauvegarde complète chiffrée (recommandée)
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Inclut tous tes projets, mods, services, runbooks, checklists et valeurs secrètes .env, chiffrés par ton mot de passe.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="password"
                    value={exportPass}
                    onChange={(e) => setExportPass(e.target.value)}
                    placeholder="Mot de passe (8+ car.)"
                    autoComplete="new-password"
                    className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <input
                    type="password"
                    value={exportConfirm}
                    onChange={(e) => setExportConfirm(e.target.value)}
                    placeholder="Confirmer le mot de passe"
                    autoComplete="new-password"
                    className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>

                <button
                  type="submit"
                  disabled={exportBusy || !exportPass || !exportConfirm}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>
                    {exportBusy
                      ? 'Chiffrement en cours…'
                      : 'Télécharger la sauvegarde chiffrée (.monority-vault.json)'}
                  </span>
                </button>
              </form>

              <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      Export JSON léger (sans secrets .env)
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Utile pour partager la structure sans aucune clé secrète.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onExportSanitizedJson();
                      setStatusOk('Sauvegarde JSON sans secrets téléchargée.');
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Exporter sans secrets</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleSelectImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-center hover:bg-zinc-100/70 dark:border-zinc-700 dark:bg-zinc-950/40 dark:hover:bg-zinc-800/40"
              >
                <Upload className="h-5 w-5 text-zinc-500" />
                <p className="mt-2 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  Choisir un fichier .monority-vault.json ou .json
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Les archives chiffrées te demanderont ton mot de passe avant restauration.
                </p>
              </button>

              {pendingEnvelope && (
                <form
                  onSubmit={(e) => void handleDecryptAndRestore(e)}
                  className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950/60"
                >
                  <div>
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Archive chiffrée détectée : {pendingFileName}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Saisis le mot de passe utilisé lors de l’export pour déchiffrer tes données.
                    </p>
                  </div>
                  <input
                    type="password"
                    value={importPass}
                    onChange={(e) => setImportPass(e.target.value)}
                    placeholder="Mot de passe du coffre"
                    autoFocus
                    className="w-full rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={importBusy || !importPass}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    <span>{importBusy ? 'Déchiffrement…' : 'Déchiffrer et restaurer'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
