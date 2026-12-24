import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  FolderSearch,
  KeyRound,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  formatEnvExport,
  isLikelySecretKey,
  mergeParsedEnvVars,
  parseEnvFileContent,
} from '../lib/audit';
import type { EnvScope, EnvVarEntry, RepoEntry } from '../types';

interface EnvVaultViewProps {
  projects: RepoEntry[];
  envVars: EnvVarEntry[];
  onSetEnvVars: (next: EnvVarEntry[]) => void;
  onPullEnvFromGitHub: (projectId: string) => void;
  onOpenLocalScanner: (projectId?: string) => void;
}

const SCOPES: EnvScope[] = ['local', 'dev', 'staging', 'prod'];

export function EnvVaultView({
  projects,
  envVars,
  onSetEnvVars,
  onPullEnvFromGitHub,
  onOpenLocalScanner,
}: EnvVaultViewProps) {
  const [viewMode, setViewMode] = useState<'list' | 'diff'>('list');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | EnvScope>('all');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const handleCopy = async (entry: EnvVarEntry) => {
    try {
      await navigator.clipboard.writeText(`${entry.key}=${entry.value}`);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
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
      id: `env-${projectId}-${scope}-${key}-${Date.now().toString(36)}`,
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
    if (!cleanKey || !newProjectId) return;
    const entry: EnvVarEntry = {
      id: `env-${newProjectId}-${newScope}-${cleanKey}-${Date.now().toString(36)}`,
      projectId: newProjectId,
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
    if (!importProjectId || !rawEnvText.trim()) return;
    const parsed = parseEnvFileContent(rawEnvText);
    if (parsed.length === 0) return;
    onSetEnvVars(
      mergeParsedEnvVars(envVars, parsed, importProjectId, importScope, importTemplateOnly)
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
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Coffre .env & Diff multi-environnements
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Stockage 100 % local dans ton navigateur, masquage des secrets et comparaison local / dev / staging / prod.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                viewMode === 'list'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Variables ({envVars.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('diff')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                viewMode === 'diff'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Matrice Diff .env
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onOpenLocalScanner(projectFilter === 'all' ? undefined : projectFilter)
            }
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <FolderSearch className="h-3.5 w-3.5" />
            <span>Scanner dossier</span>
          </button>

          <button
            type="button"
            onClick={() => setPanelMode((m) => (m === 'import' ? 'none' : 'import'))}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Importer .env</span>
          </button>

          <button
            type="button"
            onClick={handleExportTemplate}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exporter .env.example</span>
          </button>

          <button
            type="button"
            onClick={() => setPanelMode((m) => (m === 'add' ? 'none' : 'add'))}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter clé</span>
          </button>
        </div>
      </div>

      {/* Add single key panel */}
      {panelMode === 'add' && (
        <form
          onSubmit={handleAddSingle}
          className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-6 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <select
            value={newProjectId}
            onChange={(e) => setNewProjectId(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="NOM_DE_LA_VARIABLE"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            required
          />
          <select
            value={newScope}
            onChange={(e) => setNewScope(e.target.value as EnvScope)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={newRequired}
              onChange={(e) => setNewRequired(e.target.checked)}
            />
            <span>Requise</span>
          </label>
          <input
            type="text"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="Valeur (optionnel)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-3 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <input
            type="text"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Note / usage"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <button
            type="submit"
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Enregistrer
          </button>
        </form>
      )}

      {/* Bulk import panel */}
      {panelMode === 'import' && (
        <form
          onSubmit={handleBulkImport}
          className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={importProjectId}
                onChange={(e) => setImportProjectId(e.target.value)}
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={importScope}
                onChange={(e) => setImportScope(e.target.value as EnvScope)}
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={importTemplateOnly}
                  onChange={(e) => setImportTemplateOnly(e.target.checked)}
                />
                <span>Modèle uniquement (ignorer valeurs)</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onPullEnvFromGitHub(importProjectId)}
                className="rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Tirer .env.example GitHub
              </button>
              <label className="cursor-pointer rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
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

          <textarea
            value={rawEnvText}
            onChange={(e) => setRawEnvText(e.target.value)}
            rows={5}
            placeholder={'# Colle ton .env ou .env.example\nDATABASE_URL=\nPORT=3000'}
            className="w-full rounded-md border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPanelMode('none')}
              className="rounded-md border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Fermer
            </button>
            <button
              type="submit"
              disabled={!rawEnvText.trim()}
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Fusionner les variables
            </button>
          </div>
        </form>
      )}

      {/* Filter bar */}
      <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher une clé ou projet…"
              className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">Tous les projets</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {viewMode === 'list' && (
            <select
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as 'all' | EnvScope)}
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
            >
              <option value="all">Tous env</option>
              {SCOPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={onlyMissing}
            onChange={(e) => setOnlyMissing(e.target.checked)}
          />
          <span>
            {viewMode === 'diff'
              ? 'Afficher uniquement les écarts'
              : `Manquantes requises (${missingRequiredCount})`}
          </span>
        </label>
      </div>

      {/* View 1: List */}
      {viewMode === 'list' && (
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <KeyRound className="h-6 w-6 text-zinc-400" />
              <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Aucune variable .env correspondante
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Scanne un dossier local, importe un .env ou ajoute une clé manuellement.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Clé & projet</th>
                    <th className="px-4 py-2.5 font-medium">Env</th>
                    <th className="px-4 py-2.5 font-medium">Valeur (locale)</th>
                    <th className="px-4 py-2.5 font-medium">État</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {filtered.map((entry) => {
                    const revealed = revealedIds.has(entry.id) || !entry.isSecret;
                    const proj = projectMap.get(entry.projectId);
                    return (
                      <tr key={entry.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                        <td className="px-4 py-2.5">
                          <p className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                            {entry.key}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {proj?.name ?? entry.projectId}
                            {entry.note ? ` · ${entry.note}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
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
                            className="w-full min-w-[180px] rounded border border-zinc-200 bg-transparent px-2 py-1 font-mono text-xs text-zinc-900 focus:bg-white dark:border-zinc-700 dark:text-zinc-100 dark:focus:bg-zinc-950"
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
                                  : 'text-zinc-500 dark:text-zinc-400'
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
                              <button
                                type="button"
                                onClick={() => toggleReveal(entry.id)}
                                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                                title={revealed ? 'Masquer' : 'Afficher'}
                              >
                                {revealed ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopy(entry)}
                              className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                              title="Copier KEY=VALUE"
                            >
                              {copiedId === entry.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVar(entry.id)}
                              className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              title="Supprimer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* View 2: Multi-environment Diff Matrix */}
      {viewMode === 'diff' && (
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          {diffRows.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Aucun écart détecté pour ce filtre.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Variable & Projet</th>
                    {SCOPES.map((s) => (
                      <th key={s} className="px-4 py-2.5 font-mono font-medium">
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {diffRows.map((row) => {
                    const proj = projectMap.get(row.projectId);
                    return (
                      <tr
                        key={`${row.projectId}-${row.key}`}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-4 py-2.5">
                          <p className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                            {row.key}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {proj?.name ?? row.projectId}
                            {row.hasDrift ? ' · Écart entre environnements' : ' · Alignée'}
                          </p>
                        </td>
                        {SCOPES.map((scope) => {
                          const cell = row.scopes[scope];
                          if (!cell) {
                            return (
                              <td key={scope} className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQuickAddScope(
                                      row.projectId,
                                      row.key,
                                      scope,
                                      row.isSecret
                                    )
                                  }
                                  className="text-[11px] text-zinc-400 underline-offset-2 hover:text-zinc-900 hover:underline dark:text-zinc-500 dark:hover:text-zinc-200"
                                >
                                  + Ajouter
                                </button>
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
        </div>
      )}
    </div>
  );
}
