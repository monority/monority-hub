import { useState } from 'react';
import { Loader2, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { loginMasterPassword, setupMasterPassword } from '../lib/apiClient';

interface AuthGateProps {
  configured: boolean;
  envOverride: boolean;
  hasLocalMigrationData: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (token: string, migrated: boolean) => void;
  getMigrationSnapshot: () => Record<string, unknown>;
}

export function AuthGate({
  configured,
  envOverride,
  hasLocalMigrationData,
  darkMode,
  onToggleDarkMode,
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
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="fixed top-4 right-4">
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          aria-label="Changer de thème"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
            M
          </span>
          <div>
            <h1 className="font-display text-base font-semibold leading-tight text-zinc-900 dark:text-zinc-100">
              Monority Hub
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {configured
                ? 'Accès protégé · Serveur multi-appareils'
                : 'Première initialisation du serveur'}
            </p>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
          {configured
            ? 'Saisis ton mot de passe maître pour déverrouiller tes projets, variables .env, scans de domaines et outils serveur.'
            : 'Définis un mot de passe maître pour protéger l’accès à ton hub depuis ton PC et ton téléphone. Tu pourras aussi le remplacer via HUB_MASTER_PASSWORD en déploiement Docker.'}
        </p>

        {error && (
          <div className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Mot de passe maître
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={configured ? '••••••••••••' : 'Minimum 8 caractères'}
              autoComplete={configured ? 'current-password' : 'new-password'}
              autoFocus
              required
              className="mt-1 w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {!configured && (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Confirmer le mot de passe
                </label>
                <input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Répète le mot de passe"
                  autoComplete="new-password"
                  required
                  className="mt-1 w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              {hasLocalMigrationData && (
                <label className="flex items-start gap-2 pt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  <input
                    type="checkbox"
                    checked={migrateLocal}
                    onChange={(e) => setMigrateLocal(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>Importer automatiquement mes données déjà enregistrées dans ce navigateur</span>
                </label>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={busy || !password}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : configured ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>
              {busy
                ? 'Vérification…'
                : configured
                  ? 'Déverrouiller le hub'
                  : 'Créer le mot de passe et ouvrir'}
            </span>
          </button>
        </form>

        <p className="mt-4 text-[11px] text-zinc-400 dark:text-zinc-500">
          {envOverride
            ? 'Protégé par variable serveur HUB_MASTER_PASSWORD · session conservée uniquement en mémoire.'
            : 'Mot de passe haché par scrypt sur le serveur · session conservée uniquement en mémoire.'}
        </p>
      </div>
    </div>
  );
}
