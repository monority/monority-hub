import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  Eye,
  EyeOff,
  FileUp,
  FolderSearch,
  KeyRound,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { CopyButton } from '@monority/ui/copy-button';
import { EmptyState } from '@monority/ui/empty-state';
import { Input } from '@monority/ui/input';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Textarea } from '@monority/ui/textarea';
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
  githubStatus,
  onSetEnvVars,
  onPullEnvFromGitHub,
  onOpenLocalScanner,
  onOpenVaultMigration,
  onOpenGitHubAuth,
}: EnvVaultViewProps) {
  const [viewMode, setViewMode] = useState<'list' | 'diff'>('list');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | EnvScope>('all');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());

  const [panelMode, setPanelMode] = useState<'none' | 'add' | 'import'>('none');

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

  const projectFilterOptions = useMemo(
    () => [{ value: 'all', label: 'Tous les projets' }, ...projectOptions],
    [projectOptions]
  );

  const scopeFilterOptions = useMemo(
    () => [{ value: 'all', label: 'Tous env' }, ...SCOPE_OPTIONS],
    []
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return envVars.filter((e) => {
      if (projectFilter !== 'all' && e.projectId !== projectFilter) return false;
      if (scopeFilter !== 'all' && e.scope !== scopeFilter) return false;
      if (onlyMissing && !(e.required && !e.configured)) return false;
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
  }, [envVars, projectFilter, scopeFilter, onlyMissing, search, projectMap]);

  // Multi-environment Diff Matrix rows grouped by (projectId + key)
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
        (presentScopes.length < 2 ||
          configuredScopes.length !== presentScopes.length ||
          (Boolean(row.scopes.local) && !row.scopes.prod?.configured) ||
          (Boolean(row.scopes.prod) && !row.scopes.local?.configured));
      return { ...row, hasDrift };
    });

    const filteredRows = onlyMissing ? rows.filter((r) => r.hasDrift) : rows;
    return filteredRows.sort((a, b) => {
      if (a.hasDrift !== b.hasDrift) return a.hasDrift ? -1 : 1;
      return a.key.localeCompare(b.key);
    });
  }, [envVars, projectFilter, search, onlyMissing, projectMap]);

  const missingRequiredCount = useMemo(
    () => envVars.filter((e) => e.required && !e.configured).length,
    [envVars]
  );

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

  const handleQuickAddScope = (projectId: string, key: string, scope: EnvScope, isSecret: boolean) => {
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
    setPanelMode('none');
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
    setPanelMode('none');
  };

  const handleExportTemplate = () => {
    const targetList = filtered.length > 0 ? filtered : envVars;
    const content = formatEnvExport(targetList, false);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      projectFilter === 'all'
        ? 'monority.env.example'
        : `${projectMap.get(projectFilter)?.slug ?? 'project'}.env.example`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--mr-text-primary)]">
            Coffre .env & Diff multi-environnements
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            Chiffrement AES-256-GCM sur le serveur local, masquage des secrets et comparaison local / dev / staging / prod.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            value={viewMode}
            onValueChange={(v) => setViewMode(v as 'list' | 'diff')}
            options={[
              { value: 'list', label: `Variables (${envVars.length})` },
              { value: 'diff', label: 'Matrice Diff .env' },
            ]}
          />

          <Button
            variant="outline"
            size="sm"
            iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
            onClick={() =>
              onOpenLocalScanner(projectFilter === 'all' ? undefined : projectFilter)
            }
          >
            Scanner dossier
          </Button>

          <Button
            variant={panelMode === 'import' ? 'secondary' : 'outline'}
            size="sm"
            iconLeading={<FileUp className="h-3.5 w-3.5" />}
            onClick={() => setPanelMode((m) => (m === 'import' ? 'none' : 'import'))}
          >
            Importer .env
          </Button>

          <Button
            variant="outline"
            size="sm"
            iconLeading={<KeyRound className="h-3.5 w-3.5" />}
            onClick={onOpenGitHubAuth}
          >
            {githubStatus?.valid && githubStatus.login
              ? `GitHub · @${githubStatus.login}`
              : 'Token GitHub'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            iconLeading={<ArrowLeftRight className="h-3.5 w-3.5" />}
            onClick={onOpenVaultMigration}
          >
            Migrer Web ↔ Desktop
          </Button>

          <Button
            variant="outline"
            size="sm"
            iconLeading={<Download className="h-3.5 w-3.5" />}
            onClick={handleExportTemplate}
          >
            Exporter .env.example
          </Button>

          <Button
            variant="primary"
            size="sm"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setPanelMode((m) => (m === 'add' ? 'none' : 'add'))}
          >
            Ajouter clé
          </Button>
        </div>
      </div>

      {/* Add single key panel */}
      {panelMode === 'add' && (
        <Card padding="md">
          <form onSubmit={handleAddSingle} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <Select
                size="sm"
                label="Projet"
                value={newProjectId}
                onChange={(e) => setNewProjectId(e.target.value)}
                options={projectOptions}
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                size="sm"
                label="Nom de la clé"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="DATABASE_URL"
                className="font-mono"
                required
              />
            </div>
            <Select
              size="sm"
              label="Environnement"
              value={newScope}
              onChange={(e) => setNewScope(e.target.value as EnvScope)}
              options={SCOPE_OPTIONS}
            />
            <div className="flex items-end pb-1.5">
              <Checkbox
                size="sm"
                label="Requise"
                checked={newRequired}
                onChange={(e) => setNewRequired(e.target.checked)}
              />
            </div>
            <div className="sm:col-span-3">
              <Input
                size="sm"
                label="Valeur (optionnel)"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Laisser vide si non configurée"
                className="font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                size="sm"
                label="Note / usage"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Ex. Clé API prod"
              />
            </div>
            <div className="flex items-end justify-end">
              <Button type="submit" variant="primary" size="sm" fullWidth>
                Enregistrer
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Bulk import panel */}
      {panelMode === 'import' && (
        <Card padding="md">
          <form onSubmit={handleBulkImport} className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-2.5">
                <div className="w-48">
                  <Select
                    size="sm"
                    label="Projet cible"
                    value={importProjectId}
                    onChange={(e) => setImportProjectId(e.target.value)}
                    options={projectOptions}
                  />
                </div>
                <div className="w-32">
                  <Select
                    size="sm"
                    label="Scope"
                    value={importScope}
                    onChange={(e) => setImportScope(e.target.value as EnvScope)}
                    options={SCOPE_OPTIONS}
                  />
                </div>
                <div className="pb-1.5">
                  <Checkbox
                    size="sm"
                    label="Modèle uniquement (ignorer valeurs)"
                    checked={importTemplateOnly}
                    onChange={(e) => setImportTemplateOnly(e.target.checked)}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onPullEnvFromGitHub(importProjectId || projects[0]?.id || '')}
                >
                  Tirer .env.example GitHub
                </Button>
                <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--mr-border-control)] bg-[var(--mr-bg-surface)] px-3 text-xs font-medium text-[var(--mr-text-primary)] transition-colors hover:bg-[var(--mr-bg-sunken)]">
                  Fichier local
                  <input
                    type="file"
                    accept=".env,.txt,.example,.sample,*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setRawEnvText(await f.text());
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <Textarea
              size="sm"
              rows={5}
              value={rawEnvText}
              onChange={(e) => setRawEnvText(e.target.value)}
              placeholder={'# Colle ton .env ou .env.example\nDATABASE_URL=\nPORT=3000'}
              className="font-mono"
            />

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setPanelMode('none')}>
                Fermer
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={!rawEnvText.trim()}>
                Fusionner les variables
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Filter bar */}
      <Card padding="sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="min-w-[200px] flex-1 sm:max-w-xs">
              <SearchField
                size="sm"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
                clearable
                placeholder="Rechercher une clé ou projet…"
              />
            </div>

            <div className="w-44">
              <Select
                size="sm"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                options={projectFilterOptions}
              />
            </div>

            {viewMode === 'list' && (
              <div className="w-32">
                <Select
                  size="sm"
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value as 'all' | EnvScope)}
                  options={scopeFilterOptions}
                />
              </div>
            )}
          </div>

          <Checkbox
            size="sm"
            checked={onlyMissing}
            onChange={(e) => setOnlyMissing(e.target.checked)}
            label={
              viewMode === 'diff'
                ? 'Afficher uniquement les écarts'
                : `Manquantes requises (${missingRequiredCount})`
            }
          />
        </div>
      </Card>

      {/* View 1: List */}
      {viewMode === 'list' && (
        <Card padding="none" className="overflow-hidden">
          {filtered.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="Aucune variable .env correspondante"
              description="Scanne un dossier local, importe un .env ou ajoute une clé manuellement."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                  onClick={() => onOpenLocalScanner()}
                >
                  Scanner un dossier PC
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-tertiary)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Clé & projet</th>
                    <th className="px-4 py-2.5 font-medium">Env</th>
                    <th className="px-4 py-2.5 font-medium">Valeur (chiffrée)</th>
                    <th className="px-4 py-2.5 font-medium">État</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                  {filtered.map((entry) => {
                    const revealed = revealedIds.has(entry.id) || !entry.isSecret;
                    const proj = projectMap.get(entry.projectId);
                    return (
                      <tr key={entry.id} className="hover:bg-[var(--mr-bg-sunken)]">
                        <td className="px-4 py-2.5">
                          <p className="font-mono font-medium text-[var(--mr-text-primary)]">
                            {entry.key}
                          </p>
                          <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                            {proj?.name ?? entry.projectId}
                            {entry.note ? ` · ${entry.note}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[var(--mr-text-secondary)]">
                          {entry.scope}
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type={revealed ? 'text' : 'password'}
                            value={entry.value}
                            onChange={(e) =>
                              handleUpdateVar(entry.id, {
                                value: e.target.value,
                                configured: e.target.value.trim().length > 0,
                              })
                            }
                            placeholder={entry.required ? 'À renseigner…' : 'Optionnel'}
                            className="w-full min-w-[180px] rounded border border-[var(--mr-border-control)] bg-transparent px-2 py-1 font-mono text-xs text-[var(--mr-text-primary)] focus:bg-[var(--mr-bg-surface)] focus:outline-none"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateVar(entry.id, { configured: !entry.configured })
                            }
                            className={`whitespace-nowrap font-medium ${
                              entry.configured
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : entry.required
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-[var(--mr-text-tertiary)]'
                            }`}
                          >
                            {entry.configured
                              ? 'Configurée'
                              : entry.required
                                ? 'Manquante'
                                : 'Vide'}
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {entry.isSecret && (
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={revealed ? 'Masquer' : 'Afficher'}
                                title={revealed ? 'Masquer' : 'Afficher'}
                                onClick={() => toggleReveal(entry.id)}
                                iconLeading={
                                  revealed ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )
                                }
                              />
                            )}
                            <CopyButton
                              value={`${entry.key}=${entry.value}`}
                              label="Copier"
                              copiedLabel="Copié"
                              size="sm"
                              variant="ghost"
                            />
                            <Button
                              variant="ghost"
                              tone="danger"
                              size="sm"
                              iconOnly
                              aria-label="Supprimer"
                              title="Supprimer"
                              onClick={() => handleDeleteVar(entry.id)}
                              iconLeading={<Trash2 className="h-3.5 w-3.5" />}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* View 2: Multi-environment Diff Matrix */}
      {viewMode === 'diff' && (
        <Card padding="none" className="overflow-hidden">
          {diffRows.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="Aucun écart détecté"
              description="Toutes les variables filtrées sont alignées entre les environnements."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-tertiary)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Variable & Projet</th>
                    {SCOPES.map((s) => (
                      <th key={s} className="px-4 py-2.5 font-mono font-medium">
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                  {diffRows.map((row) => {
                    const proj = projectMap.get(row.projectId);
                    return (
                      <tr
                        key={`${row.projectId}-${row.key}`}
                        className="hover:bg-[var(--mr-bg-sunken)]"
                      >
                        <td className="px-4 py-2.5">
                          <p className="font-mono font-medium text-[var(--mr-text-primary)]">
                            {row.key}
                          </p>
                          <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                            {proj?.name ?? row.projectId}
                            {row.hasDrift ? ' · Écart entre environnements' : ' · Alignée'}
                          </p>
                        </td>
                        {SCOPES.map((scope) => {
                          const cell = row.scopes[scope];
                          if (!cell) {
                            return (
                              <td key={scope} className="px-4 py-2.5">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    handleQuickAddScope(
                                      row.projectId,
                                      row.key,
                                      scope,
                                      row.isSecret
                                    )
                                  }
                                >
                                  + Ajouter
                                </Button>
                              </td>
                            );
                          }
                          return (
                            <td key={scope} className="px-4 py-2.5">
                              <span
                                className={`font-medium ${
                                  cell.configured
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : cell.required
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {cell.configured
                                  ? cell.isSecret
                                    ? 'Définie (secret)'
                                    : cell.value.slice(0, 22) + (cell.value.length > 22 ? '…' : '')
                                  : cell.required
                                    ? 'Manquante'
                                    : 'Vide'}
                              </span>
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
      )}
    </div>
  );
}
