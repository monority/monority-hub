import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Code2,
  ExternalLink,
  Eye,
  EyeOff,
  FolderGit2,
  FolderOpen,
  FolderSearch,
  GitBranch,
  Github,
  KeyRound,
  Link2,
  ListChecks,
  Lock,
  Merge,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Tag,
  Terminal,
  Trash2,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { CopyButton } from '@monority/ui/copy-button';
import { DataList, type DataListItem } from '@monority/ui/data-list';
import { DropdownMenu, type DropdownMenuItemData } from '@monority/ui/dropdown-menu';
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
import { StatusDot } from '@monority/ui/status-dot';
import { Tabs } from '@monority/ui/tabs';
import { Textarea } from '@monority/ui/textarea';
import { Tooltip } from '@monority/ui/tooltip';
import {
  compareProjectLocalVsGitHub,
  computeProjectHealth,
  isLikelySecretKey,
  safeExternalUrl,
  type ProjectHealthIssue,
} from '../lib/audit';
import { formatRelativeDate } from '../lib/github';
import { createUniqueId } from '../lib/id';
import { findDuplicateProjectPairs } from '../lib/localScanner';
import type {
  EnvScope,
  EnvVarEntry,
  GitHubConnectionStatus,
  ItemCategory,
  ProjectDetailTab,
  RepoEntry,
} from '../types';
import { MarkdownView } from './MarkdownView';
import { ProjectAddModal } from './ProjectAddModal';

interface ProjectsViewProps {
  projects: RepoEntry[];
  envVars: EnvVarEntry[];
  owner: string;
  openProjectId: string | null;
  activeTab: ProjectDetailTab;
  syncingIds: Set<string>;
  auditingIds: Set<string>;
  syncingAll: boolean;
  auditingAll: boolean;
  scanningAccount: boolean;
  scanningWorkspace: boolean;
  addingRepo: boolean;
  hasWorkspacePath: boolean;
  githubStatus?: GitHubConnectionStatus | null;
  onOpenProject: (id: string, tab?: ProjectDetailTab) => void;
  onCloseProject: () => void;
  onChangeTab: (tab: ProjectDetailTab) => void;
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
  onSetEnvVars: (next: EnvVarEntry[]) => void;
  onSyncOne: (id: string) => void;
  onFullSyncOne: (id: string) => void;
  onScanLocalOne: (id: string) => void;
  onSyncBatch: (ids: string[], mode: 'sync' | 'full' | 'deps') => void;
  onSyncAll: () => void;
  onAuditDepsOne: (id: string) => void;
  onAuditCveOne: (id: string) => void;
  onAuditAllDeps: () => void;
  onPullEnvTemplateOne: (id: string) => void;
  onLinkProjectToGitHub: (projectId: string, repoInput: string) => Promise<boolean>;
  onMergeProjects: (localSourceId: string, githubTargetId: string) => void;
  onMergeDuplicatePairs: (
    pairs: Array<{ localProject: RepoEntry; githubProject: RepoEntry }>
  ) => void;
  onScanAccount: () => void;
  onQuickScanWorkspace: () => void;
  onOpenGitHubAuth: () => void;
  onOpenLocalScanner: (projectId?: string) => void;
  onRefreshGitStatus: (project: RepoEntry) => void;
  onGitAction: (project: RepoEntry, action: 'status' | 'fetch' | 'pull') => void;
  onOpenLocalTool: (project: RepoEntry, target: 'vscode' | 'terminal' | 'folder') => void;
  onOpenConsole: (projectId?: string) => void;
  consoleRunning?: boolean;
}

type ListFilter = 'all' | 'attention' | 'drift' | 'cve';
type DepFilter = 'all' | 'outdated' | 'cve';
type DocKind = 'readme' | 'releases' | 'license';

const SCOPE_OPTIONS: Array<{ value: EnvScope; label: string }> = [
  { value: 'local', label: 'local' },
  { value: 'dev', label: 'dev' },
  { value: 'staging', label: 'staging' },
  { value: 'prod', label: 'prod' },
];

export function ProjectsView({
  projects,
  envVars,
  owner,
  openProjectId,
  activeTab,
  syncingIds,
  auditingIds,
  syncingAll,
  auditingAll,
  scanningAccount,
  scanningWorkspace,
  addingRepo,
  hasWorkspacePath,
  githubStatus,
  onOpenProject,
  onCloseProject,
  onChangeTab,
  onAddGitHubRepo,
  onAddManualProject,
  onUpdateProject,
  onDeleteProject,
  onSetEnvVars,
  onSyncOne,
  onFullSyncOne,
  onScanLocalOne,
  onSyncBatch,
  onSyncAll,
  onAuditDepsOne,
  onAuditCveOne,
  onAuditAllDeps,
  onPullEnvTemplateOne,
  onLinkProjectToGitHub,
  onMergeProjects,
  onMergeDuplicatePairs,
  onScanAccount,
  onQuickScanWorkspace,
  onOpenGitHubAuth,
  onOpenLocalScanner,
  onRefreshGitStatus,
  onGitAction,
  onOpenLocalTool,
  onOpenConsole,
  consoleRunning = false,
}: ProjectsViewProps) {
  // List pane state
  const [search, setSearch] = useState('');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [mobileShowDetail, setMobileShowDetail] = useState(Boolean(openProjectId));
  const [listCollapsed, setListCollapsed] = useState(false);

  // Detail form state
  const [editSummary, setEditSummary] = useState('');
  const [editHomepage, setEditHomepage] = useState('');
  const [editNpmPackage, setEditNpmPackage] = useState('');
  const [editLocalPath, setEditLocalPath] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [linkRepoInput, setLinkRepoInput] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [linkingRepo, setLinkingRepo] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Dependencies tab state
  const [depFilter, setDepFilter] = useState<DepFilter>('all');
  const [depSearch, setDepSearch] = useState('');

  // Env tab state
  const [revealedEnvIds, setRevealedEnvIds] = useState<Set<string>>(new Set());
  const [envModalOpen, setEnvModalOpen] = useState(false);
  const [newEnvKey, setNewEnvKey] = useState('');
  const [newEnvValue, setNewEnvValue] = useState('');
  const [newEnvScope, setNewEnvScope] = useState<EnvScope>('local');
  const [newEnvRequired, setNewEnvRequired] = useState(true);
  const [newEnvNote, setNewEnvNote] = useState('');

  // Docs & Releases tab state
  const [docKind, setDocKind] = useState<DocKind>('readme');
  const [docEditing, setDocEditing] = useState(false);

  const enrichedProjects = useMemo(() => {
    return projects
      .map((project) => ({
        project,
        health: computeProjectHealth(project, envVars),
        pcDiff: compareProjectLocalVsGitHub(project, envVars),
      }))
      .sort((a, b) => {
        if (Boolean(a.project.pinned) !== Boolean(b.project.pinned)) {
          return a.project.pinned ? -1 : 1;
        }
        return a.project.name.localeCompare(b.project.name, 'fr');
      });
  }, [projects, envVars]);

  const duplicatePairs = useMemo(() => findDuplicateProjectPairs(projects), [projects]);

  const counts = useMemo(() => {
    let attention = 0;
    let drift = 0;
    let cve = 0;
    for (const item of enrichedProjects) {
      if (item.health.status === 'attention' || item.health.status === 'update_available') {
        attention += 1;
      }
      if (item.pcDiff.status === 'pc_behind' || item.pcDiff.status === 'pc_ahead') {
        drift += 1;
      }
      if (item.health.vulnCount > 0) {
        cve += 1;
      }
    }
    return { attention, drift, cve };
  }, [enrichedProjects]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedProjects.filter(({ project, health, pcDiff }) => {
      if (listFilter === 'attention') {
        if (health.status !== 'attention' && health.status !== 'update_available') return false;
      } else if (listFilter === 'drift') {
        if (pcDiff.status !== 'pc_behind' && pcDiff.status !== 'pc_ahead') return false;
      } else if (listFilter === 'cve') {
        if (health.vulnCount === 0) return false;
      }
      if (q) {
        return (
          project.name.toLowerCase().includes(q) ||
          (project.repo ?? '').toLowerCase().includes(q) ||
          (project.localPath ?? '').toLowerCase().includes(q) ||
          (project.summary ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [enrichedProjects, listFilter, search]);

  // Direct active project for right pane: always resolve to an existing project when available
  const activeEntry = useMemo(() => {
    if (openProjectId) {
      const exact = enrichedProjects.find((item) => item.project.id === openProjectId);
      if (exact) return exact;
    }
    return filteredProjects[0] ?? enrichedProjects[0] ?? null;
  }, [openProjectId, enrichedProjects, filteredProjects]);

  const activeProject = activeEntry?.project ?? null;

  // Sync detail fields whenever the selected project changes
  useEffect(() => {
    if (!activeProject) return;
    setEditSummary(activeProject.summary ?? '');
    setEditHomepage(activeProject.homepage ?? '');
    setEditNpmPackage(activeProject.npmPackage ?? '');
    setEditLocalPath(activeProject.localPath ?? '');
    setEditNotes(activeProject.notes ?? '');
    setLinkRepoInput('');
    setMergeTargetId('');
    setDepFilter('all');
    setDepSearch('');
    setDocKind('readme');
    setDocEditing(false);
    setConfirmDeleteOpen(false);
  }, [activeProject?.id]);

  // Sync mobile view when parent explicitly opens a project (e.g. from Overview or Command Palette)
  useEffect(() => {
    if (openProjectId) {
      setMobileShowDetail(true);
    }
  }, [openProjectId]);

  const handleSelectProject = (id: string, tab?: ProjectDetailTab) => {
    onOpenProject(id, tab ?? activeTab);
    setMobileShowDetail(true);
  };

  const handleExitBatchMode = () => {
    setBatchMode(false);
    setSelectedIds(new Set());
  };

  const toggleProjectSelection = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  // Derived data for the active project in the right pane
  const health = activeEntry?.health ?? null;
  const pcDiff = activeEntry?.pcDiff ?? null;
  const isSyncing = activeProject ? syncingIds.has(activeProject.id) : false;
  const isAuditing = activeProject ? auditingIds.has(activeProject.id) : false;
  const githubUrl = activeProject?.repo
    ? safeExternalUrl(`https://github.com/${activeProject.repo}`)
    : null;
  const homepageUrl = safeExternalUrl(activeProject?.homepage);

  const projectDeps = activeProject?.dependencies ?? [];
  const outdatedDepsCount = projectDeps.filter(
    (d) => d.updateKind === 'major' || d.updateKind === 'minor' || d.updateKind === 'patch'
  ).length;
  const totalVulns = projectDeps.reduce((acc, d) => acc + (d.vulnerabilities?.length ?? 0), 0);

  const filteredDeps = projectDeps.filter((dep) => {
    if (depFilter === 'cve' && (dep.vulnerabilities?.length ?? 0) === 0) return false;
    if (
      depFilter === 'outdated' &&
      dep.updateKind !== 'major' &&
      dep.updateKind !== 'minor' &&
      dep.updateKind !== 'patch'
    ) {
      return false;
    }
    if (depSearch.trim()) {
      return dep.name.toLowerCase().includes(depSearch.trim().toLowerCase());
    }
    return true;
  });

  const projectEnvVars = activeProject
    ? envVars.filter((e) => e.projectId === activeProject.id)
    : [];
  const missingProjectEnvCount = projectEnvVars.filter((e) => e.required && !e.configured).length;
  const projectReleases = activeProject?.releases ?? [];

  const unlinkedGitHubProjects = activeProject
    ? projects.filter(
        (p) => p.id !== activeProject.id && Boolean(p.repo?.trim()) && !p.localPath
      )
    : [];

  const detailsDirty = activeProject
    ? editSummary !== (activeProject.summary ?? '') ||
      editHomepage !== (activeProject.homepage ?? '') ||
      editNpmPackage !== (activeProject.npmPackage ?? '') ||
      editLocalPath !== (activeProject.localPath ?? '') ||
      editNotes !== (activeProject.notes ?? '')
    : false;

  const handleSaveDetails = (e: FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    onUpdateProject(activeProject.id, {
      summary: editSummary.trim(),
      homepage: editHomepage.trim() || undefined,
      npmPackage: editNpmPackage.trim() || undefined,
      localPath: editLocalPath.trim() || undefined,
      notes: editNotes.trim() || undefined,
    });
  };

  const handleLinkRepo = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeProject || !linkRepoInput.trim()) return;
    setLinkingRepo(true);
    try {
      const ok = await onLinkProjectToGitHub(activeProject.id, linkRepoInput.trim());
      if (ok) setLinkRepoInput('');
    } finally {
      setLinkingRepo(false);
    }
  };

  const handleAddProjectEnv = (e: FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    const cleanKey = newEnvKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!cleanKey) return;
    const entry: EnvVarEntry = {
      id: createUniqueId(`env-${activeProject.id}-${newEnvScope}-${cleanKey}`),
      projectId: activeProject.id,
      key: cleanKey,
      value: newEnvValue,
      scope: newEnvScope,
      required: newEnvRequired,
      isSecret: isLikelySecretKey(cleanKey),
      configured: newEnvValue.trim().length > 0,
      note: newEnvNote.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    onSetEnvVars([entry, ...envVars]);
    setNewEnvKey('');
    setNewEnvValue('');
    setNewEnvNote('');
    setEnvModalOpen(false);
  };

  const toggleRevealEnv = (id: string) => {
    setRevealedEnvIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pcDataItems: DataListItem[] =
    activeProject && pcDiff
      ? [
          { label: 'Statut PC / GitHub', value: pcDiff.label },
          {
            label: 'Version sur le PC',
            value: (
              <span className="font-mono tabular-nums">{pcDiff.localVersion ?? 'Non scanné'}</span>
            ),
          },
          {
            label: 'Version GitHub',
            value: (
              <span className="font-mono tabular-nums">
                {pcDiff.githubVersion ?? 'Aucune release'}
              </span>
            ),
          },
          {
            label: 'Dépôt GitHub',
            value: activeProject.repo ? (
              <span className="font-mono">{activeProject.repo}</span>
            ) : (
              'Non relié'
            ),
          },
          {
            label: 'Branche locale',
            value: activeProject.gitBranch ? (
              <span className="font-mono">{activeProject.gitBranch}</span>
            ) : (
              '—'
            ),
          },
          {
            label: 'Dossier PC',
            value: activeProject.localPath ? (
              <span className="break-all font-mono text-xs">{activeProject.localPath}</span>
            ) : (
              'Non scanné'
            ),
          },
          {
            label: 'Dernière synchronisation',
            value: formatRelativeDate(activeProject.lastSyncedAt),
          },
        ]
      : [];

  const resolveIssueAction = (issue: ProjectHealthIssue): { label: string; run: () => void } => {
    if (!activeProject) return { label: 'Voir', run: () => undefined };
    switch (issue.kind) {
      case 'cve':
      case 'major_deps':
      case 'outdated_deps':
        return { label: 'Voir dépendances', run: () => onChangeTab('dependencies') };
      case 'missing_env':
        return { label: 'Voir .env', run: () => onChangeTab('env') };
      case 'sync_error':
        return activeProject.repo && !githubStatus?.valid
          ? { label: 'Connecter GitHub', run: onOpenGitHubAuth }
          : { label: 'Réessayer', run: () => onSyncOne(activeProject.id) };
      default:
        return {
          label: 'Scanner dossier',
          run: () => onOpenLocalScanner(activeProject.id),
        };
    }
  };

  const filterChips: Array<{ value: ListFilter; label: string; count: number }> = [
    { value: 'all', label: 'Tous', count: projects.length },
    { value: 'attention', label: 'Alertes', count: counts.attention },
    { value: 'drift', label: 'Écarts', count: counts.drift },
    { value: 'cve', label: 'CVE', count: counts.cve },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Workspace Header */}
      <PageHeader size="sm">
        <PageHeaderMain>
          <PageHeaderTitle>Projets</PageHeaderTitle>
          <PageHeaderDescription>
            {projects.length} projet{projects.length > 1 ? 's' : ''}
            {counts.drift > 0 ? ` · ${counts.drift} écart(s) PC/GitHub` : ''}
            {counts.cve > 0 ? ` · ${counts.cve} avec CVE` : ''}
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          <Button
            size="sm"
            variant="outline"
            loading={scanningWorkspace}
            iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
            onClick={hasWorkspacePath ? onQuickScanWorkspace : () => onOpenLocalScanner()}
          >
            Scanner PC
          </Button>
          <Button
            size="sm"
            variant="outline"
            loading={syncingAll}
            iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onSyncAll}
          >
            Tout synchroniser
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

      {duplicatePairs.length > 0 && (
        <Callout
          size="sm"
          tone="info"
          title={`${duplicatePairs.length} doublon${duplicatePairs.length > 1 ? 's' : ''} PC / GitHub détecté${duplicatePairs.length > 1 ? 's' : ''}`}
          description="Un projet scanné sur ton PC correspond déjà à un dépôt GitHub suivi."
          actionLabel="Fusionner automatiquement"
          onAction={() => onMergeDuplicatePairs(duplicatePairs)}
        />
      )}

      {/* Empty Hub State */}
      {projects.length === 0 ? (
        <Card padding="lg">
          <EmptyState
            icon={<FolderGit2 className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
            title="Aucun projet suivi"
            description="Ajoute un dépôt GitHub ou scanne un dossier de ton PC pour commencer."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                  onClick={() => onOpenLocalScanner()}
                >
                  Scanner un dossier PC
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  iconLeading={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => setAddModalOpen(true)}
                >
                  Ajouter un projet
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        /* Master-Detail Split Layout: Project List Left + Direct Detail Right */
        <div
          className={`grid grid-cols-1 items-start gap-4 ${
            listCollapsed
              ? ''
              : 'lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)]'
          }`}
        >
          {/* LEFT PANE: Compact Project List */}
          <aside
            className={`${
              mobileShowDetail
                ? listCollapsed
                  ? 'hidden'
                  : 'hidden lg:block'
                : listCollapsed
                  ? 'block lg:hidden'
                  : 'block'
            } lg:sticky lg:top-4`}
          >
            <Card padding="none" className="flex flex-col overflow-hidden">
              {/* Search + Batch toggle */}
              <div className="space-y-2.5 border-b border-[var(--mr-border-subtle)] p-3">
                <div className="flex items-center gap-1.5">
                  <div className="min-w-0 flex-1">
                    <SearchField
                      size="sm"
                      clearable
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onClear={() => setSearch('')}
                      placeholder="Rechercher un projet…"
                    />
                  </div>
                  <Tooltip content={batchMode ? 'Quitter la sélection multiple' : 'Sélection multiple'}>
                    <IconButton
                      size="sm"
                      variant={batchMode ? 'secondary' : 'ghost'}
                      label={batchMode ? 'Quitter la sélection multiple' : 'Sélection multiple'}
                      onClick={() => {
                        if (batchMode) handleExitBatchMode();
                        else setBatchMode(true);
                      }}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                    </IconButton>
                  </Tooltip>
                </div>

                {/* Crisp 1-line filter bar */}
                <div className="grid grid-cols-4 gap-0.5 rounded-md bg-[var(--mr-bg-sunken)] p-0.5">
                  {filterChips.map((chip) => {
                    const active = listFilter === chip.value;
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => setListFilter(chip.value)}
                        className={`flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-[var(--mr-bg-surface)] text-[var(--mr-text-primary)] shadow-xs'
                            : 'text-[var(--mr-text-tertiary)] hover:text-[var(--mr-text-primary)]'
                        }`}
                      >
                        <span className="truncate">{chip.label}</span>
                        <span className="font-mono text-[10px] tabular-nums opacity-75">
                          {chip.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Batch Selection Controls */}
              {batchMode && (
                <div className="space-y-2 border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/60 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Checkbox
                      size="sm"
                      checked={
                        filteredProjects.length > 0 &&
                        filteredProjects.every(({ project }) => selectedIds.has(project.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(new Set(filteredProjects.map((x) => x.project.id)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                      label={
                        selectedIds.size > 0
                          ? `${selectedIds.size} sélectionné${selectedIds.size > 1 ? 's' : ''}`
                          : 'Tout sélectionner'
                      }
                    />
                    <button
                      type="button"
                      onClick={handleExitBatchMode}
                      className="text-[11px] text-[var(--mr-text-tertiary)] hover:text-[var(--mr-text-primary)]"
                    >
                      Fermer
                    </button>
                  </div>
                  {selectedIds.size > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => onSyncBatch(Array.from(selectedIds), 'full')}
                      >
                        Tout sync
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onSyncBatch(Array.from(selectedIds), 'sync')}
                      >
                        GitHub
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onSyncBatch(Array.from(selectedIds), 'deps')}
                      >
                        Déps
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Scrollable Project Rows */}
              <div className="max-h-[min(65vh,calc(100dvh-260px))] min-h-[200px] divide-y divide-[var(--mr-border-subtle)] overflow-y-auto overscroll-contain">
                {filteredProjects.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-[var(--mr-text-tertiary)]">
                    Aucun projet ne correspond à ce filtre.
                  </p>
                ) : (
                  filteredProjects.map(({ project, health: rowHealth, pcDiff: rowDiff }) => {
                    const isSelected = activeProject?.id === project.id;
                    const isRowSyncing = syncingIds.has(project.id) || auditingIds.has(project.id);
                    const hasDrift =
                      rowDiff.status === 'pc_behind' || rowDiff.status === 'pc_ahead';
                    const dotTone =
                      rowHealth.vulnCount > 0
                        ? 'danger'
                        : rowHealth.status === 'attention'
                          ? 'warning'
                          : rowHealth.status === 'update_available' || hasDrift
                            ? 'info'
                            : rowHealth.status === 'up_to_date'
                              ? 'success'
                              : 'neutral';

                    return (
                      <div
                        key={project.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectProject(project.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectProject(project.id);
                          }
                        }}
                        className={`group relative flex cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--mr-bg-sunken)]/85 text-[var(--mr-text-primary)]'
                            : 'hover:bg-[var(--mr-bg-sunken)]/45'
                        }`}
                      >
                        {isSelected && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-[var(--mr-accent-solid)]"
                          />
                        )}

                        {batchMode && (
                          <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                            <Checkbox
                              size="sm"
                              aria-label={`Sélectionner ${project.name}`}
                              checked={selectedIds.has(project.id)}
                              onChange={(e) =>
                                toggleProjectSelection(project.id, e.target.checked)
                              }
                            />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`truncate text-[13px] ${
                                  isSelected
                                    ? 'font-semibold text-[var(--mr-text-primary)]'
                                    : 'font-medium text-[var(--mr-text-primary)]'
                                }`}
                              >
                                {project.name}
                              </span>
                              {project.pinned && (
                                <Pin
                                  className="h-3 w-3 shrink-0 text-[var(--mr-accent-solid)]"
                                  aria-label="Épinglé"
                                />
                              )}
                              {project.isPrivate && (
                                <Lock
                                  className="h-3 w-3 shrink-0 text-[var(--mr-text-tertiary)]"
                                  aria-label="Privé"
                                />
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {rowHealth.vulnCount > 0 ? (
                                <span className="font-mono text-[10px] font-semibold tabular-nums text-rose-500">
                                  {rowHealth.vulnCount} CVE
                                </span>
                              ) : (
                                <StatusDot
                                  size="sm"
                                  tone={dotTone}
                                  label={rowDiff.label}
                                />
                              )}
                            </div>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-[11px] tabular-nums text-[var(--mr-text-tertiary)]">
                              {rowDiff.localVersion || rowDiff.githubVersion
                                ? `${rowDiff.localVersion ?? '—'} / ${rowDiff.githubVersion ?? '—'}`
                                : project.repo || project.localPath || 'Local'}
                              {project.localGit && project.localGit.dirtyCount > 0
                                ? ` · ${project.localGit.dirtyCount} mod.`
                                : ''}
                            </span>

                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`shrink-0 transition-opacity ${
                                isRowSyncing
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                              }`}
                            >
                              <Tooltip content="Tout synchroniser (console live)" side="top">
                                <IconButton
                                  size="sm"
                                  variant="ghost"
                                  loading={isRowSyncing}
                                  label={`Synchroniser ${project.name}`}
                                  onClick={() => onFullSyncOne(project.id)}
                                  className="h-6 min-h-0 w-6"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                </IconButton>
                              </Tooltip>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Subtle Left Pane Footer */}
              <div className="flex items-center justify-between border-t border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/35 px-3 py-2">
                <span className="font-mono text-[11px] tabular-nums text-[var(--mr-text-tertiary)]">
                  {filteredProjects.length} / {projects.length}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={auditingAll}
                  iconLeading={<ShieldAlert className="h-3 w-3" />}
                  onClick={onAuditAllDeps}
                >
                  Auditer déps
                </Button>
              </div>
            </Card>
          </aside>

          {/* RIGHT PANE: Direct Project Detail */}
          <section
            className={`@container min-w-0 space-y-4 ${mobileShowDetail ? 'block' : 'hidden lg:block'}`}
          >
            {/* Mobile back button only */}
            <div className="lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setMobileShowDetail(false);
                  onCloseProject();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-secondary)] hover:text-[var(--mr-text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Liste des projets
              </button>
            </div>

            {!activeProject || !health || !pcDiff ? (
              <Card padding="lg">
                <EmptyState
                  icon={<FolderGit2 className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                  title="Sélectionne un projet"
                  description="Choisis un projet dans la liste à gauche pour afficher sa fiche complète."
                />
              </Card>
            ) : (
              <div className="min-w-0 space-y-4">
                {/* Direct Project Header Card */}
                <Card padding="none" className="min-w-0">
                  <div className="flex flex-col gap-3 px-4 py-3.5 @[680px]:flex-row @[680px]:items-start @[680px]:justify-between @[680px]:px-5 @[680px]:py-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Tooltip
                          content={
                            listCollapsed
                              ? 'Afficher la liste des projets'
                              : 'Masquer la liste (plein écran)'
                          }
                        >
                          <IconButton
                            size="sm"
                            variant="ghost"
                            label={
                              listCollapsed
                                ? 'Afficher la liste des projets'
                                : 'Masquer la liste des projets'
                            }
                            className="hidden lg:inline-flex"
                            onClick={() => setListCollapsed((prev) => !prev)}
                          >
                            {listCollapsed ? (
                              <PanelLeftOpen className="h-3.5 w-3.5" />
                            ) : (
                              <PanelLeftClose className="h-3.5 w-3.5" />
                            )}
                          </IconButton>
                        </Tooltip>
                        <h2 className="break-words font-display text-lg font-semibold tracking-tight text-[var(--mr-text-primary)]">
                          {activeProject.name}
                        </h2>
                        {totalVulns > 0 && (
                          <Badge size="sm" variant="subtle" tone="danger">
                            {totalVulns} CVE
                          </Badge>
                        )}
                        {health.status === 'attention' && totalVulns === 0 && (
                          <Badge size="sm" variant="subtle" tone="warning">
                            À vérifier
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--mr-text-secondary)]">
                        {activeProject.repo && (
                          <span className="inline-flex items-center gap-1 break-all font-mono">
                            {activeProject.isPrivate && <Lock className="h-3 w-3 shrink-0" />}
                            {activeProject.repo}
                          </span>
                        )}
                        {activeProject.repo && <span aria-hidden="true">·</span>}
                        <span className="font-mono tabular-nums">
                          PC {pcDiff.localVersion ?? '—'} / GitHub {pcDiff.githubVersion ?? '—'}
                        </span>
                        {activeProject.gitBranch && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{activeProject.gitBranch}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--mr-text-tertiary)]">
                          Synchro {formatRelativeDate(activeProject.lastSyncedAt)}
                        </span>
                      </div>
                    </div>

                    {/* Streamlined Action Toolbar */}
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      <Tooltip content={activeProject.pinned ? 'Désépingler' : 'Épingler'}>
                        <IconButton
                          label={activeProject.pinned ? 'Désépingler' : 'Épingler'}
                          size="sm"
                          variant={activeProject.pinned ? 'secondary' : 'ghost'}
                          onClick={() =>
                            onUpdateProject(activeProject.id, { pinned: !activeProject.pinned })
                          }
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </IconButton>
                      </Tooltip>

                      {activeProject.localPath && (
                        <Tooltip content="Ouvrir dans VS Code">
                          <IconButton
                            label="Ouvrir dans VS Code"
                            size="sm"
                            variant="ghost"
                            onClick={() => onOpenLocalTool(activeProject, 'vscode')}
                          >
                            <Code2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </Tooltip>
                      )}

                      {githubUrl && (
                        <Tooltip content="Ouvrir sur GitHub">
                          <a
                            href={githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-[var(--mr-size-control-sm)] w-[var(--mr-size-control-sm)] items-center justify-center rounded-md text-[var(--mr-text-secondary)] transition-colors hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]"
                            aria-label="Ouvrir sur GitHub"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </Tooltip>
                      )}

                      {/* 1-click Full Sync + Targeted Actions Dropdown */}
                      <div className="ml-1 inline-flex items-center">
                        <Button
                          size="sm"
                          variant="primary"
                          loading={isSyncing || isAuditing}
                          iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                          onClick={() => onFullSyncOne(activeProject.id)}
                          className="rounded-r-none"
                        >
                          Tout synchroniser
                        </Button>
                        <DropdownMenu
                          align="end"
                          trigger={
                            <IconButton
                              size="sm"
                              variant="primary"
                              label="Options de synchronisation et actions"
                              className="rounded-l-none border-l border-white/20"
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </IconButton>
                          }
                          items={
                            [
                              {
                                value: 'github',
                                label: 'GitHub / npm uniquement',
                                icon: <Github className="h-3.5 w-3.5" />,
                                disabled: !activeProject.repo && !activeProject.npmPackage,
                                onSelect: () => onSyncOne(activeProject.id),
                              },
                              {
                                value: 'local',
                                label: activeProject.localPath
                                  ? 'Re-scanner dossier PC'
                                  : 'Scanner un dossier PC…',
                                icon: <FolderSearch className="h-3.5 w-3.5" />,
                                onSelect: () =>
                                  activeProject.localPath
                                    ? onScanLocalOne(activeProject.id)
                                    : onOpenLocalScanner(activeProject.id),
                              },
                              {
                                value: 'deps',
                                label: 'Auditer dépendances & CVE',
                                icon: <ShieldAlert className="h-3.5 w-3.5" />,
                                onSelect: () => onAuditDepsOne(activeProject.id),
                              },
                              {
                                value: 'env',
                                label: 'Importer .env.example GitHub',
                                icon: <KeyRound className="h-3.5 w-3.5" />,
                                disabled: !activeProject.repo,
                                onSelect: () => onPullEnvTemplateOne(activeProject.id),
                              },
                              { value: 'sep-git', label: '', type: 'separator' },
                              {
                                value: 'git-status',
                                label: 'Git status (local)',
                                icon: <GitBranch className="h-3.5 w-3.5" />,
                                disabled: !activeProject.localPath,
                                onSelect: () => onGitAction(activeProject, 'status'),
                              },
                              {
                                value: 'git-fetch',
                                label: 'Git fetch --all',
                                icon: <RefreshCw className="h-3.5 w-3.5" />,
                                disabled: !activeProject.localPath,
                                onSelect: () => onGitAction(activeProject, 'fetch'),
                              },
                              {
                                value: 'git-pull',
                                label: 'Git pull (--ff-only)',
                                icon: <RefreshCw className="h-3.5 w-3.5" />,
                                disabled: !activeProject.localPath,
                                onSelect: () => onGitAction(activeProject, 'pull'),
                              },
                              { value: 'sep-tools', label: '', type: 'separator' },
                              {
                                value: 'terminal',
                                label: 'Ouvrir le terminal système',
                                icon: <FolderOpen className="h-3.5 w-3.5" />,
                                disabled: !activeProject.localPath,
                                onSelect: () => onOpenLocalTool(activeProject, 'terminal'),
                              },
                              {
                                value: 'console',
                                label: 'Ouvrir la console intégrée',
                                icon: <Terminal className="h-3.5 w-3.5" />,
                                onSelect: () => onOpenConsole(activeProject.id),
                              },
                              { value: 'sep-del', label: '', type: 'separator' },
                              {
                                value: 'delete',
                                label: 'Retirer ce projet du hub',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                tone: 'danger',
                                onSelect: () => setConfirmDeleteOpen(true),
                              },
                            ] as DropdownMenuItemData[]
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* Adaptive Tab Strip Attached Directly to Project Header */}
                  <div className="overflow-x-auto border-t border-[var(--mr-border-subtle)] px-3 @[680px]:px-4">
                    <Tabs
                      size="sm"
                      variant="default"
                      value={activeTab}
                      onValueChange={(v) => onChangeTab(v as ProjectDetailTab)}
                      items={[
                        { value: 'overview', label: 'Aperçu & Git' },
                        {
                          value: 'dependencies',
                          label:
                            totalVulns > 0
                              ? `Dépendances (${totalVulns} CVE)`
                              : projectDeps.length > 0
                                ? `Dépendances (${projectDeps.length})`
                                : 'Dépendances',
                        },
                        {
                          value: 'env',
                          label:
                            missingProjectEnvCount > 0
                              ? `.env (${missingProjectEnvCount} manq.)`
                              : `.env (${projectEnvVars.length})`,
                        },
                        {
                          value: 'docs',
                          label:
                            projectReleases.length > 0
                              ? `Docs & Releases (${projectReleases.length})`
                              : 'Docs & Releases',
                        },
                      ]}
                    />
                  </div>
                </Card>

                {/* TAB 1: APERÇU & GIT */}
                {activeTab === 'overview' && (
                  <div className="space-y-4">
                    {health.issues.length > 0 && (
                      <Card
                        padding="none"
                        className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden"
                      >
                        <div className="px-4 py-2.5">
                          <h3 className="text-xs font-semibold text-[var(--mr-text-secondary)]">
                            Points à vérifier ({health.issues.length})
                          </h3>
                        </div>
                        {health.issues.map((issue, idx) => {
                          const act = resolveIssueAction(issue);
                          const tone: BadgeTone =
                            issue.severity === 'critical'
                              ? 'danger'
                              : issue.severity === 'warning'
                                ? 'warning'
                                : 'info';
                          return (
                            <div
                              key={`${issue.kind}-${idx}`}
                              className="flex flex-col gap-2 px-4 py-3 @[560px]:flex-row @[560px]:items-center @[560px]:justify-between"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge size="sm" variant="subtle" tone={tone}>
                                    {issue.severity === 'critical'
                                      ? 'Critique'
                                      : issue.severity === 'warning'
                                        ? 'À vérifier'
                                        : 'Info'}
                                  </Badge>
                                  <span className="text-xs font-medium text-[var(--mr-text-primary)]">
                                    {issue.title}
                                  </span>
                                </div>
                                <p className="break-words text-xs text-[var(--mr-text-secondary)]">
                                  {issue.detail}
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                className="shrink-0 self-start @[560px]:self-center"
                                onClick={act.run}
                              >
                                {act.label}
                              </Button>
                            </div>
                          );
                        })}
                      </Card>
                    )}

                    <div className="grid grid-cols-1 gap-4 @[860px]:grid-cols-12">
                      {/* Left Column: PC vs GitHub + Local Git */}
                      <div className="min-w-0 space-y-4 @[860px]:col-span-7">
                        <Card padding="md" className="min-w-0 space-y-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                              État PC vs GitHub
                            </h3>
                            {homepageUrl && (
                              <a
                                href={homepageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-[var(--mr-text-secondary)] hover:text-[var(--mr-text-primary)]"
                              >
                                Site web <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>

                          <p className="text-xs text-[var(--mr-text-secondary)]">{pcDiff.detail}</p>

                          <DataList size="sm" items={pcDataItems} />

                          {!activeProject.repo && (
                            <div className="space-y-3 border-t border-[var(--mr-border-subtle)] pt-3.5">
                              <form
                                onSubmit={(e) => void handleLinkRepo(e)}
                                className="flex flex-col gap-2 @[460px]:flex-row"
                              >
                                <div className="min-w-0 flex-1">
                                  <Input
                                    size="sm"
                                    value={linkRepoInput}
                                    onChange={(e) => setLinkRepoInput(e.target.value)}
                                    placeholder="Relier à GitHub (ex. monority/mon-projet)"
                                  />
                                </div>
                                <Button
                                  type="submit"
                                  size="sm"
                                  variant="outline"
                                  loading={linkingRepo}
                                  iconLeading={<Link2 className="h-3.5 w-3.5" />}
                                >
                                  Relier
                                </Button>
                              </form>

                              {unlinkedGitHubProjects.length > 0 && (
                                <div className="flex flex-col gap-2 @[460px]:flex-row">
                                  <div className="min-w-0 flex-1">
                                    <Select
                                      size="sm"
                                      value={mergeTargetId}
                                      onChange={(e) => setMergeTargetId(e.target.value)}
                                      options={[
                                        {
                                          value: '',
                                          label: 'Ou fusionner avec un dépôt déjà suivi…',
                                        },
                                        ...unlinkedGitHubProjects.map((p) => ({
                                          value: p.id,
                                          label: `${p.name} (${p.repo})`,
                                        })),
                                      ]}
                                    />
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={!mergeTargetId}
                                    iconLeading={<Merge className="h-3.5 w-3.5" />}
                                    onClick={() => {
                                      if (!mergeTargetId) return;
                                      const nextId = mergeTargetId;
                                      onMergeProjects(activeProject.id, nextId);
                                      onOpenProject(nextId, 'overview');
                                    }}
                                  >
                                    Fusionner
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}
                        </Card>

                        {activeProject.localPath && (
                          <Card padding="md" className="space-y-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <GitBranch className="h-4 w-4 text-[var(--mr-text-secondary)]" />
                                <h3 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                                  État Git local
                                </h3>
                                {activeProject.localGit && (
                                  <span className="font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                                    {activeProject.localGit.branch ||
                                      activeProject.gitBranch ||
                                      'HEAD'}
                                  </span>
                                )}
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={consoleRunning}
                                iconLeading={<RefreshCw className="h-3 w-3" />}
                                onClick={() => onRefreshGitStatus(activeProject)}
                              >
                                Actualiser
                              </Button>
                            </div>

                            {activeProject.localGit ? (
                              <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                  <span
                                    className={
                                      activeProject.localGit.dirtyCount > 0
                                        ? 'font-medium text-amber-600 dark:text-amber-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }
                                  >
                                    {activeProject.localGit.dirtyCount > 0
                                      ? `${activeProject.localGit.dirtyCount} fichier${activeProject.localGit.dirtyCount > 1 ? 's' : ''} modifié${activeProject.localGit.dirtyCount > 1 ? 's' : ''}`
                                      : 'Arbre de travail propre'}
                                  </span>
                                  <span aria-hidden="true" className="text-[var(--mr-text-tertiary)]">
                                    ·
                                  </span>
                                  <span className="font-mono tabular-nums text-[var(--mr-text-secondary)]">
                                    +{activeProject.localGit.ahead} / -{activeProject.localGit.behind}
                                  </span>
                                  <span aria-hidden="true" className="text-[var(--mr-text-tertiary)]">
                                    ·
                                  </span>
                                  <span className="text-[var(--mr-text-tertiary)]">
                                    {formatRelativeDate(activeProject.localGit.checkedAt)}
                                  </span>
                                </div>

                                {activeProject.localGit.lastCommitHash && (
                                  <p className="truncate text-xs text-[var(--mr-text-secondary)]">
                                    <span className="font-mono text-[var(--mr-text-tertiary)]">
                                      {activeProject.localGit.lastCommitHash}
                                    </span>{' '}
                                    {activeProject.localGit.lastCommitSubject}
                                  </p>
                                )}

                                {activeProject.localGit.modifiedFiles &&
                                  activeProject.localGit.modifiedFiles.length > 0 && (
                                    <pre className="max-h-24 overflow-y-auto rounded-md border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/60 px-2.5 py-2 font-mono text-[11px] text-[var(--mr-text-secondary)]">
                                      {activeProject.localGit.modifiedFiles.slice(0, 8).join('\n')}
                                      {activeProject.localGit.modifiedFiles.length > 8
                                        ? `\n… +${activeProject.localGit.modifiedFiles.length - 8} autres`
                                        : ''}
                                    </pre>
                                  )}
                              </div>
                            ) : (
                              <p className="text-xs text-[var(--mr-text-tertiary)]">
                                Lance Actualiser, Fetch ou Pull pour inspecter le dépôt local en direct dans la console.
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--mr-border-subtle)] pt-3">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={consoleRunning}
                                onClick={() => onGitAction(activeProject, 'fetch')}
                              >
                                git fetch
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={consoleRunning}
                                onClick={() => onGitAction(activeProject, 'pull')}
                              >
                                git pull
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                iconLeading={<Code2 className="h-3.5 w-3.5" />}
                                onClick={() => onOpenLocalTool(activeProject, 'vscode')}
                              >
                                VS Code
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                iconLeading={<FolderOpen className="h-3.5 w-3.5" />}
                                onClick={() => onOpenLocalTool(activeProject, 'terminal')}
                              >
                                Terminal
                              </Button>
                            </div>
                          </Card>
                        )}
                      </div>

                      {/* Right Column: Project Info & Notes */}
                      <div className="min-w-0 @[860px]:col-span-5">
                        <Card padding="md" className="min-w-0">
                          <form onSubmit={handleSaveDetails} className="space-y-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                                Informations &amp; Notes
                              </h3>
                              {detailsDirty && (
                                <Button type="submit" size="sm" variant="primary">
                                  Enregistrer
                                </Button>
                              )}
                            </div>

                            <Input
                              label="Résumé"
                              size="sm"
                              value={editSummary}
                              onChange={(e) => setEditSummary(e.target.value)}
                              placeholder="Description courte du projet"
                            />

                            <Input
                              label="URL publique"
                              size="sm"
                              value={editHomepage}
                              onChange={(e) => setEditHomepage(e.target.value)}
                              placeholder="https://…"
                            />

                            <Input
                              label="Paquet npm"
                              size="sm"
                              value={editNpmPackage}
                              onChange={(e) => setEditNpmPackage(e.target.value)}
                              placeholder="@monority/ui"
                            />

                            <Input
                              label="Dossier local (PC)"
                              size="sm"
                              value={editLocalPath}
                              onChange={(e) => setEditLocalPath(e.target.value)}
                              placeholder="C:\Dev\mon-projet"
                            />

                            <Textarea
                              label="Notes personnelles"
                              rows={3}
                              value={editNotes}
                              onChange={(e) => setEditNotes(e.target.value)}
                              placeholder="Commandes spécifiques, rappels de déploiement…"
                            />
                          </form>
                        </Card>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: DÉPENDANCES & CVE */}
                {activeTab === 'dependencies' && (
                  <div className="min-w-0 space-y-3.5">
                    <div className="flex flex-col gap-2.5 @[660px]:flex-row @[660px]:items-center @[660px]:justify-between">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <div className="w-full @[440px]:w-48">
                          <SearchField
                            size="sm"
                            clearable
                            value={depSearch}
                            onChange={(e) => setDepSearch(e.target.value)}
                            onClear={() => setDepSearch('')}
                            placeholder="Filtrer un paquet…"
                          />
                        </div>
                        <SegmentedControl
                          size="sm"
                          value={depFilter}
                          onValueChange={(v) => setDepFilter(v as DepFilter)}
                          options={[
                            { value: 'all', label: `Toutes (${projectDeps.length})` },
                            { value: 'outdated', label: `MAJ (${outdatedDepsCount})` },
                            { value: 'cve', label: `CVE (${totalVulns})` },
                          ]}
                        />
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {projectDeps.length > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            loading={isAuditing}
                            iconLeading={<ShieldAlert className="h-3.5 w-3.5" />}
                            onClick={() => onAuditCveOne(activeProject.id)}
                          >
                            Scanner CVE
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="primary"
                          loading={isAuditing}
                          iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                          onClick={() => onAuditDepsOne(activeProject.id)}
                        >
                          Auditer
                        </Button>
                      </div>
                    </div>

                    <Card padding="none" className="overflow-hidden">
                      {projectDeps.length === 0 ? (
                        <div className="p-8">
                          <EmptyState
                            icon={<ShieldAlert className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                            title="Aucune dépendance analysée"
                            description="Lance un audit depuis GitHub (package.json / Cargo.toml) ou scanne le dossier local du projet."
                            action={
                              <div className="flex flex-wrap justify-center gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => onOpenLocalScanner(activeProject.id)}
                                >
                                  Scanner le dossier PC
                                </Button>
                                {activeProject.repo && (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    loading={isAuditing}
                                    onClick={() => onAuditDepsOne(activeProject.id)}
                                  >
                                    Auditer depuis GitHub
                                  </Button>
                                )}
                              </div>
                            }
                          />
                        </div>
                      ) : filteredDeps.length === 0 ? (
                        <p className="px-5 py-8 text-center text-xs text-[var(--mr-text-secondary)]">
                          Aucun paquet ne correspond à ce filtre.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/50 text-[var(--mr-text-secondary)]">
                              <tr>
                                <th className="px-4 py-2.5 font-medium">Paquet</th>
                                <th className="px-3 py-2.5 font-medium">Installée</th>
                                <th className="px-3 py-2.5 font-medium">Dernière</th>
                                <th className="px-4 py-2.5 text-right font-medium">Statut</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                              {filteredDeps.map((dep) => {
                                const vulns = dep.vulnerabilities ?? [];
                                const isMajor = dep.updateKind === 'major';
                                const isOutdated =
                                  dep.updateKind === 'major' ||
                                  dep.updateKind === 'minor' ||
                                  dep.updateKind === 'patch';
                                return (
                                  <tr key={`${dep.section}-${dep.name}`} className="align-top">
                                    <td className="px-4 py-2.5">
                                      <p className="font-mono text-xs font-medium text-[var(--mr-text-primary)]">
                                        {dep.name}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                                        {dep.ecosystem ?? 'npm'} ·{' '}
                                        {dep.section === 'devDependencies' ? 'dev' : 'prod'}
                                      </p>
                                      {vulns.length > 0 && (
                                        <div className="mt-1.5 space-y-1">
                                          {vulns.map((v) => {
                                            const safeUrl = safeExternalUrl(v.url);
                                            return (
                                              <p
                                                key={v.id}
                                                className="text-[11px] text-[var(--mr-text-secondary)]"
                                              >
                                                {safeUrl ? (
                                                  <a
                                                    href={safeUrl}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="font-mono font-medium text-red-600 underline-offset-2 hover:underline dark:text-red-400"
                                                  >
                                                    {v.id}
                                                  </a>
                                                ) : (
                                                  <span className="font-mono font-medium text-red-600 dark:text-red-400">
                                                    {v.id}
                                                  </span>
                                                )}
                                                {' · '}
                                                {v.summary}
                                                {v.fixedVersion
                                                  ? ` (corrigé en ${v.fixedVersion})`
                                                  : ''}
                                              </p>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--mr-text-secondary)]">
                                      {dep.currentClean || dep.currentSpec}
                                    </td>
                                    <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--mr-text-primary)]">
                                      {dep.latestVersion ?? '—'}
                                    </td>
                                    <td className="px-4 py-2.5 text-right">
                                      {vulns.length > 0 ? (
                                        <Badge size="sm" variant="subtle" tone="danger">
                                          {vulns.length} CVE
                                        </Badge>
                                      ) : isOutdated ? (
                                        <Badge
                                          size="sm"
                                          variant="subtle"
                                          tone={isMajor ? 'warning' : 'info'}
                                        >
                                          MAJ {dep.updateKind}
                                        </Badge>
                                      ) : (
                                        <span className="text-[var(--mr-text-tertiary)]">
                                          À jour
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Card>
                  </div>
                )}

                {/* TAB 3: VARIABLES .ENV DU PROJET */}
                {activeTab === 'env' && (
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <p className="text-xs text-[var(--mr-text-secondary)]">
                        {projectEnvVars.length} variable{projectEnvVars.length > 1 ? 's' : ''} chiffrée
                        {projectEnvVars.length > 1 ? 's' : ''} AES-256-GCM
                        {missingProjectEnvCount > 0 &&
                          ` · ${missingProjectEnvCount} requise${missingProjectEnvCount > 1 ? 's' : ''} manquante${missingProjectEnvCount > 1 ? 's' : ''}`}
                      </p>
                      <div className="flex items-center gap-2">
                        {activeProject.repo && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onPullEnvTemplateOne(activeProject.id)}
                          >
                            Importer .env.example
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="primary"
                          iconLeading={<Plus className="h-3.5 w-3.5" />}
                          onClick={() => setEnvModalOpen(true)}
                        >
                          Ajouter
                        </Button>
                      </div>
                    </div>

                    <Card padding="none" className="overflow-hidden">
                      {projectEnvVars.length === 0 ? (
                        <div className="p-8">
                          <EmptyState
                            icon={<KeyRound className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                            title="Aucune variable .env"
                            description="Ajoute une clé manuellement, importe .env.example depuis GitHub ou scanne le dossier local."
                            action={
                              <Button
                                size="sm"
                                variant="primary"
                                iconLeading={<Plus className="h-3.5 w-3.5" />}
                                onClick={() => setEnvModalOpen(true)}
                              >
                                Ajouter une variable
                              </Button>
                            }
                          />
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--mr-border-subtle)]">
                          {projectEnvVars.map((entry) => {
                            const revealed = revealedEnvIds.has(entry.id) || !entry.isSecret;
                            return (
                              <div
                                key={entry.id}
                                className="flex flex-col gap-2.5 px-4 py-3 @[600px]:flex-row @[600px]:items-center @[600px]:justify-between"
                              >
                                <div className="min-w-0 @[600px]:w-48 @[600px]:shrink-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="break-all font-mono text-xs font-semibold text-[var(--mr-text-primary)]">
                                      {entry.key}
                                    </span>
                                    {entry.required && !entry.configured && (
                                      <Badge size="sm" variant="subtle" tone="danger">
                                        Manquante
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                                    {entry.scope}
                                    {entry.note ? ` · ${entry.note}` : ''}
                                  </p>
                                </div>

                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                  <div className="min-w-0 flex-1">
                                    <Input
                                      size="sm"
                                      type={revealed ? 'text' : 'password'}
                                      value={entry.value}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        onSetEnvVars(
                                          envVars.map((item) =>
                                            item.id === entry.id
                                              ? {
                                                  ...item,
                                                  value: val,
                                                  configured: val.trim().length > 0,
                                                  updatedAt: new Date().toISOString(),
                                                }
                                              : item
                                          )
                                        );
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
                                        onClick={() => toggleRevealEnv(entry.id)}
                                      >
                                        {revealed ? (
                                          <EyeOff className="h-3.5 w-3.5" />
                                        ) : (
                                          <Eye className="h-3.5 w-3.5" />
                                        )}
                                      </IconButton>
                                    </Tooltip>
                                  )}

                                  {entry.value && (
                                    <CopyButton value={entry.value} size="sm" variant="ghost" />
                                  )}

                                  <Tooltip content="Supprimer">
                                    <IconButton
                                      label="Supprimer cette variable"
                                      size="sm"
                                      variant="ghost"
                                      tone="danger"
                                      onClick={() =>
                                        onSetEnvVars(envVars.filter((item) => item.id !== entry.id))
                                      }
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </IconButton>
                                  </Tooltip>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </Card>
                  </div>
                )}

                {/* TAB 4: DOCS & RELEASES */}
                {activeTab === 'docs' && (
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <SegmentedControl
                        size="sm"
                        value={docKind}
                        onValueChange={(v) => {
                          setDocKind(v as DocKind);
                          setDocEditing(false);
                        }}
                        options={[
                          { value: 'readme', label: activeProject.docPath || 'README.md' },
                          { value: 'releases', label: `Releases (${projectReleases.length})` },
                          {
                            value: 'license',
                            label: `Licence (${activeProject.licenseSpdx || 'LICENSE'})`,
                          },
                        ]}
                      />
                      {docKind !== 'releases' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDocEditing((prev) => !prev)}
                        >
                          {docEditing ? 'Aperçu' : 'Modifier'}
                        </Button>
                      )}
                    </div>

                    {docKind === 'releases' ? (
                      <Card padding="none" className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden">
                        {projectReleases.length === 0 ? (
                          <div className="p-8">
                            <EmptyState
                              icon={<Tag className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                              title="Aucune release enregistrée"
                              description="Lance une synchronisation pour récupérer les releases et tags GitHub de ce dépôt."
                              action={
                                activeProject.repo ? (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    loading={isSyncing}
                                    onClick={() => onSyncOne(activeProject.id)}
                                  >
                                    Synchroniser GitHub
                                  </Button>
                                ) : undefined
                              }
                            />
                          </div>
                        ) : (
                          projectReleases.map((rel) => {
                            const relUrl = safeExternalUrl(rel.htmlUrl);
                            return (
                              <div key={rel.id} className="space-y-2 px-5 py-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-xs font-semibold text-[var(--mr-text-primary)]">
                                      {rel.tag}
                                    </span>
                                    {rel.title && rel.title !== rel.tag && (
                                      <span className="text-xs font-medium text-[var(--mr-text-secondary)]">
                                        {rel.title}
                                      </span>
                                    )}
                                    {rel.prerelease && (
                                      <Badge size="sm" variant="subtle" tone="warning">
                                        Pre-release
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 text-xs text-[var(--mr-text-tertiary)]">
                                    <span className="tabular-nums">
                                      {formatRelativeDate(rel.publishedAt)}
                                    </span>
                                    {relUrl && (
                                      <a
                                        href={relUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[var(--mr-text-secondary)] hover:text-[var(--mr-text-primary)]"
                                      >
                                        GitHub <ExternalLink className="h-3 w-3" />
                                      </a>
                                    )}
                                  </div>
                                </div>
                                {rel.body && (
                                  <div className="text-xs text-[var(--mr-text-secondary)]">
                                    <MarkdownView content={rel.body} />
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </Card>
                    ) : (
                      <Card padding="lg" className="min-w-0 overflow-hidden">
                        {docEditing ? (
                          <Textarea
                            rows={16}
                            value={
                              docKind === 'readme'
                                ? activeProject.docMarkdown
                                : activeProject.licenseText
                            }
                            onChange={(e) =>
                              onUpdateProject(
                                activeProject.id,
                                docKind === 'readme'
                                  ? { docMarkdown: e.target.value }
                                  : { licenseText: e.target.value }
                              )
                            }
                            className="font-mono text-xs"
                          />
                        ) : docKind === 'readme' ? (
                          <MarkdownView
                            content={activeProject.docMarkdown || '_Aucun README synchronisé._'}
                          />
                        ) : (
                          <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--mr-text-secondary)]">
                            {activeProject.licenseText || 'Aucun texte de licence enregistré.'}
                          </pre>
                        )}
                      </Card>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Add project .env Modal */}
      {activeProject && (
        <Modal
          open={envModalOpen}
          onOpenChange={(next) => {
            if (!next) setEnvModalOpen(false);
          }}
          onClose={() => setEnvModalOpen(false)}
          title={`Ajouter une variable · ${activeProject.name}`}
          description="Stockée localement et chiffrée en AES-256-GCM."
        >
          <form onSubmit={handleAddProjectEnv} className="space-y-4">
            <Input
              label="Nom de la clé"
              size="sm"
              required
              value={newEnvKey}
              onChange={(e) => setNewEnvKey(e.target.value)}
              placeholder="DATABASE_URL"
              className="font-mono"
            />
            <Input
              label="Valeur"
              size="sm"
              value={newEnvValue}
              onChange={(e) => setNewEnvValue(e.target.value)}
              placeholder="Laisse vide pour marquer comme à compléter"
              className="font-mono"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Environnement"
                size="sm"
                value={newEnvScope}
                onChange={(e) => setNewEnvScope(e.target.value as EnvScope)}
                options={SCOPE_OPTIONS}
              />
              <Input
                label="Note (optionnel)"
                size="sm"
                value={newEnvNote}
                onChange={(e) => setNewEnvNote(e.target.value)}
                placeholder="Ex. Clé API prod"
              />
            </div>
            <Checkbox
              size="sm"
              checked={newEnvRequired}
              onChange={(e) => setNewEnvRequired(e.target.checked)}
              label="Variable requise (alerte si vide)"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEnvModalOpen(false)}
              >
                Annuler
              </Button>
              <Button type="submit" size="sm" variant="primary">
                Enregistrer
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Confirm delete project Modal */}
      {activeProject && (
        <Modal
          open={confirmDeleteOpen}
          onOpenChange={(next) => {
            if (!next) setConfirmDeleteOpen(false);
          }}
          onClose={() => setConfirmDeleteOpen(false)}
          title={`Retirer ${activeProject.name} ?`}
          description="Le projet et ses variables .env associées seront retirés du hub. Tes fichiers locaux et dépôts GitHub ne sont jamais modifiés."
        >
          <div className="flex justify-end gap-2 pt-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmDeleteOpen(false)}
            >
              Annuler
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmDeleteOpen(false);
                onDeleteProject(activeProject.id);
              }}
            >
              Retirer du hub
            </Button>
          </div>
        </Modal>
      )}

      {/* Add Project Modal */}
      <ProjectAddModal
        open={addModalOpen}
        owner={owner}
        addingRepo={addingRepo}
        scanningAccount={scanningAccount}
        githubStatus={githubStatus}
        onClose={() => setAddModalOpen(false)}
        onAddGitHubRepo={onAddGitHubRepo}
        onAddManualProject={onAddManualProject}
        onScanAccount={onScanAccount}
      />
    </div>
  );
}
