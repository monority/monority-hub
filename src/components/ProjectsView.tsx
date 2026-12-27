import { useMemo, useState } from 'react';
import {
  ExternalLink,
  FolderGit2,
  FolderSearch,
  KeyRound,
  Laptop,
  Lock,
  Package,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { EmptyState } from '@monority/ui/empty-state';
import { Input } from '@monority/ui/input';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Textarea } from '@monority/ui/textarea';
import {
  compareProjectLocalVsGitHub,
  computeProjectHealth,
  safeExternalUrl,
} from '../lib/audit';
import { formatRelativeDate } from '../lib/github';
import type {
  ActiveSection,
  EnvVarEntry,
  GitHubConnectionStatus,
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
  githubStatus?: GitHubConnectionStatus | null;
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
  onOpenGitHubAuth: () => void;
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
  githubStatus,
  onSelectProject,
  onAddGitHubRepo,
  onAddManualProject,
  onUpdateProject,
  onDeleteProject,
  onSyncOne,
  onAuditDepsOne,
  onPullEnvTemplateOne,
  onScanAccount,
  onOpenGitHubAuth,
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
        pcDiff: compareProjectLocalVsGitHub(p, envVars),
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

  const categoryOptions = Object.entries(CATEGORY_LABELS).map(([value, label]) => ({
    value,
    label,
  }));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
            Mes projets
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            Suivi centralisé de tes apps, librairies, outils et sites — versions PC vs GitHub, dépendances et{' '}
            <code className="font-mono text-xs">.env</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            iconLeading={<Laptop className="h-3.5 w-3.5" />}
            onClick={() => onNavigate('pc-sync')}
          >
            PC vs GitHub
          </Button>
          <Button
            size="sm"
            variant="outline"
            iconLeading={<KeyRound className="h-3.5 w-3.5" />}
            onClick={onOpenGitHubAuth}
            title={
              githubStatus?.valid && githubStatus.login
                ? `Connecté à GitHub (@${githubStatus.login}) — dépôts privés activés`
                : 'Configurer un token GitHub pour accéder aux dépôts privés'
            }
          >
            {githubStatus?.valid && githubStatus.login
              ? `GitHub · @${githubStatus.login}`
              : 'Connexion GitHub'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            loading={scanningAccount}
            iconLeading={<FolderGit2 className="h-3.5 w-3.5" />}
            onClick={onScanAccount}
          >
            Scanner @{owner || 'monority'}
          </Button>
          <Button
            size="sm"
            variant="primary"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setAddMode((m) => (m === 'none' ? 'github' : 'none'))}
          >
            Ajouter
          </Button>
        </div>
      </div>

      {/* Add Drawer */}
      {addMode !== 'none' && (
        <Card padding="md">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              size="sm"
              value={addMode}
              onValueChange={(v) => setAddMode(v as 'github' | 'manual')}
              options={[
                { value: 'github', label: 'Depuis GitHub' },
                { value: 'manual', label: 'Projet local / privé' },
              ]}
            />
            <Button size="sm" variant="ghost" onClick={() => setAddMode('none')}>
              Fermer
            </Button>
          </div>

          {addMode === 'github' ? (
            <form onSubmit={(e) => void handleSubmitGitHub(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-7">
                <Input
                  size="sm"
                  value={ghInput}
                  onChange={(e) => setGhInput(e.target.value)}
                  placeholder="owner/depot ou URL GitHub (ex: monority/mon-outil)"
                />
              </div>
              <div className="sm:col-span-3">
                <Select
                  size="sm"
                  value={ghCat}
                  onChange={(e) => setGhCat(e.target.value as ItemCategory)}
                  options={categoryOptions}
                />
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  fullWidth
                  loading={addingRepo}
                  disabled={addingRepo || !ghInput.trim()}
                >
                  Importer
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmitManual} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <Input
                  size="sm"
                  required
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  placeholder="Nom du projet"
                />
              </div>
              <div className="sm:col-span-2">
                <Select
                  size="sm"
                  value={mCat}
                  onChange={(e) => setMCat(e.target.value as ItemCategory)}
                  options={categoryOptions}
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  size="sm"
                  value={mInstalled}
                  onChange={(e) => setMInstalled(e.target.value)}
                  placeholder="Version PC (ex: v1.0.0)"
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  size="sm"
                  value={mLatest}
                  onChange={(e) => setMLatest(e.target.value)}
                  placeholder="Version cible (ex: v1.0.0)"
                />
              </div>
              <div className="sm:col-span-5">
                <Input
                  size="sm"
                  value={mSummary}
                  onChange={(e) => setMSummary(e.target.value)}
                  placeholder="Courte description"
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  size="sm"
                  value={mLocalPath}
                  onChange={(e) => setMLocalPath(e.target.value)}
                  placeholder="Chemin PC (ex: C:\Dev\projet)"
                />
              </div>
              <div className="sm:col-span-2">
                <Input
                  size="sm"
                  value={mHomepage}
                  onChange={(e) => setMHomepage(e.target.value)}
                  placeholder="URL (optionnel)"
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" variant="primary" size="sm" fullWidth>
                  Créer
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="w-full max-w-md flex-1">
          <SearchField
            size="sm"
            clearable
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch('')}
            placeholder="Rechercher un projet, un dépôt…"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            value={catFilter}
            onValueChange={(v) => setCatFilter(v as 'all' | ItemCategory)}
            options={[
              { value: 'all', label: 'Tout' },
              { value: 'app', label: 'App' },
              { value: 'library', label: 'Librairie' },
              { value: 'tool', label: 'Outil' },
              { value: 'site', label: 'Site' },
            ]}
          />

          <Select
            size="sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | HealthStatus)}
            aria-label="Filtrer par état"
            options={[
              { value: 'all', label: 'Tous les états' },
              { value: 'up_to_date', label: 'À jour' },
              { value: 'update_available', label: 'MAJ dispo' },
              { value: 'attention', label: 'À vérifier' },
              { value: 'unknown', label: 'Non vérifié' },
            ]}
          />
        </div>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Left List */}
        <Card padding="none" className="overflow-hidden xl:col-span-5">
          {filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Aucun projet trouvé"
                description="Modifie ta recherche ou ajoute un dépôt GitHub / projet local."
              />
            </div>
          ) : (
            <ul className="divide-y divide-[var(--mr-border-subtle)]">
              {filtered.map(({ project, health, pcDiff }) => {
                const isSelected = active?.project.id === project.id;
                const statusColor =
                  health.status === 'up_to_date'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : health.status === 'update_available'
                      ? 'text-sky-600 dark:text-sky-400'
                      : health.status === 'attention'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-[var(--mr-text-tertiary)]';

                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className={`w-full px-4 py-3.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-[var(--mr-bg-sunken)]'
                          : 'hover:bg-[var(--mr-bg-sunken)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-[var(--mr-text-primary)]">
                            <span className="truncate">{project.name}</span>
                            {project.isPrivate && (
                              <Lock
                                className="h-3 w-3 shrink-0 text-[var(--mr-text-tertiary)]"
                                aria-label="Dépôt privé"
                              />
                            )}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[var(--mr-text-secondary)]">
                            <span>{CATEGORY_LABELS[project.category]}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono">{project.latestVersion || '—'}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{pcDiff.label}</span>
                          </p>
                        </div>
                        <span className={`shrink-0 whitespace-nowrap text-xs font-medium ${statusColor}`}>
                          {STATUS_LABELS[health.status]}
                        </span>
                      </div>
                      {health.reasons.length > 0 && (
                        <p className="mt-1.5 truncate text-[11px] text-amber-600 dark:text-amber-400">
                          {health.reasons.join(' · ')}
                        </p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right Detail Panel */}
        <Card padding="lg" className="xl:col-span-7">
          {!active ? (
            <EmptyState
              title="Sélectionne un projet"
              description="Consulte ses versions PC vs GitHub, ses dépendances et ses variables .env."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--mr-border-subtle)] pb-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--mr-text-secondary)]">
                    <span>{CATEGORY_LABELS[active.project.category]}</span>
                    {active.project.isPrivate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[var(--mr-text-tertiary)]">
                          <Lock className="h-3 w-3" />
                          <span>Privé</span>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{active.project.licenseSpdx}</span>
                    {active.project.lastSyncedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Sync {formatRelativeDate(active.project.lastSyncedAt)}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-xl font-bold text-[var(--mr-text-primary)]">
                    {active.project.name}
                  </h2>
                  <p className="text-sm text-[var(--mr-text-secondary)]">
                    {active.project.summary || 'Aucune description.'}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={active.project.pinned ? 'primary' : 'outline'}
                    iconOnly
                    onClick={() =>
                      onUpdateProject(active.project.id, { pinned: !active.project.pinned })
                    }
                    title={
                      active.project.pinned
                        ? 'Retirer des favoris de la barre latérale'
                        : 'Épingler dans la barre latérale'
                    }
                    aria-label="Épingler"
                    iconLeading={<Pin className="h-3.5 w-3.5" />}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                    onClick={() => onOpenLocalScanner(active.project.id)}
                  >
                    Scanner PC
                  </Button>
                  {active.project.repo && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={syncingIds.has(active.project.id)}
                      iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={() => onSyncOne(active.project.id)}
                    >
                      Sync GitHub
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    loading={auditingIds.has(active.project.id)}
                    iconLeading={<Package className="h-3.5 w-3.5" />}
                    onClick={() => onAuditDepsOne(active.project.id)}
                  >
                    Audit déps
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    tone="danger"
                    iconOnly
                    onClick={() => onDeleteProject(active.project.id)}
                    aria-label={`Supprimer ${active.project.name}`}
                    iconLeading={<Trash2 className="h-3.5 w-3.5" />}
                  />
                </div>
              </div>

              {/* Inline PC vs GitHub Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] px-3.5 py-2.5 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--mr-text-primary)]">
                    <Laptop className="h-3.5 w-3.5 text-[var(--mr-text-secondary)]" />
                    <span>PC :</span>
                    <span className="font-mono">{active.pcDiff.localVersion ?? 'Non scanné'}</span>
                    <span className="text-[var(--mr-text-tertiary)]">vs</span>
                    <span>GitHub :</span>
                    <span className="font-mono">{active.pcDiff.githubVersion ?? '—'}</span>
                    <span className="text-[var(--mr-text-tertiary)]">·</span>
                    <span className="text-[var(--mr-accent-solid)]">{active.pcDiff.label}</span>
                  </div>
                  <p className="text-[11px] text-[var(--mr-text-secondary)]">
                    {active.pcDiff.detail}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('pc-sync')}>
                  Comparatif →
                </Button>
              </div>

              {/* Editable Fields Grid */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Input
                  label="Dépôt GitHub source"
                  size="sm"
                  value={active.project.repo}
                  onChange={(e) => onUpdateProject(active.project.id, { repo: e.target.value })}
                  placeholder="owner/repo"
                />
                <Input
                  label="Dépôt releases public (optionnel)"
                  size="sm"
                  value={active.project.releaseRepo ?? ''}
                  onChange={(e) =>
                    onUpdateProject(active.project.id, {
                      releaseRepo: e.target.value || undefined,
                    })
                  }
                  placeholder="owner/repo-releases"
                />
                <Input
                  label="Version sur mon PC"
                  size="sm"
                  value={active.project.installedVersion ?? ''}
                  onChange={(e) =>
                    onUpdateProject(active.project.id, {
                      installedVersion: e.target.value || undefined,
                    })
                  }
                  placeholder="ex: v1.0.0"
                />
                <Input
                  label="Dernière version GitHub / npm"
                  size="sm"
                  value={active.project.latestVersion}
                  onChange={(e) =>
                    onUpdateProject(active.project.id, { latestVersion: e.target.value })
                  }
                />
                <Input
                  label="Chemin local sur ton PC"
                  size="sm"
                  value={active.project.localPath ?? ''}
                  onChange={(e) =>
                    onUpdateProject(active.project.id, {
                      localPath: e.target.value || undefined,
                    })
                  }
                  placeholder="ex: C:\Users\monority\Desktop\Dev\projet"
                />
                <Select
                  label="Catégorie"
                  size="sm"
                  value={active.project.category}
                  onChange={(e) =>
                    onUpdateProject(active.project.id, {
                      category: e.target.value as ItemCategory,
                    })
                  }
                  options={categoryOptions}
                />
              </div>

              {/* Quick Cross-Links & Env Pull */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--mr-border-subtle)] pt-4 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  {(() => {
                    const safeHomepage = safeExternalUrl(active.project.homepage);
                    if (!safeHomepage) return null;
                    return (
                      <a
                        href={safeHomepage}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--mr-accent-solid)] hover:underline"
                      >
                        <span>Site / Doc</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    );
                  })()}
                  {(() => {
                    const rawRepo = (active.project.releaseRepo || active.project.repo || '').trim();
                    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(rawRepo)) return null;
                    return (
                      <a
                        href={`https://github.com/${rawRepo}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--mr-accent-solid)] hover:underline"
                      >
                        <span>GitHub</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    );
                  })()}
                  <Button size="sm" variant="ghost" onClick={() => onNavigate('env')}>
                    .env ({envVars.filter((e) => e.projectId === active.project.id).length})
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onNavigate('dependencies')}>
                    Dépendances ({active.project.dependencies?.length ?? 0})
                  </Button>
                </div>

                {active.project.repo && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onPullEnvTemplateOne(active.project.id)}
                  >
                    Importer .env.example
                  </Button>
                )}
              </div>

              {/* Notes */}
              <Textarea
                label="Notes techniques / commandes rapides"
                rows={3}
                value={active.project.notes ?? ''}
                onChange={(e) => onUpdateProject(active.project.id, { notes: e.target.value })}
                placeholder="Ex: npm run build, vérifier Docker GHCR, port local 4173…"
              />
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
