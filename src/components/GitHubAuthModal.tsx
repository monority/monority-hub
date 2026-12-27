import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Modal } from '@monority/ui/modal';
import { PasswordInput } from '@monority/ui/password-input';
import { safeExternalUrl } from '../lib/audit';
import type { GitHubConnectionStatus } from '../types';

interface GitHubAuthModalProps {
  open: boolean;
  onClose: () => void;
  status: GitHubConnectionStatus | null;
  checking: boolean;
  saving: boolean;
  onTestConnection: () => Promise<GitHubConnectionStatus | null>;
  onSaveToken: (pat: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteToken: () => Promise<void>;
}

const CREATE_PAT_URL =
  safeExternalUrl('https://github.com/settings/personal-access-tokens/new') ??
  'https://github.com/settings/tokens';

function formatNumber(n: number): string {
  return new Intl.NumberFormat('fr-FR').format(n);
}

function formatResetTime(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function sourceLabel(source?: GitHubConnectionStatus['source']): string {
  if (source === 'vault') return 'Coffre chiffré (AES-256-GCM)';
  if (source === 'env') return 'Variable d’environnement GITHUB_TOKEN';
  return 'Aucun token configuré';
}

export function GitHubAuthModal({
  open,
  onClose,
  status,
  checking,
  saving,
  onTestConnection,
  onSaveToken,
  onDeleteToken,
}: GitHubAuthModalProps) {
  const [patInput, setPatInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPatInput('');
      setLocalError(null);
      setLocalSuccess(null);
      void onTestConnection();
    } else {
      setPatInput('');
    }
  }, [open, onTestConnection]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = patInput.trim();
    if (!cleaned) return;

    setLocalError(null);
    setLocalSuccess(null);

    const res = await onSaveToken(cleaned);
    if (res.ok) {
      setPatInput('');
      setLocalSuccess('Token vérifié et enregistré dans le coffre chiffré.');
    } else {
      setLocalError(res.error || 'Token GitHub refusé.');
    }
  };

  const handleTestClick = async () => {
    setLocalError(null);
    setLocalSuccess(null);
    const refreshed = await onTestConnection();
    if (!refreshed) {
      setLocalError('Impossible de vérifier le statut GitHub.');
      return;
    }
    if (refreshed.valid && refreshed.login) {
      setLocalSuccess(`Connexion vérifiée : @${refreshed.login}.`);
    } else if (refreshed.configured && refreshed.error) {
      setLocalError(refreshed.error);
    }
  };

  const handleDeleteClick = async () => {
    setLocalError(null);
    setLocalSuccess(null);
    await onDeleteToken();
    setLocalSuccess('Token supprimé du coffre.');
  };

  const resetFormatted = formatResetTime(status?.rateLimitResetAt);
  const hasQuota =
    typeof status?.rateLimitRemaining === 'number' &&
    typeof status?.rateLimitLimit === 'number';

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title="Connexion GitHub (dépôts privés)"
      description="Accès lecture seule à tes dépôts privés, releases, README, .env.example et quota 5 000 req/h."
    >
      <div className="space-y-4">
        {/* Live Connection & Quota Diagnostics */}
        <div className="rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--mr-text-primary)]">
                {status?.valid ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      Connecté en tant que{' '}
                      <span className="font-mono font-semibold">@{status.login}</span>
                    </span>
                  </>
                ) : status?.configured && status.valid === false ? (
                  <>
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>Token configuré mais refusé par GitHub</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4 shrink-0 text-[var(--mr-text-tertiary)]" />
                    <span>Mode public uniquement</span>
                  </>
                )}
              </div>

              <p className="text-xs text-[var(--mr-text-secondary)]">
                Source : <span className="font-medium">{sourceLabel(status?.source)}</span>
              </p>

              {hasQuota && (
                <p className="font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
                  Quota API :{' '}
                  <span className="font-medium text-[var(--mr-text-primary)]">
                    {formatNumber(status.rateLimitRemaining!)} / {formatNumber(status.rateLimitLimit!)}
                  </span>
                  {resetFormatted ? ` · reset à ${resetFormatted}` : ''}
                </p>
              )}

              {status?.error && !localError && (
                <p className="text-xs text-amber-600 dark:text-amber-400">{status.error}</p>
              )}
            </div>

            <Button
              size="sm"
              variant="outline"
              loading={checking}
              iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void handleTestClick()}
            >
              Tester la connexion
            </Button>
          </div>
        </div>

        {localError && <Callout size="sm" tone="danger" description={localError} />}
        {localSuccess && <Callout size="sm" tone="success" description={localSuccess} />}

        {/* Write-only Token Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <PasswordInput
            size="sm"
            label={
              status?.source === 'vault'
                ? 'Remplacer le token enregistré dans le coffre'
                : 'Personal Access Token GitHub (Fine-grained)'
            }
            value={patInput}
            onChange={(e) => setPatInput(e.target.value)}
            placeholder="github_pat_..."
            autoComplete="off"
            spellCheck={false}
          />

          <p className="flex items-start gap-1.5 text-xs text-[var(--mr-text-secondary)]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
            <span>
              Chiffré en AES-256-GCM dans ton coffre (Web et .exe portable). Jamais réaffiché en
              clair ni envoyé à des tiers — uniquement vers <code className="font-mono">api.github.com</code> en lecture seule.
            </span>
          </p>

          {status?.source === 'env' && (
            <p className="text-xs text-[var(--mr-text-tertiary)]">
              La variable <code className="font-mono">GITHUB_TOKEN</code> de ton système est utilisée
              en secours. Enregistrer un token ici la remplace dans l’application.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={saving}
                disabled={saving || !patInput.trim()}
                iconLeading={<KeyRound className="h-3.5 w-3.5" />}
              >
                Enregistrer & tester
              </Button>

              {status?.source === 'vault' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  tone="danger"
                  disabled={saving}
                  iconLeading={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => void handleDeleteClick()}
                >
                  Supprimer du coffre
                </Button>
              )}
            </div>

            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              Fermer
            </Button>
          </div>
        </form>

        {/* Minimal Read-only PAT Setup Guide */}
        <div className="space-y-2 border-t border-[var(--mr-border-subtle)] pt-3.5 text-xs text-[var(--mr-text-secondary)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-[var(--mr-text-primary)]">
              Permissions recommandées (lecture seule)
            </p>
            <a
              href={CREATE_PAT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[var(--mr-accent-solid)] hover:underline"
            >
              <span>Créer un token sur GitHub</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              <strong>Repository access</strong> : sélectionne <em>All repositories</em> (ou
              uniquement les dépôts privés à suivre).
            </li>
            <li>
              <strong>Repository permissions</strong> : active uniquement{' '}
              <code className="font-mono">Metadata: Read-only</code> et{' '}
              <code className="font-mono">Contents: Read-only</code>.
            </li>
            <li>
              Aucune permission d’écriture n’est nécessaire — le proxy bloque tout sauf les requêtes
              <code className="font-mono"> GET</code> sur l’API GitHub.
            </li>
          </ol>
        </div>
      </div>
    </Modal>
  );
}
