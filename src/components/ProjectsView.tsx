import { useMemo, useState } from 'react';
import {
  ExternalLink,
  FolderGit2,
  FolderSearch,
  Loader2,
  Package,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { computeProjectHealth, safeExternalUrl } from '../lib/audit';
import { formatRelativeDate } from '../lib/github';
import type {
  ActiveSection,
  EnvVarEntry,
  HealthStatus,
  ItemCategory,
  RepoEntry,
} from '../types';

interface ProjectsViewProps {
  projects: RepoEntry[];
  envVars: EnvVarEntry[];
  owner: string;
  selectedProjectId: string | null;
  syncingIds: Set<string>;
  auditingIds: Set<string>;
  scanningAccount: boolean;
  addingRepo: boolean;
  onSelectProject: (id: string) => void;
  onAddGitHubRepo: (input: string, category: ItemCategory) => Promise<void>;
  onAddManualProject: (payload: {
    name: string;
    category: ItemCategory;
    summary: string;
    installedVersion: string;
    latestVersion: string;
    homepage: string;
    localPath: string;
  }) => void;
  onUpdateProject: (id: string, patch: Partial<RepoEntry>) => void;
  onDeleteProject: (id: string) => void;
  onSyncOne: (id: string) => void;
  onAuditDepsOne: (id: string) => void;
  onPullEnvTemplateOne: (id: string) => void;
  onScanAccount: () => void;
  onOpenLocalScanner: (projectId?: string) => void;
  onNavigate: (section: ActiveSection) => void;
}

const CATEGORY_LABELS: Record<ItemCategory, string> = {
  app: 'App',
  library: 'Librairie',
  mod: 'Mod',
  tool: 'Outil / CLI',
  site: 'Site web',
};

const STATUS_LABELS: Record<HealthStatus, string> = {
  up_to_date: 'À jour',
  update_available: 'MAJ dispo',
  attention: 'À vérifier',
  unknown: 'Non vérifié',
};

export function ProjectsView({
  projects,
  envVars,
  owner,
  selectedProjectId,
  syncingIds,
  auditingIds,
  scanningAccount,
  addingRepo,
  onSelectProject,
  onAddGitHubRepo,
  onAddManualProject,
  onUpdateProject,
  onDeleteProject,
  onSyncOne,
  onAuditDepsOne,
  onPullEnvTemplateOne,
  onScanAccount,
  onOpenLocalScanner,
  onNavigate,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | ItemCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | HealthStatus>('all');
  const [addMode, setAddMode] = useState<'none' | 'github' | 'manual'>('none');

  const [ghInput, setGhInput] = useState('');
  const [ghCat, setGhCat] = useState<ItemCategory>('app');

  const [mName, setMName] = useState('');
  const [mCat, setMCat] = useState<ItemCategory>('app');
  const [mSummary, setMSummary] = useState('');
  const [mInstalled, setMInstalled] = useState('v1.0.0');
  const [mLatest, setMLatest] = useState('v1.0.0');
  const [mHomepage, setMHomepage] = useState('');
  const [mLocalPath, setMLocalPath] = useState('');

  const enriched = useMemo(
    () =>
      projects.map((p) => ({
        project: p,
        health: computeProjectHealth(p, envVars),
      })),
    [projects, envVars]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter(({ project, health }) => {
      if (catFilter !== 'all' && project.category !== catFilter) return false;
      if (statusFilter !== 'all' && health.status !== statusFilter) return false;
      if (!q) return true;
      return (
        project.name.toLowerCase().includes(q) ||
        project.repo.toLowerCase().includes(q) ||
        (project.releaseRepo ?? '').toLowerCase().includes(q) ||
        project.summary.toLowerCase().includes(q)
      );
    });
  }, [enriched, search, catFilter, statusFilter]);

  const active =
    enriched.find((x) => x.project.id === selectedProjectId) ?? filtered[0] ?? enriched[0] ?? null;

  const handleSubmitGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ghInput.trim()) return;
    await onAddGitHubRepo(ghInput.trim(), ghCat);
    setGhInput('');
    setAddMode('none');
  };

  const handleSubmitManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mName.trim()) return;
    onAddManualProject({
      name: mName.trim(),
      category: mCat,
      summary: mSummary.trim(),
      installedVersion: mInstalled.trim() || 'v1.0.0',
      latestVersion: mLatest.trim() || 'v1.0.0',
      homepage: mHomepage.trim(),
      localPath: mLocalPath.trim(),
    });
    setMName('');
    setMSummary('');
    setMHomepage('');
    setMLocalPath('');
    setAddMode('none');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Projets & Dépôts
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Suivi centralisé de tes apps, librairies, outils et sites — versions locales vs GitHub, dépendances et fichiers{' '}
            <code className="font-mono text-xs">.env</code>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={scanningAccount}
            onClick={onScanAccount}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#11141B] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            {scanningAccount ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderGit2 className="w-3.5 h-3.5" />}
            <span>Scanner @{owner || 'monority'}</span>
          </button>
          <button
            type="button"
            onClick={() => setAddMode((m) => (m === 'github' ? 'none' : 'github'))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter</span>
          </button>
        </div>
      </div>

      {/* Add Drawer */}
      {addMode !== 'none' && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setAddMode('github')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  addMode === 'github'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Depuis GitHub
              </button>
              <button
                type="button"
                onClick={() => setAddMode('manual')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  addMode === 'manual'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Projet local / privé
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAddMode('none')}
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              Fermer
            </button>
          </div>

          {addMode === 'github' ? (
            <form onSubmit={handleSubmitGitHub} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                value={ghInput}
                onChange={(e) => setGhInput(e.target.value)}
                placeholder="owner/depot ou URL GitHub (ex: monority/mon-outil)"
                className="sm:col-span-7 px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <select
                value={ghCat}
                onChange={(e) => setGhCat(e.target.value as ItemCategory)}
                className="sm:col-span-3 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={addingRepo || !ghInput.trim()}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 disabled:opacity-45 cursor-pointer"
              >
                {addingRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Importer'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmitManual} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                required
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Nom du projet"
                className="sm:col-span-4 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <select
                value={mCat}
                onChange={(e) => setMCat(e.target.value as ItemCategory)}
                className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={mInstalled}
                onChange={(e) => setMInstalled(e.target.value)}
                placeholder="Version locale (ex: v1.0.0)"
                className="sm:col-span-3 px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <input
                type="text"
                value={mLatest}
                onChange={(e) => setMLatest(e.target.value)}
                placeholder="Version cible (ex: v1.0.0)"
                className="sm:col-span-3 px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <input
                type="text"
                value={mSummary}
                onChange={(e) => setMSummary(e.target.value)}
                placeholder="Courte description"
                className="sm:col-span-5 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <input
                type="text"
                value={mLocalPath}
                onChange={(e) => setMLocalPath(e.target.value)}
                placeholder="Chemin local (ex: C:\Dev\mon-projet)"
                className="sm:col-span-3 px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <input
                type="text"
                value={mHomepage}
                onChange={(e) => setMHomepage(e.target.value)}
                placeholder="URL (optionnel)"
                className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                className="sm:col-span-2 px-4 py-2 text-xs font-medium rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
              >
                Créer
              </button>
            </form>
          )}
        </section>
      )}

      {/* Search & Segmented Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un projet, un dépôt..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
            {(['all', 'app', 'library', 'tool', 'site'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  catFilter === cat
                    ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                }`}
              >
                {cat === 'all' ? 'Tout' : CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | HealthStatus)}
            aria-label="Filtrer par état"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] text-zinc-700 dark:text-zinc-300"
          >
            <option value="all">Tous les états</option>
            <option value="up_to_date">À jour</option>
            <option value="update_available">MAJ dispo</option>
            <option value="attention">À vérifier</option>
            <option value="unknown">Non vérifié</option>
          </select>
        </div>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <section className="xl:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Aucun projet ne correspond à ce filtre.
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {filtered.map(({ project, health }) => {
                const isSelected = active?.project.id === project.id;
                const statusColor =
                  health.status === 'up_to_date'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : health.status === 'update_available'
                      ? 'text-blue-700 dark:text-blue-400'
                      : health.status === 'attention'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-zinc-500 dark:text-zinc-400';

                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                            {project.name}
                          </p>
                          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            <span>{CATEGORY_LABELS[project.category]}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono">{project.latestVersion || '—'}</span>
                            {project.repo && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono">{project.repo}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${statusColor}`}>
                          {STATUS_LABELS[health.status]}
                        </span>
                      </div>
                      {health.reasons.length > 0 && (
                        <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400 truncate">
                          {health.reasons.join(' · ')}
                        </p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right Detail Panel */}
        <section className="xl:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-6 space-y-6">
          {!active ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Sélectionne un projet pour consulter ses détails, ses dépendances et ses variables{' '}
              <code className="font-mono">.env</code>.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-zinc-100 dark:border-zinc-800/80">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>{CATEGORY_LABELS[active.project.category]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{active.project.licenseSpdx}</span>
                    {active.project.lastSyncedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Sync {formatRelativeDate(active.project.lastSyncedAt)}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-zinc-50">
                    {active.project.name}
                  </h2>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {active.project.summary || 'Aucune description.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProject(active.project.id, { pinned: !active.project.pinned })
                    }
                    title={
                      active.project.pinned
                        ? 'Retirer des favoris de la barre latérale'
                        : 'Épingler dans la barre latérale'
                    }
                    className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                      active.project.pinned
                        ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLocalScanner(active.project.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <FolderSearch className="w-3.5 h-3.5" />
                    <span>Scanner local</span>
                  </button>
                  {active.project.repo && (
                    <button
                      type="button"
                      disabled={syncingIds.has(active.project.id)}
                      onClick={() => onSyncOne(active.project.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-45 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${syncingIds.has(active.project.id) ? 'animate-spin' : ''}`}
                      />
                      <span>Sync GitHub</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={auditingIds.has(active.project.id)}
                    onClick={() => onAuditDepsOne(active.project.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-45 cursor-pointer"
                  >
                    <Package
                      className={`w-3.5 h-3.5 ${auditingIds.has(active.project.id) ? 'animate-spin' : ''}`}
                    />
                    <span>Auditer déps</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProject(active.project.id)}
                    aria-label={`Supprimer ${active.project.name}`}
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Editable Fields Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Dépôt GitHub source</label>
                  <input
                    type="text"
                    value={active.project.repo}
                    onChange={(e) => onUpdateProject(active.project.id, { repo: e.target.value })}
                    placeholder="owner/repo"
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Dépôt releases public (optionnel)</label>
                  <input
                    type="text"
                    value={active.project.releaseRepo ?? ''}
                    onChange={(e) =>
                      onUpdateProject(active.project.id, { releaseRepo: e.target.value || undefined })
                    }
                    placeholder="owner/repo-releases"
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Version installée / locale</label>
                  <input
                    type="text"
                    value={active.project.installedVersion ?? ''}
                    onChange={(e) =>
                      onUpdateProject(active.project.id, {
                        installedVersion: e.target.value || undefined,
                      })
                    }
                    placeholder="ex: v1.0.0"
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Dernière version connue</label>
                  <input
                    type="text"
                    value={active.project.latestVersion}
                    onChange={(e) => onUpdateProject(active.project.id, { latestVersion: e.target.value })}
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Chemin local sur ta machine</label>
                  <input
                    type="text"
                    value={active.project.localPath ?? ''}
                    onChange={(e) =>
                      onUpdateProject(active.project.id, { localPath: e.target.value || undefined })
                    }
                    placeholder="ex: C:\Users\Ronan\Dev\monority-memory"
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Catégorie</label>
                  <select
                    value={active.project.category}
                    onChange={(e) =>
                      onUpdateProject(active.project.id, { category: e.target.value as ItemCategory })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quick Cross-Links & Env Pull */}
              <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  {(() => {
                    const safeHomepage = safeExternalUrl(active.project.homepage);
                    if (!safeHomepage) return null;
                    return (
                      <a
                        href={safeHomepage}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <span>Site / Doc</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    );
                  })()}
                  {(active.project.releaseRepo || active.project.repo) && (
                    <a
                      href={`https://github.com/${active.project.releaseRepo || active.project.repo}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <span>GitHub</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('env')}
                    className="text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-4 cursor-pointer"
                  >
                    Voir les .env ({envVars.filter((e) => e.projectId === active.project.id).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('dependencies')}
                    className="text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-4 cursor-pointer"
                  >
                    Dépendances ({active.project.dependencies?.length ?? 0})
                  </button>
                </div>

                {active.project.repo && (
                  <button
                    type="button"
                    onClick={() => onPullEnvTemplateOne(active.project.id)}
                    className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    Importer .env.example depuis GitHub
                  </button>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                  Notes techniques / commandes rapides
                </label>
                <textarea
                  rows={3}
                  value={active.project.notes ?? ''}
                  onChange={(e) => onUpdateProject(active.project.id, { notes: e.target.value })}
                  placeholder="Ex: npm run build:dist, penser à vérifier Docker GHCR, port local 3300..."
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
