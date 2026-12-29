import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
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
  Lock,
  Merge,
  Pin,
  Plus,
  RefreshCw,
  ShieldAlert,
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

const CATEGORY_OPTIONS: Array<{ value: ItemCategory; label: string }> = [
  { value: 'app', label: 'Application' },
  { value: 'site', label: 'Site web' },
  { value: 'library', label: 'Librairie' },
  { value: 'tool', label: 'Outil / CLI' },
  { value: 'mod', label: 'Mod' },
];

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
  // List state
  const [search, setSearch] = useState('');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState<'github' | 'manual'>('github');

  // Add GitHub repo form
  const [repoInput, setRepoInput] = useState('');
  const [repoCategory, setRepoCategory] = useState<ItemCategory>('app');

  // Add manual project form
  const [manualName, setManualName] = useState('');
  const [manualCategory, setManualCategory] = useState<ItemCategory>('app');
  const [manualSummary, setManualSummary] = useState('');
  const [manualLocalPath, setManualLocalPath] = useState('');
  const [manualVersion, setManualVersion] = useState('');
  const [manualHomepage, setManualHomepage] = useState('');

  // Project Detail state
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

  // Docs tab state
  const [docKind, setDocKind] = useState<'readme' | 'license'>('readme');
  const [docEditing, setDocEditing] = useState(false);

  const openProject = useMemo(
    () => (openProjectId ? projects.find((p) => p.id === openProjectId) ?? null : null),
    [projects, openProjectId]
  );

  // Sync detail edit fields when switching open project
  useEffect(() => {
    if (!openProject) return;
    setEditSummary(openProject.summary ?? '');
    setEditHomepage(openProject.homepage ?? '');
    setEditNpmPackage(openProject.npmPackage ?? '');
    setEditLocalPath(openProject.localPath ?? '');
    setEditNotes(openProject.notes ?? '');
    setLinkRepoInput('');
    setMergeTargetId('');
    setDepFilter('all');
    setDepSearch('');
    setDocKind('readme');
    setDocEditing(false);
    setConfirmDeleteOpen(false);
  }, [openProject?.id]);

  const enrichedProjects = useMemo(() => {
    return projects.map((project) => ({
      project,
      health: computeProjectHealth(project, envVars),
      pcDiff: compareProjectLocalVsGitHub(project, envVars),
    }));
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
          project.repo.toLowerCase().includes(q) ||
          (project.localPath ?? '').toLowerCase().includes(q) ||
          (project.summary ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [enrichedProjects, listFilter, search]);

  const handleSubmitGitHubRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim()) return;
    await onAddGitHubRepo(repoInput.trim(), repoCategory);
    setRepoInput('');
    setAddModalOpen(false);
  };

  const handleSubmitManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    onAddManualProject({
      name: manualName.trim(),
      category: manualCategory,
      summary: manualSummary.trim() || 'Projet suivi localement.',
      installedVersion: manualVersion.trim(),
      latestVersion: manualVersion.trim() || '—',
      homepage: manualHomepage.trim(),
      localPath: manualLocalPath.trim(),
    });
    setManualName('');
    setManualSummary('');
    setManualLocalPath('');
    setManualVersion('');
    setManualHomepage('');
    setAddModalOpen(false);
  };

  // =========================================================================
  // FULL-PAGE TABBED PROJECT DETAIL
  // =========================================================================
  if (openProject) {
    const health = computeProjectHealth(openProject, envVars);
    const pcDiff = compareProjectLocalVsGitHub(openProject, envVars);
    const isSyncing = syncingIds.has(openProject.id);
    const isAuditing = auditingIds.has(openProject.id);
    const githubUrl = openProject.repo
      ? safeExternalUrl(`https://github.com/${openProject.repo}`)
      : null;
    const homepageUrl = safeExternalUrl(openProject.homepage);

    const projectDeps = openProject.dependencies ?? [];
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

    const projectEnvVars = envVars.filter((e) => e.projectId === openProject.id);
    const missingProjectEnvCount = projectEnvVars.filter((e) => e.required && !e.configured).length;

    const unlinkedGitHubProjects = projects.filter(
      (p) => p.id !== openProject.id && Boolean(p.repo.trim()) && !p.localPath
    );

    const detailsDirty =
      editSummary !== (openProject.summary ?? '') ||
      editHomepage !== (openProject.homepage ?? '') ||
      editNpmPackage !== (openProject.npmPackage ?? '') ||
      editLocalPath !== (openProject.localPath ?? '') ||
      editNotes !== (openProject.notes ?? '');

    const handleSaveDetails = (e: React.FormEvent) => {
      e.preventDefault();
      onUpdateProject(openProject.id, {
        summary: editSummary.trim(),
        homepage: editHomepage.trim() || undefined,
        npmPackage: editNpmPackage.trim() || undefined,
        localPath: editLocalPath.trim() || undefined,
        notes: editNotes.trim() || undefined,
      });
    };

    const handleLinkRepo = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!linkRepoInput.trim()) return;
      setLinkingRepo(true);
      const ok = await onLinkProjectToGitHub(openProject.id, linkRepoInput.trim());
      setLinkingRepo(false);
      if (ok) setLinkRepoInput('');
    };

    const handleAddProjectEnv = (e: React.FormEvent) => {
      e.preventDefault();
      const cleanKey = newEnvKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!cleanKey) return;
      const entry: EnvVarEntry = {
        id: createUniqueId(`env-${openProject.id}-${newEnvScope}-${cleanKey}`),
        projectId: openProject.id,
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

    const pcDataItems: DataListItem[] = [
      {
        label: 'Statut PC / GitHub',
        value: pcDiff.label,
      },
      {
        label: 'Version sur le PC',
        value: <span className="font-mono tabular-nums">{pcDiff.localVersion ?? 'Non scanné'}</span>,
      },
      {
        label: 'Version GitHub',
        value: <span className="font-mono tabular-nums">{pcDiff.githubVersion ?? 'Aucune release'}</span>,
      },
      {
        label: 'Dépôt GitHub',
        value: openProject.repo ? (
          <span className="font-mono">{openProject.repo}</span>
        ) : (
          'Non relié'
        ),
      },
      {
        label: 'Branche locale',
        value: openProject.gitBranch ? (
          <span className="font-mono">{openProject.gitBranch}</span>
        ) : (
          '—'
        ),
      },
      {
        label: 'Dossier PC',
        value: openProject.localPath ? (
          <span className="font-mono text-xs">{openProject.localPath}</span>
        ) : (
          'Non scanné'
        ),
      },
      {
        label: 'Dernière synchronisation',
        value: formatRelativeDate(openProject.lastSyncedAt),
      },
    ];

    const resolveIssueAction = (issue: ProjectHealthIssue): { label: string; run: () => void } => {
      switch (issue.kind) {
        case 'cve':
        case 'outdated_deps':
          return { label: 'Voir dépendances', run: () => onChangeTab('dependencies') };
        case 'missing_env':
          return { label: 'Voir .env', run: () => onChangeTab('env') };
        case 'sync_error':
          return openProject.repo && !githubStatus?.valid
            ? { label: 'Connecter GitHub', run: onOpenGitHubAuth }
            : { label: 'Réessayer', run: () => onSyncOne(openProject.id) };
        default:
          return {
            label: 'Scanner dossier',
            run: () => onOpenLocalScanner(openProject.id),
          };
      }
    };

    return (
      <div className="space-y-6">
        {/* Back button */}
        <div>
          <button
            type="button"
            onClick={onCloseProject}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mr-text-secondary)] transition-colors hover:text-[var(--mr-text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour aux projets
          </button>
        </div>

        {/* Clean Project Header */}
        <PageHeader size="sm">
          <PageHeaderMain>
            <div className="flex flex-wrap items-center gap-2.5">
              <PageHeaderTitle>{openProject.name}</PageHeaderTitle>
              {health.status === 'attention' && (
                <Badge size="sm" variant="subtle" tone="warning">
                  À vérifier
                </Badge>
              )}
              {totalVulns > 0 && (
                <Badge size="sm" variant="subtle" tone="danger">
                  {totalVulns} CVE
                </Badge>
              )}
            </div>
            <PageHeaderDescription>
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {openProject.repo && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    {openProject.isPrivate && <Lock className="h-3 w-3" />}
                    {openProject.repo}
                  </span>
                )}
                {openProject.repo && <span aria-hidden="true">·</span>}
                <span className="font-mono tabular-nums">
                  PC {pcDiff.localVersion ?? '—'} / GitHub {pcDiff.githubVersion ?? '—'}
                </span>
                {openProject.gitBranch && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{openProject.gitBranch}</span>
                  </>
                )}
              </span>
            </PageHeaderDescription>
          </PageHeaderMain>

          <PageHeaderActions>
            <Tooltip content={openProject.pinned ? 'Désépingler' : 'Épingler dans la sidebar'}>
              <IconButton
                label={openProject.pinned ? 'Désépingler' : 'Épingler'}
                size="sm"
                variant={openProject.pinned ? 'secondary' : 'ghost'}
                onClick={() => onUpdateProject(openProject.id, { pinned: !openProject.pinned })}
              >
                <Pin className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>

            {openProject.localPath && (
              <>
                <Tooltip content="Ouvrir dans VS Code">
                  <IconButton
                    label="Ouvrir dans VS Code"
                    size="sm"
                    variant="ghost"
                    onClick={() => onOpenLocalTool(openProject, 'vscode')}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                  </IconButton>
                </Tooltip>
                <Tooltip content="Ouvrir le terminal système">
                  <IconButton
                    label="Ouvrir le terminal système"
                    size="sm"
                    variant="ghost"
                    onClick={() => onOpenLocalTool(openProject, 'terminal')}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </IconButton>
                </Tooltip>
              </>
            )}

            <Tooltip content="Ouvrir la console intégrée">
              <IconButton
                label="Ouvrir la console intégrée"
                size="sm"
                variant="ghost"
                onClick={() => onOpenConsole(openProject.id)}
              >
                <Terminal className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>

            {githubUrl && (
              <Tooltip content="Ouvrir sur GitHub">
                <a
                  href={githubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--mr-text-secondary)] transition-colors hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]"
                  aria-label="Ouvrir sur GitHub"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Tooltip>
            )}

            {/* Split Sync Button: 1-click Full Sync + Targeted Steps Dropdown */}
            <div className="inline-flex items-center">
              <Button
                size="sm"
                variant="primary"
                loading={isSyncing || isAuditing}
                iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => onFullSyncOne(openProject.id)}
                className="rounded-r-none"
              >
                Tout synchroniser
              </Button>
              <DropdownMenu
                align="end"
                trigger={
                  <button
                    type="button"
                    aria-label="Options de synchronisation ciblée"
                    className="inline-flex h-8 items-center justify-center rounded-r-md border-l border-white/20 bg-[var(--mr-accent-solid)] px-2 text-white transition-opacity hover:opacity-90"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                }
                items={(
                  [
                    {
                      value: 'github',
                      label: 'GitHub / npm uniquement',
                      icon: <Github className="h-3.5 w-3.5" />,
                      disabled: !openProject.repo && !openProject.npmPackage,
                      onSelect: () => onSyncOne(openProject.id),
                    },
                    {
                      value: 'local',
                      label: openProject.localPath ? 'Re-scanner dossier PC' : 'Scanner un dossier PC…',
                      icon: <FolderSearch className="h-3.5 w-3.5" />,
                      onSelect: () =>
                        openProject.localPath
                          ? onScanLocalOne(openProject.id)
                          : onOpenLocalScanner(openProject.id),
                    },
                    {
                      value: 'deps',
                      label: 'Auditer dépendances & CVE',
                      icon: <ShieldAlert className="h-3.5 w-3.5" />,
                      onSelect: () => onAuditDepsOne(openProject.id),
                    },
                    {
                      value: 'env',
                      label: 'Importer .env.example GitHub',
                      icon: <KeyRound className="h-3.5 w-3.5" />,
                      disabled: !openProject.repo,
                      onSelect: () => onPullEnvTemplateOne(openProject.id),
                    },
                    { value: 'sep-git', label: '', type: 'separator' },
                    {
                      value: 'git-status',
                      label: 'Git status (local)',
                      icon: <GitBranch className="h-3.5 w-3.5" />,
                      disabled: !openProject.localPath,
                      onSelect: () => onGitAction(openProject, 'status'),
                    },
                    {
                      value: 'git-fetch',
                      label: 'Git fetch --all',
                      icon: <RefreshCw className="h-3.5 w-3.5" />,
                      disabled: !openProject.localPath,
                      onSelect: () => onGitAction(openProject, 'fetch'),
                    },
                    {
                      value: 'git-pull',
                      label: 'Git pull (--ff-only)',
                      icon: <RefreshCw className="h-3.5 w-3.5" />,
                      disabled: !openProject.localPath,
                      onSelect: () => onGitAction(openProject, 'pull'),
                    },
                    { value: 'sep-open', label: '', type: 'separator' },
                    {
                      value: 'vscode',
                      label: 'Ouvrir dans VS Code',
                      icon: <Code2 className="h-3.5 w-3.5" />,
                      disabled: !openProject.localPath,
                      onSelect: () => onOpenLocalTool(openProject, 'vscode'),
                    },
                    {
                      value: 'terminal',
                      label: 'Ouvrir le terminal système',
                      icon: <FolderOpen className="h-3.5 w-3.5" />,
                      disabled: !openProject.localPath,
                      onSelect: () => onOpenLocalTool(openProject, 'terminal'),
                    },
                    {
                      value: 'console',
                      label: 'Ouvrir la console intégrée',
                      icon: <Terminal className="h-3.5 w-3.5" />,
                      onSelect: () => onOpenConsole(openProject.id),
                    },
                  ] as DropdownMenuItemData[]
                )}
              />
            </div>

            <Tooltip content="Retirer ce projet du hub">
              <IconButton
                label="Supprimer ce projet"
                size="sm"
                variant="ghost"
                tone="danger"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
          </PageHeaderActions>
        </PageHeader>

        {/* Full-Page Tab Navigation */}
        <div className="border-b border-[var(--mr-border-subtle)]">
          <Tabs
            size="sm"
            variant="flush"
            value={activeTab}
            onValueChange={(v) => onChangeTab(v as ProjectDetailTab)}
            items={[
              { value: 'overview', label: 'Aperçu & PC/GitHub' },
              {
                value: 'dependencies',
                label:
                  totalVulns > 0
                    ? `Dépendances & CVE (${totalVulns} CVE)`
                    : projectDeps.length > 0
                      ? `Dépendances (${projectDeps.length})`
                      : 'Dépendances & CVE',
              },
              {
                value: 'env',
                label:
                  missingProjectEnvCount > 0
                    ? `Variables .env (${missingProjectEnvCount} manquantes)`
                    : `Variables .env (${projectEnvVars.length})`,
              },
              { value: 'docs', label: 'Documentation' },
            ]}
          />
        </div>

        {/* TAB 1: APERÇU & PC/GITHUB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {health.issues.length > 0 && (
              <Card padding="none" className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden">
                <div className="px-5 py-3">
                  <h2 className="text-xs font-semibold text-[var(--mr-text-secondary)]">
                    Points à vérifier ({health.issues.length})
                  </h2>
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
                      className="flex flex-col gap-2.5 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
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
                          <span className="text-sm font-medium text-[var(--mr-text-primary)]">
                            {issue.title}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--mr-text-secondary)]">{issue.detail}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0 self-start sm:self-center"
                        onClick={act.run}
                      >
                        {act.label}
                      </Button>
                    </div>
                  );
                })}
              </Card>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* PC vs GitHub Comparison */}
              <div className="space-y-4 lg:col-span-6">
                <Card padding="md" className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                      État PC vs GitHub
                    </h2>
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

                  <DataList items={pcDataItems} />

                  {/* Link local-only project to GitHub or merge */}
                  {!openProject.repo && (
                    <div className="space-y-3 border-t border-[var(--mr-border-subtle)] pt-4">
                      <form onSubmit={(e) => void handleLinkRepo(e)} className="flex gap-2">
                        <div className="flex-1">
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
                        <div className="flex gap-2">
                          <div className="flex-1">
                            <Select
                              size="sm"
                              value={mergeTargetId}
                              onChange={(e) => setMergeTargetId(e.target.value)}
                              options={[
                                { value: '', label: 'Ou fusionner avec un dépôt déjà suivi…' },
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
                              onMergeProjects(openProject.id, nextId);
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

                {/* Local Git Status & Quick Actions Card */}
                {openProject.localPath && (
                  <Card padding="md" className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <GitBranch className="h-4 w-4 text-[var(--mr-text-secondary)]" />
                        <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                          État Git local
                        </h2>
                        {openProject.localGit && (
                          <span className="font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                            {openProject.localGit.branch || openProject.gitBranch || 'HEAD'}
                          </span>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={consoleRunning}
                        iconLeading={<RefreshCw className="h-3 w-3" />}
                        onClick={() => onRefreshGitStatus(openProject)}
                      >
                        Actualiser
                      </Button>
                    </div>

                    {openProject.localGit ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <span
                            className={
                              openProject.localGit.dirtyCount > 0
                                ? 'font-medium text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {openProject.localGit.dirtyCount > 0
                              ? `${openProject.localGit.dirtyCount} fichier${openProject.localGit.dirtyCount > 1 ? 's' : ''} modifié${openProject.localGit.dirtyCount > 1 ? 's' : ''}`
                              : 'Arbre de travail propre'}
                          </span>
                          <span aria-hidden="true" className="text-[var(--mr-text-tertiary)]">·</span>
                          <span className="font-mono tabular-nums text-[var(--mr-text-secondary)]">
                            +{openProject.localGit.ahead} / -{openProject.localGit.behind}
                          </span>
                          <span aria-hidden="true" className="text-[var(--mr-text-tertiary)]">·</span>
                          <span className="text-[var(--mr-text-tertiary)]">
                            {formatRelativeDate(openProject.localGit.checkedAt)}
                          </span>
                        </div>

                        {openProject.localGit.lastCommitHash && (
                          <p className="truncate text-xs text-[var(--mr-text-secondary)]">
                            <span className="font-mono text-[var(--mr-text-tertiary)]">
                              {openProject.localGit.lastCommitHash}
                            </span>{' '}
                            {openProject.localGit.lastCommitSubject}
                          </p>
                        )}

                        {openProject.localGit.modifiedFiles &&
                          openProject.localGit.modifiedFiles.length > 0 && (
                            <pre className="max-h-24 overflow-y-auto rounded-md border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/60 px-2.5 py-2 font-mono text-[11px] text-[var(--mr-text-secondary)]">
                              {openProject.localGit.modifiedFiles.slice(0, 8).join('\n')}
                              {openProject.localGit.modifiedFiles.length > 8
                                ? `\n… +${openProject.localGit.modifiedFiles.length - 8} autres`
                                : ''}
                            </pre>
                          )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--mr-text-tertiary)]">
                        Clique sur Actualiser, Fetch ou Pull pour inspecter le dépôt local et voir la sortie dans la console.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--mr-border-subtle)] pt-3">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={consoleRunning}
                        onClick={() => onGitAction(openProject, 'fetch')}
                      >
                        git fetch
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={consoleRunning}
                        onClick={() => onGitAction(openProject, 'pull')}
                      >
                        git pull
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        iconLeading={<Code2 className="h-3.5 w-3.5" />}
                        onClick={() => onOpenLocalTool(openProject, 'vscode')}
                      >
                        VS Code
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        iconLeading={<FolderOpen className="h-3.5 w-3.5" />}
                        onClick={() => onOpenLocalTool(openProject, 'terminal')}
                      >
                        Terminal
                      </Button>
                    </div>
                  </Card>
                )}
              </div>

              {/* Editable project metadata & notes */}
              <div className="lg:col-span-6">
                <Card padding="md">
                  <form onSubmit={handleSaveDetails} className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                        Informations &amp; Notes
                      </h2>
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

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                    </div>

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
                      placeholder="Commandes spécifiques, rappels de déploiement, remarques…"
                    />
                  </form>
                </Card>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DÉPENDANCES & CVE */}
        {activeTab === 'dependencies' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-56">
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

              <div className="flex items-center gap-2">
                {projectDeps.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={isAuditing}
                    iconLeading={<ShieldAlert className="h-3.5 w-3.5" />}
                    onClick={() => onAuditCveOne(openProject.id)}
                  >
                    Scanner CVE
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  loading={isAuditing}
                  iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={() => onAuditDepsOne(openProject.id)}
                >
                  Auditer dépendances
                </Button>
              </div>
            </div>

            <Card padding="none" className="overflow-hidden">
              {projectDeps.length === 0 ? (
                <div className="p-10">
                  <EmptyState
                    icon={<ShieldAlert className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                    title="Aucune dépendance analysée"
                    description="Lance un audit depuis GitHub (package.json / Cargo.toml) ou scanne le dossier local du projet."
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenLocalScanner(openProject.id)}
                        >
                          Scanner le dossier PC
                        </Button>
                        {openProject.repo && (
                          <Button
                            size="sm"
                            variant="primary"
                            loading={isAuditing}
                            onClick={() => onAuditDepsOne(openProject.id)}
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
                        <th className="px-5 py-3 font-medium">Paquet</th>
                        <th className="px-4 py-3 font-medium">Installée</th>
                        <th className="px-4 py-3 font-medium">Dernière</th>
                        <th className="px-5 py-3 text-right font-medium">Statut</th>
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
                            <td className="px-5 py-3">
                              <p className="font-mono text-xs font-medium text-[var(--mr-text-primary)]">
                                {dep.name}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                                {dep.ecosystem ?? 'npm'} ·{' '}
                                {dep.section === 'devDependencies' ? 'dev' : 'prod'}
                              </p>
                              {vulns.length > 0 && (
                                <div className="mt-2 space-y-1">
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
                                        {v.fixedVersion ? ` (corrigé en ${v.fixedVersion})` : ''}
                                      </p>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-[var(--mr-text-secondary)]">
                              {dep.currentClean || dep.currentSpec}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-[var(--mr-text-primary)]">
                              {dep.latestVersion ?? '—'}
                            </td>
                            <td className="px-5 py-3 text-right">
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
                                <span className="text-[var(--mr-text-tertiary)]">À jour</span>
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--mr-text-secondary)]">
                {projectEnvVars.length} variable{projectEnvVars.length > 1 ? 's' : ''} chiffrée
                {projectEnvVars.length > 1 ? 's' : ''} AES-256-GCM
                {missingProjectEnvCount > 0 &&
                  ` · ${missingProjectEnvCount} requise${missingProjectEnvCount > 1 ? 's' : ''} manquante${missingProjectEnvCount > 1 ? 's' : ''}`}
              </p>
              <div className="flex items-center gap-2">
                {openProject.repo && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onPullEnvTemplateOne(openProject.id)}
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
                  Ajouter une variable
                </Button>
              </div>
            </div>

            <Card padding="none" className="overflow-hidden">
              {projectEnvVars.length === 0 ? (
                <div className="p-10">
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
                        className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 sm:w-56">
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
                          <p className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                            {entry.scope}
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

        {/* TAB 4: DOCUMENTATION */}
        {activeTab === 'docs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SegmentedControl
                size="sm"
                value={docKind}
                onValueChange={(v) => {
                  setDocKind(v as 'readme' | 'license');
                  setDocEditing(false);
                }}
                options={[
                  { value: 'readme', label: openProject.docPath || 'README.md' },
                  { value: 'license', label: `Licence (${openProject.licenseSpdx || 'LICENSE'})` },
                ]}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDocEditing((prev) => !prev)}
              >
                {docEditing ? 'Aperçu' : 'Modifier'}
              </Button>
            </div>

            <Card padding="lg">
              {docEditing ? (
                <Textarea
                  rows={16}
                  value={docKind === 'readme' ? openProject.docMarkdown : openProject.licenseText}
                  onChange={(e) =>
                    onUpdateProject(
                      openProject.id,
                      docKind === 'readme'
                        ? { docMarkdown: e.target.value }
                        : { licenseText: e.target.value }
                    )
                  }
                  className="font-mono text-xs"
                />
              ) : docKind === 'readme' ? (
                <MarkdownView
                  content={openProject.docMarkdown || '_Aucun README synchronisé._'}
                />
              ) : (
                <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[var(--mr-text-secondary)]">
                  {openProject.licenseText || 'Aucun texte de licence enregistré.'}
                </pre>
              )}
            </Card>
          </div>
        )}

        {/* Add project .env Modal */}
        <Modal
          open={envModalOpen}
          onOpenChange={(next) => {
            if (!next) setEnvModalOpen(false);
          }}
          onClose={() => setEnvModalOpen(false)}
          title={`Ajouter une variable · ${openProject.name}`}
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

        {/* Confirm delete project Modal */}
        <Modal
          open={confirmDeleteOpen}
          onOpenChange={(next) => {
            if (!next) setConfirmDeleteOpen(false);
          }}
          onClose={() => setConfirmDeleteOpen(false)}
          title={`Retirer ${openProject.name} ?`}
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
                onDeleteProject(openProject.id);
              }}
            >
              Retirer du hub
            </Button>
          </div>
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // PROJECTS LIST VIEW (AIRY TABLE + MODAL CREATION)
  // =========================================================================
  return (
    <div className="space-y-5">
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
            Tout sync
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

      {/* Clean single-row filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-64">
            <SearchField
              size="sm"
              clearable
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Rechercher un projet…"
            />
          </div>
          <SegmentedControl
            size="sm"
            value={listFilter}
            onValueChange={(v) => setListFilter(v as ListFilter)}
            options={[
              { value: 'all', label: `Tous (${projects.length})` },
              { value: 'attention', label: `À vérifier (${counts.attention})` },
              { value: 'drift', label: `Écarts PC (${counts.drift})` },
              { value: 'cve', label: `CVE (${counts.cve})` },
            ]}
          />
        </div>

        <Button
          size="sm"
          variant="ghost"
          loading={auditingAll}
          iconLeading={<ShieldAlert className="h-3.5 w-3.5" />}
          onClick={onAuditAllDeps}
        >
          Auditer toutes les déps
        </Button>
      </div>

      {/* Multi-select Batch Action Bar */}
      {selectedIds.size > 0 && (
        <Card
          padding="sm"
          className="flex flex-wrap items-center justify-between gap-3 border-[var(--mr-accent-solid)]/35 bg-[var(--mr-bg-sunken)]/65"
        >
          <span className="text-xs font-medium text-[var(--mr-text-primary)]">
            <span className="font-mono tabular-nums">{selectedIds.size}</span> projet
            {selectedIds.size > 1 ? 's' : ''} sélectionné{selectedIds.size > 1 ? 's' : ''}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                const ids = Array.from(selectedIds);
                onSyncBatch(ids, 'full');
              }}
            >
              Tout synchroniser
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSyncBatch(Array.from(selectedIds), 'sync')}
            >
              GitHub seul
            </Button>
            <Button
              size="sm"
              variant="outline"
              iconLeading={<ShieldAlert className="h-3.5 w-3.5" />}
              onClick={() => onSyncBatch(Array.from(selectedIds), 'deps')}
            >
              Auditer déps
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds(new Set())}
            >
              Effacer sélection
            </Button>
          </div>
        </Card>
      )}

      {/* Airy Projects Table */}
      <Card padding="none" className="overflow-hidden">
        {filteredProjects.length === 0 ? (
          <div className="p-10">
            <EmptyState
              icon={<FolderGit2 className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
              title={projects.length === 0 ? 'Aucun projet suivi' : 'Aucun projet correspondant'}
              description={
                projects.length === 0
                  ? 'Ajoute un dépôt GitHub ou scanne un dossier de ton PC pour commencer.'
                  : 'Modifie ton filtre ou ta recherche pour afficher d’autres projets.'
              }
              action={
                projects.length === 0 ? (
                  <Button
                    size="sm"
                    variant="primary"
                    iconLeading={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setAddModalOpen(true)}
                  >
                    Ajouter un projet
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/45 text-[var(--mr-text-secondary)]">
                <tr>
                  <th className="w-10 py-3 pl-4 pr-1">
                    <Checkbox
                      size="sm"
                      aria-label="Sélectionner tous les projets visibles"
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
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">Projet</th>
                  <th className="px-4 py-3 font-medium">PC / GitHub</th>
                  <th className="px-4 py-3 font-medium">État</th>
                  <th className="px-5 py-3 text-right font-medium">Actions & synchro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                {filteredProjects.map(({ project, health, pcDiff }) => {
                  const hasDrift = pcDiff.status === 'pc_behind' || pcDiff.status === 'pc_ahead';
                  const isRowSyncing = syncingIds.has(project.id) || auditingIds.has(project.id);
                  const isChecked = selectedIds.has(project.id);
                  return (
                    <tr
                      key={project.id}
                      onClick={() => onOpenProject(project.id, 'overview')}
                      className={`group cursor-pointer transition-colors hover:bg-[var(--mr-bg-sunken)]/50 ${
                        isChecked ? 'bg-[var(--mr-bg-sunken)]/35' : ''
                      }`}
                    >
                      <td
                        className="py-3.5 pl-4 pr-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Checkbox
                          size="sm"
                          aria-label={`Sélectionner ${project.name}`}
                          checked={isChecked}
                          onChange={(e) => {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(project.id);
                              else next.delete(project.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[var(--mr-text-primary)]">
                            {project.name}
                          </span>
                          {project.isPrivate && (
                            <Lock
                              className="h-3 w-3 text-[var(--mr-text-tertiary)]"
                              aria-label="Dépôt privé"
                            />
                          )}
                          {project.pinned && (
                            <Pin
                              className="h-3 w-3 text-[var(--mr-accent-solid)]"
                              aria-label="Épinglé"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                          {project.repo || project.localPath || 'Local'}
                          {project.gitBranch ? ` · ${project.gitBranch}` : ''}
                          {project.localGit && project.localGit.dirtyCount > 0
                            ? ` · ${project.localGit.dirtyCount} mod.`
                            : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <p className="font-mono tabular-nums text-[var(--mr-text-primary)]">
                          {pcDiff.localVersion ?? '—'} / {pcDiff.githubVersion ?? '—'}
                        </p>
                        {hasDrift && (
                          <p className="mt-0.5 text-[11px] text-[var(--mr-text-secondary)]">
                            {pcDiff.label}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        {health.vulnCount > 0 ? (
                          <Badge size="sm" variant="subtle" tone="danger">
                            {health.vulnCount} CVE
                          </Badge>
                        ) : health.status === 'attention' ? (
                          <Badge size="sm" variant="subtle" tone="warning">
                            À vérifier
                          </Badge>
                        ) : health.status === 'update_available' ? (
                          <Badge size="sm" variant="subtle" tone="info">
                            MAJ dispo
                          </Badge>
                        ) : health.status === 'up_to_date' ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--mr-text-secondary)]">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            À jour
                          </span>
                        ) : (
                          <span className="text-[var(--mr-text-tertiary)]">Non vérifié</span>
                        )}
                      </td>

                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <span className="mr-1.5 font-mono tabular-nums text-[var(--mr-text-tertiary)]">
                            {formatRelativeDate(project.lastSyncedAt)}
                          </span>
                          <Tooltip content="Tout synchroniser (console live)">
                            <IconButton
                              size="sm"
                              variant="ghost"
                              loading={isRowSyncing}
                              label={`Synchroniser ${project.name}`}
                              onClick={() => onFullSyncOne(project.id)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip content="Ouvrir la console sur ce projet">
                            <IconButton
                              size="sm"
                              variant="ghost"
                              label={`Console ${project.name}`}
                              onClick={() => onOpenConsole(project.id)}
                            >
                              <Terminal className="h-3.5 w-3.5" />
                            </IconButton>
                          </Tooltip>
                          {project.localPath && (
                            <Tooltip content="Ouvrir dans VS Code">
                              <IconButton
                                size="sm"
                                variant="ghost"
                                label={`Ouvrir ${project.name} dans VS Code`}
                                onClick={() => onOpenLocalTool(project, 'vscode')}
                              >
                                <Code2 className="h-3.5 w-3.5" />
                              </IconButton>
                            </Tooltip>
                          )}
                          <IconButton
                            size="sm"
                            variant="ghost"
                            label={`Ouvrir la fiche ${project.name}`}
                            onClick={() => onOpenProject(project.id, 'overview')}
                            className="opacity-60 group-hover:opacity-100"
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                          </IconButton>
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

      {/* Add Project Modal */}
      <Modal
        open={addModalOpen}
        onOpenChange={(next) => {
          if (!next) setAddModalOpen(false);
        }}
        onClose={() => setAddModalOpen(false)}
        title="Ajouter un projet"
        description="Importe un dépôt GitHub (public ou privé), scanne ton compte ou crée une entrée locale."
      >
        <div className="space-y-5">
          <SegmentedControl
            size="sm"
            value={addMode}
            onValueChange={(v) => setAddMode(v as 'github' | 'manual')}
            options={[
              { value: 'github', label: 'Dépôt GitHub' },
              { value: 'manual', label: 'Projet local' },
            ]}
          />

          {addMode === 'github' ? (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleSubmitGitHubRepo(e)} className="space-y-3.5">
                <Input
                  label="Dépôt ou URL GitHub"
                  size="sm"
                  required
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="monority/mon-depot ou https://github.com/…"
                />
                <Select
                  label="Type"
                  size="sm"
                  value={repoCategory}
                  onChange={(e) => setRepoCategory(e.target.value as ItemCategory)}
                  options={CATEGORY_OPTIONS}
                />
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setAddModalOpen(false)}
                  >
                    Annuler
                  </Button>
                  <Button type="submit" size="sm" variant="primary" loading={addingRepo}>
                    Importer le dépôt
                  </Button>
                </div>
              </form>

              <div className="flex items-center justify-between gap-3 border-t border-[var(--mr-border-subtle)] pt-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--mr-text-primary)]">
                    Importer tous les dépôts de @{owner || 'monority'}
                  </p>
                  <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                    {githubStatus?.valid
                      ? 'Publics et privés inclus'
                      : 'Dépôts publics · connecte GitHub pour les privés'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  loading={scanningAccount}
                  iconLeading={<Github className="h-3.5 w-3.5" />}
                  onClick={() => {
                    onScanAccount();
                    setAddModalOpen(false);
                  }}
                >
                  Scanner le compte
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitManual} className="space-y-3.5">
              <Input
                label="Nom du projet"
                size="sm"
                required
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Ex. Monority Desktop"
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label="Type"
                  size="sm"
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as ItemCategory)}
                  options={CATEGORY_OPTIONS}
                />
                <Input
                  label="Version locale"
                  size="sm"
                  value={manualVersion}
                  onChange={(e) => setManualVersion(e.target.value)}
                  placeholder="v1.0.0"
                />
              </div>
              <Input
                label="Dossier local (optionnel)"
                size="sm"
                value={manualLocalPath}
                onChange={(e) => setManualLocalPath(e.target.value)}
                placeholder="C:\Dev\mon-projet"
              />
              <Input
                label="URL publique (optionnel)"
                size="sm"
                value={manualHomepage}
                onChange={(e) => setManualHomepage(e.target.value)}
                placeholder="https://…"
              />
              <Input
                label="Résumé (optionnel)"
                size="sm"
                value={manualSummary}
                onChange={(e) => setManualSummary(e.target.value)}
                placeholder="Description courte…"
              />
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAddModalOpen(false)}
                >
                  Annuler
                </Button>
                <Button type="submit" size="sm" variant="primary">
                  Créer le projet
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
}
