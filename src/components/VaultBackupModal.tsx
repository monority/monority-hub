import { useEffect, useRef, useState } from 'react';
import { Download, Lock, Unlock, Upload } from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Modal } from '@monority/ui/modal';
import { PasswordInput } from '@monority/ui/password-input';
import { Tabs } from '@monority/ui/tabs';
import { isTauriRuntime } from '../lib/apiClient';
import {
  decryptVaultData,
  encryptVaultData,
  isEncryptedVaultPayload,
  type EncryptedVaultEnvelope,
} from '../lib/cryptoVault';

interface VaultBackupModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'export' | 'import';
  migrationContext?: boolean;
  getFullSnapshot: () => Record<string, unknown>;
  onExportSanitizedJson: () => void;
  onRestoreSnapshot: (data: Record<string, unknown>, sourceLabel: string) => void;
}

export function VaultBackupModal({
  open,
  onClose,
  initialTab = 'export',
  migrationContext = false,
  getFullSnapshot,
  onExportSanitizedJson,
  onRestoreSnapshot,
}: VaultBackupModalProps) {
  const isDesktop = isTauriRuntime();
  const [tab, setTab] = useState<'export' | 'import'>(initialTab);
  const [exportPass, setExportPass] = useState('');
  const [exportConfirm, setExportConfirm] = useState('');
  const [exportBusy, setExportBusy] = useState(false);

  const [pendingEnvelope, setPendingEnvelope] = useState<EncryptedVaultEnvelope | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importBusy, setImportBusy] = useState(false);

  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusOk, setStatusOk] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setStatusError(null);
      setStatusOk(null);
    } else {
      setExportPass('');
      setExportConfirm('');
      setImportPass('');
      setPendingEnvelope(null);
      setPendingFileName('');
    }
  }, [open, initialTab]);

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
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title={migrationContext ? 'Migration chiffrée Web ↔ Desktop' : 'Coffre & Sauvegarde locale'}
      description="Chiffrement natif PBKDF2-SHA256 + AES-256-GCM dans ton navigateur."
    >
      <div className="space-y-4">
        {migrationContext && (
          <Callout
            size="sm"
            tone="neutral"
            description={
              isDesktop
                ? 'Mode Desktop Rust (Argon2id) détecté : importe l’archive .monority-vault.json exportée depuis la version Web pour récupérer tes projets et secrets .env.'
                : 'Mode Web Express (scrypt) détecté : télécharge une archive chiffrée .monority-vault.json ci-dessous, puis importe-la depuis le bouton « Migrer Web ↔ Desktop » de l’app Desktop Rust.'
            }
          />
        )}

        <Tabs
          size="sm"
          value={tab}
          onValueChange={(v) => {
            setTab(v as 'export' | 'import');
            setStatusError(null);
            setStatusOk(null);
          }}
          items={[
            { value: 'export', label: 'Exporter une sauvegarde' },
            { value: 'import', label: 'Restaurer une sauvegarde' },
          ]}
        />

        {statusError && <Callout size="sm" tone="danger" description={statusError} />}
        {statusOk && <Callout size="sm" tone="success" description={statusOk} />}

        {tab === 'export' ? (
          <div className="space-y-5">
            <form onSubmit={(e) => void handleEncryptedExport(e)} className="space-y-3">
              <div>
                <p className="text-xs font-semibold text-[var(--mr-text-primary)]">
                  Sauvegarde complète chiffrée (recommandée)
                </p>
                <p className="mt-0.5 text-xs text-[var(--mr-text-secondary)]">
                  Inclut tous tes projets, mods, services, runbooks, checklists et valeurs secrètes .env.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <PasswordInput
                  size="sm"
                  value={exportPass}
                  onChange={(e) => setExportPass(e.target.value)}
                  placeholder="Mot de passe (8+ car.)"
                  autoComplete="new-password"
                />
                <PasswordInput
                  size="sm"
                  value={exportConfirm}
                  onChange={(e) => setExportConfirm(e.target.value)}
                  placeholder="Confirmer le mot de passe"
                  autoComplete="new-password"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                fullWidth
                loading={exportBusy}
                disabled={exportBusy || !exportPass || !exportConfirm}
                iconLeading={<Lock className="h-3.5 w-3.5" />}
              >
                {exportBusy
                  ? 'Chiffrement en cours…'
                  : 'Télécharger la sauvegarde chiffrée (.monority-vault.json)'}
              </Button>
            </form>

            <div className="border-t border-[var(--mr-border-subtle)] pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-medium text-[var(--mr-text-primary)]">
                    Export JSON léger (sans secrets .env)
                  </p>
                  <p className="text-[11px] text-[var(--mr-text-secondary)]">
                    Utile pour partager la structure sans aucune clé secrète.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  iconLeading={<Download className="h-3.5 w-3.5" />}
                  onClick={() => {
                    onExportSanitizedJson();
                    setStatusOk('Sauvegarde JSON sans secrets téléchargée.');
                  }}
                >
                  Exporter sans secrets
                </Button>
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
              className="flex w-full flex-col items-center justify-center rounded-lg border border-dashed border-[var(--mr-border-control)] bg-[var(--mr-bg-sunken)] px-4 py-6 text-center transition-colors hover:border-[var(--mr-accent-solid)]"
            >
              <Upload className="h-5 w-5 text-[var(--mr-text-secondary)]" />
              <p className="mt-2 text-xs font-medium text-[var(--mr-text-primary)]">
                Choisir un fichier .monority-vault.json ou .json
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--mr-text-secondary)]">
                Les archives chiffrées te demanderont ton mot de passe avant restauration.
              </p>
            </button>

            {pendingEnvelope && (
              <form
                onSubmit={(e) => void handleDecryptAndRestore(e)}
                className="space-y-3 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-4"
              >
                <div>
                  <p className="text-xs font-semibold text-[var(--mr-text-primary)]">
                    Archive chiffrée détectée : {pendingFileName}
                  </p>
                  <p className="text-[11px] text-[var(--mr-text-secondary)]">
                    Saisis le mot de passe utilisé lors de l’export pour déchiffrer tes données.
                  </p>
                </div>
                <PasswordInput
                  size="sm"
                  value={importPass}
                  onChange={(e) => setImportPass(e.target.value)}
                  placeholder="Mot de passe du coffre"
                  autoFocus
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  fullWidth
                  loading={importBusy}
                  disabled={importBusy || !importPass}
                  iconLeading={<Unlock className="h-3.5 w-3.5" />}
                >
                  {importBusy ? 'Déchiffrement…' : 'Déchiffrer et restaurer'}
                </Button>
              </form>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
