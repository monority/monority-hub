import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { LogoMark } from '@monority/ui/logo-mark';
import { PasswordInput } from '@monority/ui/password-input';
import { isTauriRuntime, loginMasterPassword, setupMasterPassword } from '../lib/apiClient';
import { HUB_BUILD_LABEL } from '../lib/buildInfo';
import { ThemePicker } from './ThemePicker';

interface AuthGateProps {
  configured: boolean;
  envOverride: boolean;
  hasLocalMigrationData: boolean;
  onAuthenticated: (token: string, migrated: boolean) => void;
  getMigrationSnapshot: () => Record<string, unknown>;
}

export function AuthGate({
  configured,
  envOverride,
  hasLocalMigrationData,
  onAuthenticated,
  getMigrationSnapshot,
}: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [migrateLocal, setMigrateLocal] = useState(hasLocalMigrationData);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!configured) {
      if (password.length < 8) {
        setError('Choisis un mot de passe d’au moins 8 caractères.');
        return;
      }
      if (password !== confirm) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
      setBusy(true);
      const res = await setupMasterPassword(
        password,
        migrateLocal ? getMigrationSnapshot() : undefined
      );
      setBusy(false);
      if (res.error || !res.data?.token) {
        setError(res.error || 'Impossible d’initialiser le mot de passe.');
        return;
      }
      setPassword('');
      setConfirm('');
      onAuthenticated(res.data.token, migrateLocal);
      return;
    }

    if (!password) return;
    setBusy(true);
    const res = await loginMasterPassword(password);
    setBusy(false);
    if (res.error || !res.data?.token) {
      setError(res.error || 'Mot de passe incorrect.');
      return;
    }
    setPassword('');
    onAuthenticated(res.data.token, false);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--mr-bg-canvas)] px-4 py-12 text-[var(--mr-text-primary)]">
      <div className="fixed top-4 right-4">
        <ThemePicker />
      </div>

      <Card padding="lg" className="w-full max-w-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-primary)]">
            <LogoMark variant="current" size={20} label="Monority" />
          </div>
          <div>
            <h1 className="font-display text-base font-semibold leading-tight text-[var(--mr-text-primary)]">
              Monority Hub
            </h1>
            <p className="text-xs text-[var(--mr-text-secondary)]">
              {configured
                ? 'Accès protégé · Serveur multi-appareils'
                : 'Première initialisation du serveur'}
            </p>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-[var(--mr-text-secondary)]">
          {configured
            ? 'Saisis ton mot de passe maître pour déverrouiller tes projets, ton coffre .env chiffré, tes scans de domaines et tes outils.'
            : 'Définis un mot de passe maître pour protéger l’accès à ton hub depuis ton PC et ton téléphone. Tu pourras aussi le remplacer via HUB_MASTER_PASSWORD en Docker.'}
        </p>

        {error && <Callout size="sm" tone="danger" description={error} />}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <PasswordInput
            label="Mot de passe maître"
            size="sm"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={configured ? '••••••••••••' : 'Minimum 8 caractères'}
            autoComplete={configured ? 'current-password' : 'new-password'}
            autoFocus
            required
          />

          {!configured && (
            <>
              <PasswordInput
                label="Confirmer le mot de passe"
                size="sm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Répète le mot de passe"
                autoComplete="new-password"
                required
              />

              {hasLocalMigrationData && (
                <Checkbox
                  size="sm"
                  checked={migrateLocal}
                  onChange={(e) => setMigrateLocal(e.target.checked)}
                  label="Importer automatiquement mes données déjà enregistrées dans ce navigateur"
                />
              )}
            </>
          )}

          <Button
            type="submit"
            variant="primary"
            size="md"
            fullWidth
            loading={busy}
            disabled={busy || !password}
            iconLeading={
              configured ? <Lock className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />
            }
          >
            {busy
              ? 'Vérification…'
              : configured
                ? 'Déverrouiller le hub'
                : 'Créer le mot de passe et ouvrir'}
          </Button>
        </form>

        <div className="space-y-2 border-t border-[var(--mr-border-subtle)] pt-3">
          <p className="text-[11px] leading-relaxed text-[var(--mr-text-tertiary)]">
            {isTauriRuntime()
              ? 'Backend natif Rust · Mot de passe haché Argon2id · variables .env chiffrées AES-256-GCM sur disque.'
              : envOverride
                ? 'Protégé par HUB_MASTER_PASSWORD · variables .env chiffrées AES-256-GCM sur le disque.'
                : 'Mot de passe haché par scrypt · variables .env chiffrées AES-256-GCM sur le disque.'}
          </p>
          <div className="flex items-center justify-between text-[11px] text-[var(--mr-text-tertiary)]">
            <span>Version active</span>
            <span className="font-mono font-medium tabular-nums text-[var(--mr-text-secondary)]">
              Build {HUB_BUILD_LABEL}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
