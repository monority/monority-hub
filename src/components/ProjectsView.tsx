import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  FolderGit2,
  FolderSearch,
  GitBranch,
  KeyRound,
  Laptop,
  Lock,
  Package,
  Pin,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { DataList, type DataListItem } from '@monority/ui/data-list';
import { Divider } from '@monority/ui/divider';
import { EmptyState } from '@monority/ui/empty-state';
import { IconButton } from '@monority/ui/icon-button';
import { Input } from '@monority/ui/input';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { Progress } from '@monority/ui/progress';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Tabs } from '@monority/ui/tabs';
import { Textarea } from '@monority/ui/textarea';
import { Tooltip } from '@monority/ui/tooltip';
import {
  compareProjectLocalVsGitHub,
  computeProjectHealth,
  safeExternalUrl,
  type ProjectHealthIssue,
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

const STATUS_META: Record<HealthStatus, { label: string; tone: BadgeTone }> = {
  up_to_date: { label: 'À jour', tone: 'success' },
  update_available: { label: 'MAJ dispo', tone: 'info' },
  attention: { label: 'À vérifier', tone: 'warning' },
  unknown: { label: 'Non vérifié', tone: 'neutral' },
};

const ISSUE_SEVERITY_BADGE: Record<
  ProjectHealthIssue['severity'],
  { label: string; tone: BadgeTone }
> = {
  critical: { label: 'Critique', tone: 'danger' },
  warning: { label: 'À vérifier', tone: 'warning' },
  info: { label: 'Mise à jour', tone: 'info' },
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
  const [detailTab, setDetailTab] = useState<'summary' | 'config'>('summary');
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

  const statusCounts = useMemo(() => {
    const counts: Record<HealthStatus, number> = {
      up_to_date: 0,
      update_available: 0,
      attention: 0,
      unknown: 0,
    };
    for (const item of enriched) {
      counts[item.health.status] += 1;
    }
    return counts;
  }, [enriched]);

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
    filtered.find((x) => x.project.id === selectedProjectId) ??
    enriched.find((x) => x.project.id === selectedProjectId) ??
    filtered[0] ??
    enriched[0] ??
    null;

  const activeEnvStats = useMemo(() => {
    if (!active) return { total: 0, configured: 0, missing: 0 };
    const list = envVars.filter((e) => e.projectId === active.project.id);
    const configured = list.filter((e) => e.configured).length;
    const missing = list.filter((e) => e.required && !e.configured).length;
    return { total: list.length, configured, missing };
  }, [active, envVars]);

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

  const handleIssueAction = (issue: ProjectHealthIssue, projectId: string) => {
    if (issue.target === 'github-auth') {
      onOpenGitHubAuth();
      return;
    }
    if (issue.target === 'sync') {
      onSyncOne(projectId);
      return;
    }
    onNavigate(issue.target);
  };

  const categoryOptions = Object.entries(CATEGORY_LABELS).map(([value, label]) => ({
    value,
    label,
  }));

  const activeStatusMeta = active ? STATUS_META[active.health.status] : null;
  const activeSafeHomepage = active ? safeExternalUrl(active.project.homepage) : null;
  const activeGitHubHref = useMemo(() => {
    if (!active) return null;
    const rawRepo = (active.project.releaseRepo || active.project.repo || '').trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(rawRepo)) return null;
    return { slug: rawRepo, url: `https://github.com/${rawRepo}` };
  }, [active]);

  const activeDataListItems = useMemo<DataListItem[]>(() => {
    if (!active) return [];
    const items: DataListItem[] = [
      {
        key: 'repo',
        label: 'Dépôt GitHub',
        value: activeGitHubHref ? (
          <a
            href={activeGitHubHref.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-[var(--mr-accent-solid)] underline-offset-2 hover:underline"
          >
            <span>{activeGitHubHref.slug}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ) : (
          <span className="text-xs text-[var(--mr-text-secondary)]">Projet local uniquement</span>
        ),
      },
      {
        key: 'local',
        label: 'Dossier PC',
        value: (
          <span className="font-mono text-xs text-[var(--mr-text-primary)]">
            {active.project.localPath || 'Non lié — clique sur Scanner PC'}
          </span>
        ),
      },
    ];
    if (active.project.gitBranch) {
      items.push({
        key: 'branch',
        label: 'Branche Git',
        value: (
          <span className="inline-flex items-center gap-1 font-mono text-xs">
            <GitBranch className="h-3 w-3 text-[var(--mr-text-tertiary)]" />
            {active.project.gitBranch}
          </span>
        ),
      });
    }
    if (activeSafeHomepage) {
      items.push({
        key: 'homepage',
        label: 'Site / Doc',
        value: (
          <a
            href={activeSafeHomepage}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-[var(--mr-accent-solid)] underline-offset-2 hover:underline"
          >
            <span className="truncate">{active.project.homepage}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ),
      });
    }
    return items;
  }, [active, activeGitHubHref, activeSafeHomepage]);

  return (
    <div className="space-y-6">
      <PageHeader>
        <PageHeaderMain>
          <PageHeaderTitle>Mes projets</PageHeaderTitle>
          <PageHeaderDescription>
            Suivi net de chaque dépôt : anomalies à résoudre, versions PC/GitHub, dépendances et{' '}
            <code className="font-mono text-xs">.env</code>.
          </PageHeaderDescription>
        </PageHeaderMain>
        <PageHeaderActions>
          <Button
            size="sm"
            variant="outline"
            iconLeading={<KeyRound className="h-3.5 w-3.5" />}
            onClick={onOpenGitHubAuth}
          >
            {githubStatus?.valid && githubStatus.login
              ? `@${githubStatus.login}`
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
        </PageHeaderActions>
      </PageHeader>

      {/* Add Drawer */}
      {addMode !== 'none' && (
        <Card padding="md" className="space-y-3">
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

      {/* Search & Status Filter Strip */}
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as 'all' | HealthStatus)}
            options={[
              { value: 'all', label: `Tous (${enriched.length})` },
              { value: 'attention', label: `À vérifier (${statusCounts.attention})` },
              { value: 'update_available', label: `MAJ (${statusCounts.update_available})` },
              { value: 'up_to_date', label: `À jour (${statusCounts.up_to_date})` },
            ]}
          />
          {statusCounts.unknown > 0 && statusFilter !== 'unknown' && (
            <Button size="sm" variant="ghost" onClick={() => setStatusFilter('unknown')}>
              Non vérifiés ({statusCounts.unknown})
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="w-full sm:w-56">
            <SearchField
              size="sm"
              clearable
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Filtrer par nom, dépôt…"
            />
          </div>
          <div className="w-full sm:w-36">
            <Select
              size="sm"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'all' | ItemCategory)}
              aria-label="Filtrer par catégorie"
              options={[{ value: 'all', label: 'Toutes catégories' }, ...categoryOptions]}
            />
          </div>
        </div>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Left Master List */}
        <Card padding="none" className="overflow-hidden xl:col-span-4">
          {filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Aucun projet dans ce filtre"
                description="Réinitialise les filtres ou ajoute un nouveau dépôt."
                action={
                  statusFilter !== 'all' || catFilter !== 'all' || search ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setStatusFilter('all');
                        setCatFilter('all');
                        setSearch('');
                      }}
                    >
                      Tout afficher
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <ul className="divide-y divide-[var(--mr-border-subtle)]">
              {filtered.map(({ project, health }) => {
                const isSelected = active?.project.id === project.id;
                const meta = STATUS_META[health.status];
                const primaryIssue = health.issues[0];
                const extraIssuesCount = Math.max(0, health.issues.length - 1);

                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-[var(--mr-bg-sunken)]'
                          : 'hover:bg-[var(--mr-bg-sunken)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2.5">
                        <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[var(--mr-text-primary)]">
                          <span className="truncate">{project.name}</span>
                          {project.isPrivate && (
                            <Lock
                              className="h-3 w-3 shrink-0 text-[var(--mr-text-tertiary)]"
                              aria-label="Dépôt privé"
                            />
                          )}
                        </p>
                        <Badge size="sm" variant="subtle" tone={meta.tone} dot className="shrink-0">
                          {meta.label}
                        </Badge>
                      </div>

                      <p className="mt-1 truncate text-xs text-[var(--mr-text-secondary)]">
                        <span>{CATEGORY_LABELS[project.category]}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {project.installedVersion || project.latestVersion || '—'}
                        </span>
                        {project.installedVersion &&
                          project.latestVersion &&
                          project.latestVersion !== '—' &&
                          project.installedVersion !== project.latestVersion && (
                            <span className="font-mono tabular-nums text-[var(--mr-text-tertiary)]">
                              {' '}→ {project.latestVersion}
                            </span>
                          )}
                      </p>

                      {primaryIssue && (
                        <p className="mt-1.5 truncate text-xs text-[var(--mr-text-secondary)]">
                          {primaryIssue.title}
                          {extraIssuesCount > 0 ? ` · +${extraIssuesCount}` : ''}
                        </p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right Detail Workspace */}
        <Card padding="none" className="overflow-hidden xl:col-span-8">
          {!active || !activeStatusMeta ? (
            <div className="p-8">
              <EmptyState
                title="Sélectionne un projet"
                description="Consulte ce qui nécessite une vérification, ses versions PC/GitHub et ses réglages."
              />
            </div>
          ) : (
            <div>
              {/* Project Detail Header */}
              <div className="border-b border-[var(--mr-border-subtle)] px-6 pt-5 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-xl font-bold tracking-tight text-[var(--mr-text-primary)]">
                        {active.project.name}
                      </h2>
                      <Badge size="sm" variant="subtle" tone={activeStatusMeta.tone} dot>
                        {activeStatusMeta.label}
                      </Badge>
                      {active.project.isPrivate && (
                        <Badge
                          size="sm"
                          variant="outline"
                          tone="neutral"
                          iconLeading={<Lock className="h-3 w-3" />}
                        >
                          Privé
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--mr-text-secondary)]">
                      <span>{CATEGORY_LABELS[active.project.category]}</span>
                      {active.project.licenseSpdx && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{active.project.licenseSpdx}</span>
                        </>
                      )}
                      {active.project.lastSyncedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Sync {formatRelativeDate(active.project.lastSyncedAt)}</span>
                        </>
                      )}
                    </div>

                    {active.project.summary && (
                      <p className="max-w-2xl text-sm text-[var(--mr-text-secondary)]">
                        {active.project.summary}
                      </p>
                    )}
                  </div>

                  {/* Working Action Bar with native IconButton + Tooltip */}
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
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
                      iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                      onClick={() => onOpenLocalScanner(active.project.id)}
                    >
                      Scanner PC
                    </Button>
                    <Tooltip
                      content={
                        active.project.pinned
                          ? 'Retirer des favoris de la barre latérale'
                          : 'Épingler dans la barre latérale'
                      }
                      side="bottom"
                    >
                      <IconButton
                        label={
                          active.project.pinned
                            ? 'Retirer des favoris'
                            : 'Épingler dans la barre latérale'
                        }
                        size="sm"
                        variant={active.project.pinned ? 'secondary' : 'outline'}
                        tone={active.project.pinned ? 'accent' : 'neutral'}
                        onClick={() =>
                          onUpdateProject(active.project.id, { pinned: !active.project.pinned })
                        }
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip content={`Supprimer ${active.project.name}`} side="bottom">
                      <IconButton
                        label={`Supprimer ${active.project.name}`}
                        size="sm"
                        variant="ghost"
                        tone="danger"
                        onClick={() => onDeleteProject(active.project.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </Tooltip>
                  </div>
                </div>

                {/* Detail Sub-Tabs */}
                <div className="mt-4 -mb-4">
                  <Tabs
                    size="sm"
                    variant="flush"
                    value={detailTab}
                    onValueChange={(v) => setDetailTab(v as 'summary' | 'config')}
                    items={[
                      {
                        value: 'summary',
                        label:
                          active.health.issues.length > 0
                            ? `Synthèse (${active.health.issues.length})`
                            : 'Synthèse',
                      },
                      { value: 'config', label: 'Configuration' },
                    ]}
                  />
                </div>
              </div>

              {detailTab === 'summary' ? (
                <div className="space-y-6 p-6">
                  {/* Actionable Diagnostics Block */}
                  {active.health.issues.length > 0 ? (
                    <section aria-label="Points à vérifier">
                      <div className="mb-2.5 flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                          {active.health.status === 'attention'
                            ? 'Pourquoi ce projet est « À vérifier »'
                            : 'Points d’attention sur ce projet'}
                        </h3>
                        <Badge size="sm" variant="subtle" tone={activeStatusMeta.tone}>
                          {active.health.issues.length} point{active.health.issues.length > 1 ? 's' : ''}
                        </Badge>
                      </div>

                      <div className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)]/45">
                        {active.health.issues.map((issue, idx) => {
                          const sev = ISSUE_SEVERITY_BADGE[issue.severity];
                          return (
                            <div
                              key={`${issue.kind}-${idx}`}
                              className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge size="sm" variant="subtle" tone={sev.tone} dot>
                                    {sev.label}
                                  </Badge>
                                  <p className="text-sm font-medium text-[var(--mr-text-primary)]">
                                    {issue.title}
                                  </p>
                                </div>
                                <p className="text-xs text-[var(--mr-text-secondary)]">
                                  {issue.detail}
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant={issue.severity === 'critical' ? 'primary' : 'outline'}
                                className="shrink-0 self-start sm:self-center"
                                iconTrailing={<ArrowRight className="h-3 w-3" />}
                                onClick={() => handleIssueAction(issue, active.project.id)}
                              >
                                {issue.actionLabel}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/45 px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {active.health.status === 'up_to_date' ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <CircleDashed className="h-4 w-4 shrink-0 text-[var(--mr-text-tertiary)]" />
                        )}
                        <p className="text-xs text-[var(--mr-text-secondary)]">
                          {active.health.status === 'up_to_date'
                            ? 'Tout est en ordre : aucune CVE détectée, aucune variable .env manquante et versions alignées.'
                            : 'Ce projet n’a pas encore été vérifié. Lance une synchro GitHub ou scanne son dossier sur ton PC.'}
                        </p>
                      </div>
                      {active.health.status === 'unknown' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenLocalScanner(active.project.id)}
                        >
                          Scanner le dossier PC
                        </Button>
                      )}
                    </div>
                  )}

                  {/* 3-Column Hairline Health Strip */}
                  <div className="grid grid-cols-1 divide-y divide-[var(--mr-border-subtle)] rounded-lg border border-[var(--mr-border-default)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="flex flex-col justify-between gap-3 p-4">
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-secondary)]">
                          <Laptop className="h-3.5 w-3.5" />
                          <span>PC vs GitHub</span>
                        </p>
                        <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[var(--mr-text-primary)]">
                          {active.pcDiff.localVersion ?? 'Non scanné'}{' '}
                          <span className="font-sans font-normal text-[var(--mr-text-tertiary)]">/</span>{' '}
                          {active.pcDiff.githubVersion ?? '—'}
                        </p>
                        <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">
                          {active.pcDiff.label}
                        </p>
                      </div>
                      <div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="-ml-2"
                          onClick={() => onNavigate('pc-sync')}
                        >
                          Comparatif →
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-col justify-between gap-3 p-4">
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-secondary)]">
                          <Package className="h-3.5 w-3.5" />
                          <span>Dépendances & CVE</span>
                        </p>
                        <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[var(--mr-text-primary)]">
                          {active.project.dependencies?.length ?? 0} paquets
                        </p>
                        <div className="mt-1.5">
                          {active.health.vulnCount > 0 ? (
                            <Badge size="sm" variant="subtle" tone="danger">
                              {active.health.vulnCount} CVE
                            </Badge>
                          ) : active.health.outdatedDeps > 0 ? (
                            <Badge size="sm" variant="subtle" tone="warning">
                              {active.health.outdatedDeps} MAJ ({active.health.majorDeps} maj.)
                            </Badge>
                          ) : (active.project.dependencies?.length ?? 0) > 0 ? (
                            <Badge size="sm" variant="subtle" tone="success">
                              À jour · 0 CVE
                            </Badge>
                          ) : (
                            <span className="text-xs text-[var(--mr-text-tertiary)]">
                              Pas encore audité
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          loading={auditingIds.has(active.project.id)}
                          onClick={() => onAuditDepsOne(active.project.id)}
                        >
                          Auditer
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onNavigate('dependencies')}
                        >
                          Voir →
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-col justify-between gap-3 p-4">
                      <div className="space-y-2">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-secondary)]">
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Coffre .env</span>
                        </p>
                        <p className="font-mono text-sm font-semibold tabular-nums text-[var(--mr-text-primary)]">
                          {activeEnvStats.configured}/{activeEnvStats.total} renseignées
                        </p>
                        {activeEnvStats.total > 0 ? (
                          <Progress
                            value={activeEnvStats.configured}
                            max={activeEnvStats.total}
                            tone={activeEnvStats.missing > 0 ? 'warning' : 'success'}
                            aria-label="Complétude des variables .env"
                          />
                        ) : (
                          <p className="text-xs text-[var(--mr-text-tertiary)]">
                            Aucune variable liée
                          </p>
                        )}
                      </div>
                      <div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="-ml-2"
                          onClick={() => onNavigate('env')}
                        >
                          Ouvrir .env →
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Structured DataList */}
                  <DataList items={activeDataListItems} size="sm" divided />

                  {active.project.notes && (
                    <>
                      <Divider />
                      <div>
                        <p className="text-xs font-medium text-[var(--mr-text-tertiary)]">
                          Notes techniques
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--mr-text-secondary)]">
                          {active.project.notes}
                        </p>
                      </div>
                    </>
                  )}

                  {/* Footer Shortcuts */}
                  <Divider />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {active.project.repo ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onPullEnvTemplateOne(active.project.id)}
                      >
                        Importer .env.example depuis GitHub
                      </Button>
                    ) : (
                      <span />
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      iconLeading={<Settings2 className="h-3.5 w-3.5" />}
                      onClick={() => setDetailTab('config')}
                    >
                      Modifier la fiche
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 p-6">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <Input
                      label="Nom du projet"
                      size="sm"
                      value={active.project.name}
                      onChange={(e) => onUpdateProject(active.project.id, { name: e.target.value })}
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
                    <div className="sm:col-span-2">
                      <Input
                        label="Description"
                        size="sm"
                        value={active.project.summary}
                        onChange={(e) =>
                          onUpdateProject(active.project.id, { summary: e.target.value })
                        }
                        placeholder="Courte description du projet"
                      />
                    </div>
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
                    <Input
                      label="Paquet npm (optionnel)"
                      size="sm"
                      value={active.project.npmPackage ?? ''}
                      onChange={(e) =>
                        onUpdateProject(active.project.id, {
                          npmPackage: e.target.value || undefined,
                        })
                      }
                      placeholder="ex: @monority/ui"
                    />
                    <div className="sm:col-span-2">
                      <Input
                        label="Site web / Documentation (optionnel)"
                        size="sm"
                        value={active.project.homepage ?? ''}
                        onChange={(e) =>
                          onUpdateProject(active.project.id, {
                            homepage: e.target.value || undefined,
                          })
                        }
                        placeholder="https://monority.dev"
                      />
                    </div>
                  </div>

                  <Textarea
                    label="Notes techniques / commandes rapides"
                    rows={3}
                    value={active.project.notes ?? ''}
                    onChange={(e) => onUpdateProject(active.project.id, { notes: e.target.value })}
                    placeholder="Ex: npm run build, vérifier Docker GHCR, port local 4173…"
                  />
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
