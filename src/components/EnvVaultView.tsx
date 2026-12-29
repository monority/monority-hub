import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileUp,
  FolderSearch,
  KeyRound,
  Plus,
  Trash2,
} from 'lucide-react';
import { Badge } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { CopyButton } from '@monority/ui/copy-button';
import { EmptyState } from '@monority/ui/empty-state';
import { IconButton } from '@monority/ui/icon-button';
import { Input } from '@monority/ui/input';
import { Modal } from '@monority/ui/modal';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Textarea } from '@monority/ui/textarea';
import { Tooltip } from '@monority/ui/tooltip';
import {
  formatEnvExport,
  isLikelySecretKey,
  mergeParsedEnvVars,
  parseEnvFileContent,
} from '../lib/audit';
import { createUniqueId } from '../lib/id';
import type { EnvScope, EnvVarEntry, GitHubConnectionStatus, RepoEntry } from '../types';

interface EnvVaultViewProps {
  projects: RepoEntry[];
  envVars: EnvVarEntry[];
  githubStatus?: GitHubConnectionStatus | null;
  onSetEnvVars: (next: EnvVarEntry[]) => void;
  onPullEnvFromGitHub: (projectId: string) => void;
  onOpenLocalScanner: (projectId?: string) => void;
  onOpenVaultMigration: () => void;
  onOpenGitHubAuth: () => void;
}

const SCOPES: EnvScope[] = ['local', 'dev', 'staging', 'prod'];
const SCOPE_OPTIONS = SCOPES.map((s) => ({ value: s, label: s }));

export function EnvVaultView({
  projects,
  envVars,
  onSetEnvVars,
  onPullEnvFromGitHub,
  onOpenLocalScanner,
  onOpenVaultMigration,
}: EnvVaultViewProps) {
  const [viewMode, setViewMode] = useState<'list' | 'diff'>('list');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | EnvScope>('all');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [onlyEmptySecrets, setOnlyEmptySecrets] = useState(false);
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Single add form
  const [newProjectId, setNewProjectId] = useState(projects[0]?.id ?? '');
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newScope, setNewScope] = useState<EnvScope>('local');
  const [newRequired, setNewRequired] = useState(true);
  const [newNote, setNewNote] = useState('');

  // Bulk import form
  const [importProjectId, setImportProjectId] = useState(projects[0]?.id ?? '');
  const [importScope, setImportScope] = useState<EnvScope>('local');
  const [importTemplateOnly, setImportTemplateOnly] = useState(false);
  const [rawEnvText, setRawEnvText] = useState('');

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const projectOptions = useMemo(
    () => projects.map((p) => ({ value: p.id, label: p.name })),
    [projects]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return envVars.filter((e) => {
      if (projectFilter !== 'all' && e.projectId !== projectFilter) return false;
      if (scopeFilter !== 'all' && e.scope !== scopeFilter) return false;
      if (onlyMissing && !(e.required && !e.configured)) return false;
      if (onlyEmptySecrets && !(e.isSecret && (!e.configured || !e.value.trim()))) return false;
      if (q) {
        const projName = projectMap.get(e.projectId)?.name.toLowerCase() ?? '';
        return (
          e.key.toLowerCase().includes(q) ||
          (e.note ?? '').toLowerCase().includes(q) ||
          projName.includes(q)
        );
      }
      return true;
    });
  }, [envVars, projectFilter, scopeFilter, onlyMissing, onlyEmptySecrets, search, projectMap]);

  const diffRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<
      string,
      {
        projectId: string;
        key: string;
        isSecret: boolean;
        scopes: Partial<Record<EnvScope, EnvVarEntry>>;
      }
    >();

    for (const entry of envVars) {
      if (projectFilter !== 'all' && entry.projectId !== projectFilter) continue;
      if (q) {
        const projName = projectMap.get(entry.projectId)?.name.toLowerCase() ?? '';
        if (!entry.key.toLowerCase().includes(q) && !projName.includes(q)) continue;
      }
      const compound = `${entry.projectId}::${entry.key}`;
      const existing = map.get(compound) ?? {
        projectId: entry.projectId,
        key: entry.key,
        isSecret: entry.isSecret,
        scopes: {},
      };
      existing.scopes[entry.scope] = entry;
      existing.isSecret = existing.isSecret || entry.isSecret;
      map.set(compound, existing);
    }

    const rows = Array.from(map.values()).map((row) => {
      const presentScopes = SCOPES.filter((s) => Boolean(row.scopes[s]));
      const configuredScopes = SCOPES.filter((s) => row.scopes[s]?.configured);
      const hasDrift =
        presentScopes.length > 0 &&
        (presentScopes.length < 2 || configuredScopes.length !== presentScopes.length);
      return { ...row, hasDrift };
    });

    const out = onlyMissing ? rows.filter((r) => r.hasDrift) : rows;
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }, [envVars, projectFilter, search, onlyMissing, projectMap]);

  const missingRequiredCount = useMemo(
    () => envVars.filter((e) => e.required && !e.configured).length,
    [envVars]
  );

  const emptySecretsCount = useMemo(
    () => envVars.filter((e) => e.isSecret && (!e.configured || !e.value.trim())).length,
    [envVars]
  );

  const envBlockCopyText = useMemo(() => formatEnvExport(filtered, true), [filtered]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleUpdateVar = (id: string, patch: Partial<EnvVarEntry>) => {
    onSetEnvVars(
      envVars.map((e) =>
        e.id === id ? { ...e, ...patch, updatedAt: new Date().toISOString() } : e
      )
    );
  };

  const handleDeleteVar = (id: string) => {
    onSetEnvVars(envVars.filter((e) => e.id !== id));
  };

  const handleQuickAddScope = (
    projectId: string,
    key: string,
    scope: EnvScope,
    isSecret: boolean
  ) => {
    const newEntry: EnvVarEntry = {
      id: createUniqueId(`env-${projectId}-${scope}-${key}`),
      projectId,
      key,
      value: '',
      scope,
      required: scope === 'prod',
      isSecret,
      configured: false,
      updatedAt: new Date().toISOString(),
    };
    onSetEnvVars([newEntry, ...envVars]);
  };

  const handleAddSingle = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = newKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const targetProject = newProjectId || projects[0]?.id || '';
    if (!cleanKey || !targetProject) return;
    const entry: EnvVarEntry = {
      id: createUniqueId(`env-${targetProject}-${newScope}-${cleanKey}`),
      projectId: targetProject,
      key: cleanKey,
      value: newValue,
      scope: newScope,
      required: newRequired,
      isSecret: isLikelySecretKey(cleanKey),
      configured: newValue.trim().length > 0,
      note: newNote.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    onSetEnvVars([entry, ...envVars]);
    setNewKey('');
    setNewValue('');
    setNewNote('');
    setAddModalOpen(false);
  };

  const handleBulkImport = (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject = importProjectId || projects[0]?.id || '';
    if (!targetProject || !rawEnvText.trim()) return;
    const parsed = parseEnvFileContent(rawEnvText);
    if (parsed.length === 0) return;
    onSetEnvVars(
      mergeParsedEnvVars(envVars, parsed, targetProject, importScope, importTemplateOnly)
    );
    setRawEnvText('');
    setImportModalOpen(false);
  };

  const handleDownloadEnv = (includeValues: boolean) => {
    const content = formatEnvExport(filtered, includeValues);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = includeValues ? '.env' : '.env.example';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader size="sm">
        <PageHeaderMain>
          <PageHeaderTitle>Coffre .env</PageHeaderTitle>
          <PageHeaderDescription>
            {envVars.length} variable{envVars.length > 1 ? 's' : ''} chiffrée
            {envVars.length > 1 ? 's' : ''} AES-256-GCM
            {missingRequiredCount > 0
              ? ` · ${missingRequiredCount} requise${missingRequiredCount > 1 ? 's' : ''} manquante${missingRequiredCount > 1 ? 's' : ''}`
              : ''}
            {emptySecretsCount > 0
              ? ` · ${emptySecretsCount} secret${emptySecretsCount > 1 ? 's' : ''} vide${emptySecretsCount > 1 ? 's' : ''}`
              : ''}
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          <Button
            size="sm"
            variant="outline"
            iconLeading={<FileUp className="h-3.5 w-3.5" />}
            onClick={() => setImportModalOpen(true)}
          >
            Importer
          </Button>
          <Button
            size="sm"
            variant="primary"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setAddModalOpen(true)}
          >
            Ajouter
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {/* Clean single-row filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-56">
            <SearchField
              size="sm"
              clearable
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Chercher une clé…"
            />
          </div>
          <Select
            size="sm"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            options={[{ value: 'all', label: 'Tous les projets' }, ...projectOptions]}
          />
          {viewMode === 'list' && (
            <Select
              size="sm"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as 'all' | EnvScope)}
              options={[{ value: 'all', label: 'Tous env' }, ...SCOPE_OPTIONS]}
            />
          )}
          <Checkbox
            size="sm"
            checked={onlyMissing}
            onChange={(e) => setOnlyMissing(e.target.checked)}
            label={viewMode === 'list' ? 'Manquantes' : 'Écarts'}
          />
          {viewMode === 'list' && (
            <Checkbox
              size="sm"
              checked={onlyEmptySecrets}
              onChange={(e) => setOnlyEmptySecrets(e.target.checked)}
              label={`Secrets vides${emptySecretsCount > 0 ? ` (${emptySecretsCount})` : ''}`}
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            size="sm"
            value={viewMode}
            onValueChange={(v) => setViewMode(v as 'list' | 'diff')}
            options={[
              { value: 'list', label: 'Liste' },
              { value: 'diff', label: 'Matrice' },
            ]}
          />
          {filtered.length > 0 && (
            <>
              <CopyButton
                value={envBlockCopyText}
                label="Copier bloc .env"
                copiedLabel="Bloc copié"
                size="sm"
                variant="outline"
              />
              <Tooltip content="Télécharger .env.example (sans secrets)">
                <IconButton
                  label="Exporter .env.example"
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadEnv(false)}
                >
                  <Download className="h-3.5 w-3.5" />
                </IconButton>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      {/* Main content: List or Matrix */}
      <Card padding="none" className="overflow-hidden">
        {viewMode === 'list' ? (
          filtered.length === 0 ? (
            <div className="p-10">
              <EmptyState
                icon={<KeyRound className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                title="Aucune variable trouvée"
                description="Ajoute une variable, importe un fichier .env ou scanne un dossier local."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                      onClick={() => onOpenLocalScanner()}
                    >
                      Scanner PC
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      iconLeading={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => setAddModalOpen(true)}
                    >
                      Ajouter une variable
                    </Button>
                  </div>
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--mr-border-subtle)]">
              {filtered.map((entry) => {
                const revealed = revealedIds.has(entry.id) || !entry.isSecret;
                const projName = projectMap.get(entry.projectId)?.name ?? 'Projet';
                return (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 sm:w-64">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-[var(--mr-text-primary)]">
                          {entry.key}
                        </span>
                        {entry.required && !entry.configured && (
                          <Badge size="sm" variant="subtle" tone="danger">
                            Manquante
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--mr-text-tertiary)]">
                        {projName} · {entry.scope}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-1 items-center gap-1.5">
                      <div className="flex-1">
                        <Input
                          size="sm"
                          type={revealed ? 'text' : 'password'}
                          value={entry.value}
                          onChange={(e) => {
                            const val = e.target.value;
                            handleUpdateVar(entry.id, {
                              value: val,
                              configured: val.trim().length > 0,
                            });
                          }}
                          placeholder={entry.required ? 'Valeur requise…' : 'Optionnel…'}
                          className="font-mono text-xs"
                        />
                      </div>

                      {entry.isSecret && (
                        <Tooltip content={revealed ? 'Masquer' : 'Afficher'}>
                          <IconButton
                            label={revealed ? 'Masquer' : 'Afficher'}
                            size="sm"
                            variant="ghost"
                            onClick={() => toggleReveal(entry.id)}
                          >
                            {revealed ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </IconButton>
                        </Tooltip>
                      )}

                      {entry.value && <CopyButton value={entry.value} size="sm" variant="ghost" />}

                      <Tooltip content="Supprimer">
                        <IconButton
                          label="Supprimer cette variable"
                          size="sm"
                          variant="ghost"
                          tone="danger"
                          onClick={() => handleDeleteVar(entry.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </Tooltip>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : diffRows.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-[var(--mr-text-secondary)]">
            Aucune variable à comparer dans cette sélection.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/45 text-[var(--mr-text-secondary)]">
                <tr>
                  <th className="px-5 py-3 font-medium">Variable</th>
                  {SCOPES.map((s) => (
                    <th key={s} className="px-4 py-3 text-center font-mono font-medium">
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                {diffRows.map((row) => {
                  const projName = projectMap.get(row.projectId)?.name ?? 'Projet';
                  return (
                    <tr key={`${row.projectId}-${row.key}`}>
                      <td className="px-5 py-3">
                        <p className="font-mono font-medium text-[var(--mr-text-primary)]">
                          {row.key}
                        </p>
                        <p className="text-[11px] text-[var(--mr-text-tertiary)]">{projName}</p>
                      </td>
                      {SCOPES.map((scope) => {
                        const cell = row.scopes[scope];
                        return (
                          <td key={scope} className="px-4 py-3 text-center">
                            {cell ? (
                              cell.configured ? (
                                <CheckCircle2
                                  className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400"
                                  aria-label="Configurée"
                                />
                              ) : (
                                <Badge size="sm" variant="subtle" tone="warning">
                                  Vide
                                </Badge>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  handleQuickAddScope(row.projectId, row.key, scope, row.isSecret)
                                }
                                className="rounded px-2 py-0.5 text-[11px] text-[var(--mr-text-tertiary)] transition-colors hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]"
                              >
                                + Ajouter
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Quiet footer link for encrypted backup transfer */}
      <div className="flex items-center justify-between text-xs text-[var(--mr-text-tertiary)]">
        <span>Toutes les valeurs sont chiffrées sur disque (AES-256-GCM).</span>
        <button
          type="button"
          onClick={onOpenVaultMigration}
          className="transition-colors hover:text-[var(--mr-text-primary)]"
        >
          Transférer le coffre (PC ↔ Web) →
        </button>
      </div>

      {/* Add Single Variable Modal */}
      <Modal
        open={addModalOpen}
        onOpenChange={(next) => {
          if (!next) setAddModalOpen(false);
        }}
        onClose={() => setAddModalOpen(false)}
        title="Ajouter une variable .env"
        description="Stockée dans ton coffre chiffré AES-256-GCM."
      >
        <form onSubmit={handleAddSingle} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Projet"
              size="sm"
              value={newProjectId || projects[0]?.id || ''}
              onChange={(e) => setNewProjectId(e.target.value)}
              options={projectOptions}
            />
            <Select
              label="Environnement"
              size="sm"
              value={newScope}
              onChange={(e) => setNewScope(e.target.value as EnvScope)}
              options={SCOPE_OPTIONS}
            />
          </div>
          <Input
            label="Clé"
            size="sm"
            required
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="STRIPE_SECRET_KEY"
            className="font-mono"
          />
          <Input
            label="Valeur"
            size="sm"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="Laisse vide pour la marquer comme à compléter"
            className="font-mono"
          />
          <Input
            label="Note (optionnel)"
            size="sm"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Ex. Compte prod"
          />
          <Checkbox
            size="sm"
            checked={newRequired}
            onChange={(e) => setNewRequired(e.target.checked)}
            label="Variable requise (alerte sur l’Accueil si vide)"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAddModalOpen(false)}
            >
              Annuler
            </Button>
            <Button type="submit" size="sm" variant="primary">
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Import Modal */}
      <Modal
        open={importModalOpen}
        onOpenChange={(next) => {
          if (!next) setImportModalOpen(false);
        }}
        onClose={() => setImportModalOpen(false)}
        title="Importer des variables .env"
        description="Colle un fichier .env, récupère .env.example depuis GitHub ou scanne un dossier PC."
      >
        <div className="space-y-4">
          <form onSubmit={handleBulkImport} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Projet cible"
                size="sm"
                value={importProjectId || projects[0]?.id || ''}
                onChange={(e) => setImportProjectId(e.target.value)}
                options={projectOptions}
              />
              <Select
                label="Environnement"
                size="sm"
                value={importScope}
                onChange={(e) => setImportScope(e.target.value as EnvScope)}
                options={SCOPE_OPTIONS}
              />
            </div>

            <Textarea
              label="Contenu .env"
              rows={6}
              required
              value={rawEnvText}
              onChange={(e) => setRawEnvText(e.target.value)}
              placeholder={'DATABASE_URL=postgres://...\nAPI_KEY=...'}
              className="font-mono text-xs"
            />

            <Checkbox
              size="sm"
              checked={importTemplateOnly}
              onChange={(e) => setImportTemplateOnly(e.target.checked)}
              label="Mode modèle (.env.example : importer les clés sans les valeurs)"
            />

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setImportModalOpen(false)}
              >
                Annuler
              </Button>
              <Button type="submit" size="sm" variant="primary">
                Importer les variables
              </Button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mr-border-subtle)] pt-3">
            <Button
              size="sm"
              variant="outline"
              iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
              onClick={() => {
                setImportModalOpen(false);
                onOpenLocalScanner(importProjectId || undefined);
              }}
            >
              Scanner dossier PC
            </Button>
            {projects.find((p) => p.id === (importProjectId || projects[0]?.id))?.repo && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const pid = importProjectId || projects[0]?.id;
                  if (pid) onPullEnvFromGitHub(pid);
                  setImportModalOpen(false);
                }}
              >
                Lire .env.example GitHub
              </Button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
