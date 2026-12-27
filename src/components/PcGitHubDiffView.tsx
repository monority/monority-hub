import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  FolderSearch,
  GitBranch,
  HardDrive,
  KeyRound,
  Laptop,
  Link2,
  Lock,
  Merge,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { EmptyState } from '@monority/ui/empty-state';
import { Input } from '@monority/ui/input';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { StatCard } from '@monority/ui/stat-card';
import {
  compareProjectLocalVsGitHub,
  safeExternalUrl,
  type PcGitHubStatus,
} from '../lib/audit';
import { formatRelativeDate } from '../lib/github';
import { findDuplicateProjectPairs } from '../lib/localScanner';
import type { EnvVarEntry, GitHubConnectionStatus, RepoEntry } from '../types';

interface PcGitHubDiffViewProps {
  projects: RepoEntry[];
  envVars: EnvVarEntry[];
  workspacePath?: string;
  scanningWorkspace: boolean;
  syncingIds: Set<string>;
  syncingAll: boolean;
  githubStatus?: GitHubConnectionStatus | null;
  onSyncOne: (projectId: string) => void;
  onSyncAll: () => void;
  onQuickScanWorkspace: () => void;
  onOpenLocalScanner: (projectId?: string) => void;
  onOpenGitHubAuth: () => void;
  onSelectProject: (projectId: string) => void;
  onLinkProjectToGitHub: (projectId: string, repoInput: string) => Promise<boolean>;
  onMergeProjects: (localSourceId: string, githubTargetId: string) => void;
  onMergeDuplicatePairs: (
    pairs: Array<{ localProject: RepoEntry; githubProject: RepoEntry }>
  ) => void;
}

type DiffFilter = 'all' | 'drift' | 'synced' | 'unscanned' | 'local_only';

function statusMeta(status: PcGitHubStatus): {
  toneClass: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'synced':
      return { toneClass: 'text-emerald-600 dark:text-emerald-400', icon: CheckCircle2 };
    case 'pc_behind':
      return { toneClass: 'text-amber-600 dark:text-amber-400', icon: ArrowDownCircle };
    case 'pc_ahead':
      return { toneClass: 'text-sky-600 dark:text-sky-400', icon: ArrowUpCircle };
    case 'local_only':
      return { toneClass: 'text-[var(--mr-text-secondary)]', icon: HardDrive };
    case 'github_unreleased':
      return { toneClass: 'text-[var(--mr-text-secondary)]', icon: AlertTriangle };
    default:
      return { toneClass: 'text-[var(--mr-text-tertiary)]', icon: Laptop };
  }
}

export function PcGitHubDiffView({
  projects,
  envVars,
  workspacePath,
  scanningWorkspace,
  syncingIds,
  syncingAll,
  githubStatus,
  onSyncOne,
  onSyncAll,
  onQuickScanWorkspace,
  onOpenLocalScanner,
  onOpenGitHubAuth,
  onSelectProject,
  onLinkProjectToGitHub,
  onMergeProjects,
  onMergeDuplicatePairs,
}: PcGitHubDiffViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<DiffFilter>('all');
  const [linkingProjectId, setLinkingProjectId] = useState<string | null>(null);
  const [linkRepoInput, setLinkRepoInput] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [submittingLink, setSubmittingLink] = useState(false);

  const duplicatePairs = useMemo(() => findDuplicateProjectPairs(projects), [projects]);

  // GitHub projects not yet linked to a local PC folder (candidates for merging with a local-only project)
  const unlinkedGitHubProjects = useMemo(
    () => projects.filter((p) => Boolean(p.repo.trim()) && !p.localPath),
    [projects]
  );

  const rows = useMemo(() => {
    const rank: Record<PcGitHubStatus, number> = {
      pc_behind: 0,
      pc_ahead: 1,
      not_scanned_locally: 2,
      github_unreleased: 3,
      local_only: 4,
      synced: 5,
    };

    return projects
      .map((project) => ({
        project,
        diff: compareProjectLocalVsGitHub(project, envVars),
      }))
      .sort((a, b) => rank[a.diff.status] - rank[b.diff.status]);
  }, [projects, envVars]);

  const counts = useMemo(() => {
    let synced = 0;
    let behind = 0;
    let ahead = 0;
    let unscanned = 0;
    let unreleased = 0;
    let localOnly = 0;

    for (const r of rows) {
      if (r.diff.status === 'synced') synced += 1;
      else if (r.diff.status === 'pc_behind') behind += 1;
      else if (r.diff.status === 'pc_ahead') ahead += 1;
      else if (r.diff.status === 'local_only') localOnly += 1;
      else if (r.diff.status === 'github_unreleased') unreleased += 1;
      else unscanned += 1;
    }
    return { synced, behind, ahead, drift: behind + ahead, unscanned, unreleased, localOnly };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(({ project, diff }) => {
      if (filter === 'drift' && diff.status !== 'pc_behind' && diff.status !== 'pc_ahead') {
        return false;
      }
      if (filter === 'synced' && diff.status !== 'synced') return false;
      if (
        filter === 'unscanned' &&
        diff.status !== 'not_scanned_locally' &&
        diff.status !== 'github_unreleased'
      ) {
        return false;
      }
      if (filter === 'local_only' && diff.status !== 'local_only') return false;

      if (!q) return true;
      return (
        project.name.toLowerCase().includes(q) ||
        project.repo.toLowerCase().includes(q) ||
        (project.localPath?.toLowerCase().includes(q) ?? false) ||
        diff.label.toLowerCase().includes(q)
      );
    });
  }, [rows, filter, query]);

  const openInlineLink = (project: RepoEntry) => {
    if (linkingProjectId === project.id) {
      setLinkingProjectId(null);
      return;
    }
    setLinkingProjectId(project.id);
    setLinkRepoInput('');
    setMergeTargetId(unlinkedGitHubProjects[0]?.id ?? '');
  };

  const handleConfirmLink = async (projectId: string) => {
    if (!linkRepoInput.trim()) return;
    setSubmittingLink(true);
    try {
      const ok = await onLinkProjectToGitHub(projectId, linkRepoInput.trim());
      if (ok) {
        setLinkingProjectId(null);
        setLinkRepoInput('');
      }
    } finally {
      setSubmittingLink(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
            Comparatif PC vs GitHub
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            Compare instantanément tes dossiers locaux (versions, remote Git, dépendances, .env) face à tes dépôts GitHub.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {workspacePath ? (
            <>
              <Button
                variant="primary"
                size="sm"
                loading={scanningWorkspace}
                iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                onClick={onQuickScanWorkspace}
              >
                Tout scanner (PC)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenLocalScanner()}
              >
                Autre dossier
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              size="sm"
              iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
              onClick={() => onOpenLocalScanner()}
            >
              Scanner mon PC
            </Button>
          )}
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
            loading={syncingAll}
            iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onSyncAll}
          >
            Sync GitHub
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Synchronisés"
          value={counts.synced}
          description="PC = GitHub"
          tone={counts.synced > 0 ? 'success' : 'neutral'}
        />
        <StatCard
          label="PC en retard"
          value={counts.behind}
          description="git pull ou MAJ à faire"
          tone={counts.behind > 0 ? 'warning' : 'neutral'}
        />
        <StatCard
          label="PC en avance"
          value={counts.ahead}
          description="Release à publier"
          tone={counts.ahead > 0 ? 'info' : 'neutral'}
        />
        <StatCard
          label="À scanner sur PC"
          value={counts.unscanned}
          description={
            counts.unreleased > 0
              ? `${counts.localOnly} PC seul · ${counts.unreleased} sans release`
              : `${counts.localOnly} uniquement PC`
          }
          tone="neutral"
        />
      </div>

      {duplicatePairs.length > 0 && (
        <Callout
          size="sm"
          tone="warning"
          title={`${duplicatePairs.length} doublon${duplicatePairs.length > 1 ? 's' : ''} PC ↔ GitHub détecté${duplicatePairs.length > 1 ? 's' : ''}`}
          description={`Des dossiers locaux et dépôts GitHub semblent correspondre (${duplicatePairs
            .slice(0, 3)
            .map((p) => `${p.localProject.name} ↔ ${p.githubProject.repo}`)
            .join(', ')}${duplicatePairs.length > 3 ? '…' : ''}). Fusionne-les en 1 clic pour garder un seul suivi propre.`}
          actionLabel={`Fusionner (${duplicatePairs.length})`}
          onAction={() => onMergeDuplicatePairs(duplicatePairs)}
        />
      )}

      {counts.unscanned > 0 && (
        <Callout
          size="sm"
          tone="info"
          title="Comment alimenter le côté PC ?"
          description="Clique sur « Scanner » sur n’importe quelle ligne (ou scanne tout ton dossier projets) : Monority Hub lit localement .git/config, package.json / Cargo.toml et tes .env pour relier automatiquement chaque dossier à son dépôt GitHub."
          actionLabel="Scanner un dossier"
          onAction={() => onOpenLocalScanner()}
        />
      )}

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          size="sm"
          value={filter}
          onValueChange={(v) => setFilter(v as DiffFilter)}
          options={[
            { value: 'all', label: `Tous (${rows.length})` },
            { value: 'drift', label: `Écarts (${counts.drift})` },
            { value: 'synced', label: `Sync (${counts.synced})` },
            { value: 'unscanned', label: `À vérifier (${counts.unscanned + counts.unreleased})` },
            { value: 'local_only', label: `PC seul (${counts.localOnly})` },
          ]}
        />
        <div className="w-full sm:w-64">
          <SearchField
            size="sm"
            clearable
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            placeholder="Filtrer un projet ou dossier…"
          />
        </div>
      </div>

      {/* Comparison Table */}
      <Card padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="Aucun projet dans ce filtre"
              description="Essaie un autre filtre ou scanne un dossier local pour l’ajouter au comparatif."
              action={
                <Button size="sm" variant="outline" onClick={() => setFilter('all')}>
                  Afficher tous les projets
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] text-xs font-medium text-[var(--mr-text-secondary)]">
                  <th className="px-4 py-2.5">Projet</th>
                  <th className="px-4 py-2.5">Sur mon PC</th>
                  <th className="px-4 py-2.5">Sur GitHub</th>
                  <th className="px-4 py-2.5">Verdict</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                {filtered.map(({ project, diff }) => {
                  const meta = statusMeta(diff.status);
                  const Icon = meta.icon;
                  const isSyncing = syncingIds.has(project.id);
                  const isLinking = linkingProjectId === project.id;
                  const ghUrl = project.repo
                    ? safeExternalUrl(`https://github.com/${project.repo}`)
                    : null;

                  return (
                    <Fragment key={project.id}>
                      <tr className="transition-colors hover:bg-[var(--mr-bg-sunken)]">
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            onClick={() => onSelectProject(project.id)}
                            className="text-left font-medium text-[var(--mr-text-primary)] hover:underline"
                          >
                            {project.name}
                          </button>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--mr-text-tertiary)]">
                            <span>{project.category}</span>
                            {project.localPath && (
                              <>
                                <span>·</span>
                                <span className="font-mono">{project.localPath}</span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="font-mono text-xs tabular-nums text-[var(--mr-text-primary)]">
                            {diff.localVersion ?? 'Non détectée'}
                          </div>
                          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--mr-text-secondary)]">
                            {diff.localDepsCount} dép. · {diff.localEnvCount} .env
                          </div>
                          {project.gitBranch && (
                            <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                              <GitBranch className="h-3 w-3" />
                              <span>{project.gitBranch}</span>
                            </div>
                          )}
                          {project.localScannedAt && (
                            <div className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                              Scanné {formatRelativeDate(project.localScannedAt)}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="font-mono text-xs tabular-nums text-[var(--mr-text-primary)]">
                            {diff.githubVersion ?? '—'}
                          </div>
                          {project.repo ? (
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--mr-text-secondary)]">
                              {project.isPrivate && (
                                <Lock
                                  className="h-3 w-3 shrink-0 text-[var(--mr-text-tertiary)]"
                                  aria-label="Dépôt privé"
                                />
                              )}
                              <span className="font-mono">{project.repo}</span>
                              {ghUrl && (
                                <a
                                  href={ghUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[var(--mr-text-tertiary)] hover:text-[var(--mr-text-primary)]"
                                  aria-label={`Ouvrir ${project.repo} sur GitHub`}
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ) : (
                            <div className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                              Aucun dépôt GitHub lié
                            </div>
                          )}
                          {project.pushedAt && (
                            <div className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                              Push {formatRelativeDate(project.pushedAt)}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className={`flex items-center gap-1.5 text-xs font-medium ${meta.toneClass}`}>
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span>{diff.label}</span>
                          </div>
                          <p className="mt-0.5 max-w-xs text-[11px] leading-relaxed text-[var(--mr-text-secondary)]">
                            {diff.detail}
                          </p>
                        </td>

                        <td className="px-4 py-3 text-right align-top">
                          <div className="flex items-center justify-end gap-1.5">
                            {!project.repo && (
                              <Button
                                size="sm"
                                variant={isLinking ? 'primary' : 'outline'}
                                iconLeading={<Link2 className="h-3.5 w-3.5" />}
                                onClick={() => openInlineLink(project)}
                              >
                                Lier GitHub
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                              onClick={() => onOpenLocalScanner(project.id)}
                            >
                              Scanner
                            </Button>
                            {project.repo && (
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={isSyncing}
                                iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                                onClick={() => onSyncOne(project.id)}
                                aria-label={`Synchroniser ${project.name} avec GitHub`}
                                title="Synchroniser GitHub"
                              />
                            )}
                          </div>
                        </td>
                      </tr>

                      {isLinking && !project.repo && (
                        <tr className="bg-[var(--mr-bg-sunken)]">
                          <td colSpan={5} className="px-4 py-3">
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleConfirmLink(project.id);
                                }}
                                className="flex flex-1 flex-wrap items-end gap-2"
                              >
                                <div className="min-w-[220px] flex-1">
                                  <Input
                                    size="sm"
                                    label="Associer un dépôt GitHub"
                                    value={linkRepoInput}
                                    onChange={(e) => setLinkRepoInput(e.target.value)}
                                    placeholder="monority/mon-depot ou URL github.com"
                                    className="font-mono"
                                  />
                                </div>
                                <Button
                                  type="submit"
                                  size="sm"
                                  variant="primary"
                                  loading={submittingLink}
                                  disabled={!linkRepoInput.trim() || submittingLink}
                                  iconLeading={<Link2 className="h-3.5 w-3.5" />}
                                >
                                  Lier & sync
                                </Button>
                              </form>

                              {unlinkedGitHubProjects.length > 0 && (
                                <div className="flex flex-wrap items-end gap-2 border-t border-[var(--mr-border-subtle)] pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                                  <div className="min-w-[220px]">
                                    <Select
                                      size="sm"
                                      label="Ou fusionner avec un dépôt déjà dans le hub"
                                      value={mergeTargetId}
                                      onChange={(e) => setMergeTargetId(e.target.value)}
                                      options={unlinkedGitHubProjects.map((g) => ({
                                        value: g.id,
                                        label: `${g.name} (${g.repo})`,
                                      }))}
                                    />
                                  </div>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={!mergeTargetId}
                                    iconLeading={<Merge className="h-3.5 w-3.5" />}
                                    onClick={() => {
                                      if (!mergeTargetId) return;
                                      onMergeProjects(project.id, mergeTargetId);
                                      setLinkingProjectId(null);
                                    }}
                                  >
                                    Fusionner
                                  </Button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

