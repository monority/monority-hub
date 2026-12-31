import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ChevronRight,
  FolderGit2,
  Github,
  Globe,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Callout } from '@monority/ui/callout';
import { IconButton } from '@monority/ui/icon-button';
import { Kbd } from '@monority/ui/kbd';
import { LogoMark } from '@monority/ui/logo-mark';
import { SidebarLayout } from '@monority/ui/sidebar-layout';
import { Spinner } from '@monority/ui/spinner';
import { StatusDot } from '@monority/ui/status-dot';
import { Tooltip } from '@monority/ui/tooltip';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitHubAuthModal } from './components/GitHubAuthModal';
import { LocalScanModal } from './components/LocalScanModal';
import { TerminalDrawer } from './components/TerminalDrawer';
import { ThemePicker } from './components/ThemePicker';
import { VaultBackupModal } from './components/VaultBackupModal';
import { useHubConsole } from './hooks/useHubConsole';
import { useHubSync } from './hooks/useHubSync';
import { useHubWorkspace } from './hooks/useHubWorkspace';
import { isTauriRuntime } from './lib/apiClient';
import { HUB_BUILD_LABEL } from './lib/buildInfo';
import type { ActiveSection, ProjectDetailTab, ToolsTab } from './types';

// Lazy-loaded workspaces for lean initial bundle
const OverviewView = lazy(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const ProjectsView = lazy(() =>
  import('./components/ProjectsView').then((m) => ({ default: m.ProjectsView }))
);
const ServicesView = lazy(() =>
  import('./components/ServicesView').then((m) => ({ default: m.ServicesView }))
);
const EnvVaultView = lazy(() =>
  import('./components/EnvVaultView').then((m) => ({ default: m.EnvVaultView }))
);
const ToolsView = lazy(() =>
  import('./components/ToolsView').then((m) => ({ default: m.ToolsView }))
);

interface NavEntry {
  section: ActiveSection;
  label: string;
  icon: typeof LayoutDashboard;
  count?: number;
  tone?: BadgeTone;
}

const SECTION_LABELS: Record<ActiveSection, string> = {
  overview: 'Accueil',
  projects: 'Projets',
  services: 'Services & Domaines',
  env: 'Coffre .env',
  tools: 'Outils',
};

function ViewFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner size="md" label="Chargement de la vue" />
    </div>
  );
}

export function App() {
  const ws = useHubWorkspace();
  const consoleState = useHubConsole();
  const sync = useHubSync({
    authenticated: ws.authenticated,
    projects: ws.projects,
    setProjects: ws.setProjects,
    setEnvVars: ws.setEnvVars,
    config: ws.config,
    setConfig: ws.setConfig,
    setSelectedProjectId: ws.setSelectedProjectId,
    setFeedback: ws.setFeedback,
    onLog: consoleState.appendLog,
    onOpenConsole: consoleState.openDrawer,
    onRefreshGitStatus: (project, silent) =>
      consoleState.handleRefreshGitStatus(project, ws.handleUpdateProject, { silent }),
  });

  const [activeSection, setActiveSection] = useState<ActiveSection>('overview');
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [projectDetailTab, setProjectDetailTab] = useState<ProjectDetailTab>('overview');
  const [toolsTab, setToolsTab] = useState<ToolsTab>('runbooks');

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerDefaultProjectId, setScannerDefaultProjectId] = useState<string | null>(null);
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [vaultModalInitialTab, setVaultModalInitialTab] = useState<'export' | 'import'>('export');
  const [vaultModalMigration, setVaultModalMigration] = useState(false);
  const [githubModalOpen, setGithubModalOpen] = useState(false);

  // Global shortcuts: Ctrl+K (Command Palette) & Ctrl+` (Integrated Console)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && (e.key === '`' || e.code === 'Backquote')) {
        e.preventDefault();
        consoleState.toggleDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [consoleState.toggleDrawer]);

  // Keep activeProject resolved for Master-Detail Projects view (defaults to selected or first project)
  const activeProject =
    (openProjectId ? ws.projects.find((p) => p.id === openProjectId) : null) ??
    (ws.selectedProjectId ? ws.projects.find((p) => p.id === ws.selectedProjectId) : null) ??
    ws.projects[0] ??
    null;

  const handleNavigate = (section: ActiveSection) => {
    setActiveSection(section);
    if (section === 'projects' && !openProjectId) {
      const nextId = ws.selectedProjectId ?? ws.projects[0]?.id ?? null;
      if (nextId) setOpenProjectId(nextId);
    }
    setMobileNavOpen(false);
  };

  const handleOpenProject = (projectId: string, tab: ProjectDetailTab = 'overview') => {
    ws.setSelectedProjectId(projectId);
    setOpenProjectId(projectId);
    setProjectDetailTab(tab);
    setActiveSection('projects');
    setMobileNavOpen(false);
  };

  const handleOpenTools = (tab: ToolsTab) => {
    setToolsTab(tab);
    setActiveSection('tools');
    setMobileNavOpen(false);
  };

  const handleOpenLocalScanner = (projectId?: string) => {
    setScannerDefaultProjectId(projectId ?? null);
    setScannerOpen(true);
  };

  const handleOpenVaultModal = () => {
    setVaultModalInitialTab('export');
    setVaultModalMigration(false);
    setVaultModalOpen(true);
  };

  const handleOpenVaultMigration = () => {
    setVaultModalInitialTab(isTauriRuntime() ? 'import' : 'export');
    setVaultModalMigration(true);
    setVaultModalOpen(true);
  };

  const projectAlertCount = ws.navCounts.vulnCount > 0
    ? ws.navCounts.vulnCount
    : ws.navCounts.pcDriftCount > 0
      ? ws.navCounts.pcDriftCount
      : ws.projects.length;

  const projectAlertTone: BadgeTone =
    ws.navCounts.vulnCount > 0
      ? 'danger'
      : ws.navCounts.pcDriftCount > 0 || ws.navCounts.projectsAlertCount > 0
        ? 'warning'
        : 'neutral';

  const unreachableServicesCount = ws.services.filter(
    (s) => s.lastProbeStatus === 'unreachable'
  ).length;

  const navItems: NavEntry[] = [
    {
      section: 'overview',
      label: 'Accueil',
      icon: LayoutDashboard,
    },
    {
      section: 'projects',
      label: 'Projets',
      icon: FolderGit2,
      count: projectAlertCount,
      tone: projectAlertTone,
    },
    {
      section: 'services',
      label: 'Services & Domaines',
      icon: Globe,
      count:
        ws.navCounts.portConflictCount + unreachableServicesCount > 0
          ? ws.navCounts.portConflictCount + unreachableServicesCount
          : ws.services.length,
      tone:
        ws.navCounts.portConflictCount > 0 || unreachableServicesCount > 0 ? 'danger' : 'neutral',
    },
    {
      section: 'env',
      label: 'Coffre .env',
      icon: KeyRound,
      count: ws.navCounts.missingEnvCount,
      tone: ws.navCounts.missingEnvCount > 0 ? 'danger' : 'neutral',
    },
    {
      section: 'tools',
      label: 'Outils',
      icon: Wrench,
      count: ws.navCounts.openWatchCount,
      tone: 'neutral',
    },
  ];

  const renderSidebarNav = () => (
    <div className="flex h-full flex-col bg-[var(--mr-bg-surface)]">
      {/* Brand Lockup */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--mr-border-subtle)] px-3.5">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="flex min-w-0 items-center gap-2 text-left transition-opacity hover:opacity-85"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-primary)]">
            <LogoMark variant="current" size={14} label="Monority" />
          </span>
          <span className="truncate font-display text-sm font-semibold tracking-tight text-[var(--mr-text-primary)]">
            Monority Hub
          </span>
        </button>
        <IconButton
          label="Fermer le menu"
          size="sm"
          variant="ghost"
          className="lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <X className="h-4 w-4" />
        </IconButton>
      </div>

      {/* 5 Direct Workspaces */}
      <nav className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-2.5 py-3">
        <div className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.section;
            const isAlert = item.tone === 'danger' || item.tone === 'warning';
            return (
              <button
                key={item.section}
                type="button"
                onClick={() => handleNavigate(item.section)}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  active
                    ? 'bg-[var(--mr-bg-sunken)] font-semibold text-[var(--mr-text-primary)]'
                    : 'font-medium text-[var(--mr-text-secondary)] hover:bg-[var(--mr-bg-sunken)]/60 hover:text-[var(--mr-text-primary)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[var(--mr-accent-solid)]' : 'text-[var(--mr-text-tertiary)]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' &&
                  item.count > 0 &&
                  (isAlert ? (
                    <Badge
                      size="sm"
                      variant="subtle"
                      tone={item.tone}
                      className="font-mono tabular-nums"
                    >
                      {item.count}
                    </Badge>
                  ) : (
                    <span className="shrink-0 font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                      {item.count}
                    </span>
                  ))}
              </button>
            );
          })}
        </div>

        {/* Pinned projects */}
        {ws.pinnedProjects.length > 0 && (
          <div className="space-y-1 pt-2">
            <p className="px-3 pb-1 text-xs font-medium text-[var(--mr-text-tertiary)]">
              Épinglés
            </p>
            {ws.pinnedProjects.map((p) => {
              const isSelected = activeSection === 'projects' && activeProject?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleOpenProject(p.id, 'overview')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-[var(--mr-bg-sunken)] font-medium text-[var(--mr-text-primary)]'
                      : 'text-[var(--mr-text-secondary)] hover:bg-[var(--mr-bg-sunken)]/60 hover:text-[var(--mr-text-primary)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Pin className="h-3 w-3 shrink-0 text-[var(--mr-accent-solid)]" />
                    <span className="truncate">{p.name}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--mr-text-tertiary)]">
                    {p.latestVersion || '—'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Sidebar Footer: GitHub Connection + Build Stamp */}
      <div className="border-t border-[var(--mr-border-subtle)]">
        <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
          <button
            type="button"
            onClick={() => setGithubModalOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-[var(--mr-bg-sunken)]"
            title="Configurer l’accès GitHub privé et voir le quota API"
          >
            <Github className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-secondary)]" />
            <span className="truncate font-medium text-[var(--mr-text-primary)]">
              {sync.githubStatus?.valid && sync.githubStatus.login
                ? `@${sync.githubStatus.login}`
                : 'Connecter GitHub'}
            </span>
            <StatusDot
              size="sm"
              tone={
                sync.githubStatus?.valid
                  ? 'success'
                  : sync.githubStatus?.configured
                    ? 'warning'
                    : 'neutral'
              }
              label={sync.githubStatus?.valid ? 'GitHub connecté' : 'GitHub non connecté'}
              className="ml-auto shrink-0"
            />
          </button>

          <Tooltip content="Réinitialiser les données par défaut" side="top">
            <IconButton
              label="Réinitialiser les données par défaut"
              size="sm"
              variant="ghost"
              onClick={ws.handleResetDefaults}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </IconButton>
          </Tooltip>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/45 px-3.5 py-1.5">
          <span className="text-[11px] text-[var(--mr-text-tertiary)]">Build</span>
          <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--mr-text-secondary)]">
            {HUB_BUILD_LABEL}
          </span>
        </div>
      </div>
    </div>
  );

  if (ws.authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--mr-bg-canvas)] text-[var(--mr-text-secondary)]">
        <Spinner size="md" label="Chargement du hub" />
      </div>
    );
  }

  if (!ws.authenticated) {
    return (
      <AuthGate
        configured={ws.authConfigured}
        envOverride={ws.authEnvOverride}
        hasLocalMigrationData={ws.hasLocalMigrationData}
        onAuthenticated={(token, migrated) => void ws.handleAuthenticated(token, migrated)}
        getMigrationSnapshot={ws.getFullSnapshot}
      />
    );
  }

  return (
    <div className="h-screen w-full overflow-hidden">
      {/* Mobile drawer overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/55" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 h-full w-60 border-r border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)]">
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      <SidebarLayout
        viewport
        sidebarWidth="md"
        collapsible
        className="flex h-full min-h-0 w-full overflow-hidden"
      >
        {/* Desktop sidebar */}
        <SidebarLayout.Sidebar className="hidden h-full min-h-0 gap-0 overflow-hidden p-0 lg:flex">
          {renderSidebarNav()}
        </SidebarLayout.Sidebar>

        {/* Main workspace column */}
        <SidebarLayout.Main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Crisp single-row top bar */}
          <SidebarLayout.Header className="h-12 min-h-0 shrink-0 flex-nowrap justify-between gap-4 py-0 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <IconButton
                label="Ouvrir le menu"
                variant="ghost"
                size="sm"
                className="lg:hidden"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu className="h-4 w-4" />
              </IconButton>

              <SidebarLayout.Toggle
                aria-label="Afficher ou masquer la barre latérale"
                className="hidden lg:inline-flex"
              />

              {activeSection === 'projects' && activeProject ? (
                <nav aria-label="Fil d'Ariane" className="flex min-w-0 items-center gap-1.5 text-sm">
                  <button
                    type="button"
                    onClick={() => setOpenProjectId(null)}
                    className="whitespace-nowrap text-[var(--mr-text-secondary)] transition-colors hover:text-[var(--mr-text-primary)]"
                  >
                    Projets
                  </button>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
                  <span className="truncate font-semibold text-[var(--mr-text-primary)]">
                    {activeProject.name}
                  </span>
                </nav>
              ) : (
                <span className="truncate text-sm font-semibold text-[var(--mr-text-primary)]">
                  {SECTION_LABELS[activeSection]}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="flex h-[var(--mr-size-control-sm)] items-center justify-between gap-3 rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)]/60 px-2.5 text-xs text-[var(--mr-text-secondary)] transition-colors hover:border-[var(--mr-border-control)] hover:text-[var(--mr-text-primary)] sm:w-52"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
                  <span className="hidden truncate sm:inline">Rechercher…</span>
                </span>
                <Kbd size="sm" className="hidden shrink-0 sm:inline-flex">
                  Ctrl+K
                </Kbd>
              </button>

              <Tooltip content="Ouvrir / fermer la console (Ctrl+`)" side="bottom">
                <button
                  type="button"
                  onClick={consoleState.toggleDrawer}
                  aria-pressed={consoleState.open}
                  className={`relative inline-flex h-[var(--mr-size-control-sm)] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    consoleState.open
                      ? 'border-[var(--mr-accent-solid)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-primary)]'
                      : 'border-[var(--mr-border-default)] bg-transparent text-[var(--mr-text-secondary)] hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]'
                  }`}
                >
                  <Terminal className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Console</span>
                  {!consoleState.open && consoleState.unreadCount > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-[var(--mr-accent-solid)]">
                      {consoleState.unreadCount}
                    </span>
                  )}
                </button>
              </Tooltip>

              <Tooltip content="Recharger les données" side="bottom">
                <IconButton
                  label="Recharger les données"
                  variant="ghost"
                  size="sm"
                  loading={ws.refreshingServer}
                  onClick={() => void ws.hydrateFromServer(true)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </IconButton>
              </Tooltip>

              <Tooltip content="Sauvegarde chiffrée" side="bottom">
                <IconButton
                  label="Sauvegarde chiffrée"
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenVaultModal}
                >
                  <Lock className="h-3.5 w-3.5" />
                </IconButton>
              </Tooltip>

              <ThemePicker compact />

              <Tooltip content="Verrouiller la session" side="bottom">
                <IconButton
                  label="Verrouiller la session"
                  variant="ghost"
                  size="sm"
                  onClick={() => void ws.handleLockSession()}
                >
                  <LogOut className="h-4 w-4" />
                </IconButton>
              </Tooltip>
            </div>
          </SidebarLayout.Header>

          {/* Single dedicated scrollable workspace viewport */}
          <SidebarLayout.Content className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-0">
            {/* Inline feedback bar */}
            {ws.feedback && (
              <div
                className={`mx-auto w-full px-4 pt-4 sm:px-6 ${
                  activeSection === 'projects' ? 'max-w-[1680px]' : 'max-w-[1160px]'
                }`}
              >
                <Callout
                  size="sm"
                  tone={
                    ws.feedback.tone === 'error'
                      ? 'danger'
                      : ws.feedback.tone === 'warning'
                        ? 'warning'
                        : ws.feedback.tone === 'success'
                          ? 'success'
                          : 'neutral'
                  }
                  description={ws.feedback.message}
                  actionLabel="Fermer"
                  onAction={() => ws.setFeedback(null)}
                />
              </div>
            )}

            {/* Active view content */}
            <main
              className={`mx-auto w-full px-4 py-5 sm:px-6 ${
                activeSection === 'projects' ? 'max-w-[1680px]' : 'max-w-[1160px]'
              }`}
            >
            <ErrorBoundary
              compact
              resetKey={`${activeSection}:${activeProject?.id ?? ''}`}
              sectionLabel={SECTION_LABELS[activeSection]}
            >
            <Suspense fallback={<ViewFallback />}>
              {activeSection === 'overview' && (
                <OverviewView
                  projects={ws.projects}
                  envVars={ws.envVars}
                  services={ws.services}
                  runbooks={ws.runbooks}
                  watchlist={ws.watchlist}
                  syncingAll={sync.syncingAll}
                  scanningWorkspace={sync.scanningWorkspace}
                  hasWorkspacePath={Boolean(ws.config.localWorkspacePath)}
                  onSyncAll={() => void sync.handleSyncAll()}
                  onQuickScanWorkspace={() => void sync.handleQuickScanWorkspace()}
                  onOpenLocalScanner={() => handleOpenLocalScanner()}
                  onNavigate={handleNavigate}
                  onOpenProject={handleOpenProject}
                  onOpenTools={handleOpenTools}
                />
              )}

              {activeSection === 'projects' && (
                <ProjectsView
                  projects={ws.projects}
                  envVars={ws.envVars}
                  owner={ws.config.owner}
                  openProjectId={activeProject?.id ?? null}
                  activeTab={projectDetailTab}
                  syncingIds={sync.syncingIds}
                  auditingIds={sync.auditingIds}
                  syncingAll={sync.syncingAll}
                  auditingAll={sync.auditingAllDeps}
                  scanningAccount={sync.scanningAccount}
                  scanningWorkspace={sync.scanningWorkspace}
                  addingRepo={sync.addingRepo}
                  hasWorkspacePath={Boolean(ws.config.localWorkspacePath)}
                  githubStatus={sync.githubStatus}
                  onOpenProject={handleOpenProject}
                  onCloseProject={() => setOpenProjectId(null)}
                  onChangeTab={setProjectDetailTab}
                  onAddGitHubRepo={sync.handleAddGitHubRepo}
                  onAddManualProject={sync.handleAddManualProject}
                  onUpdateProject={ws.handleUpdateProject}
                  onDeleteProject={(id) => {
                    ws.handleDeleteProject(id);
                    if (openProjectId === id) setOpenProjectId(null);
                  }}
                  onSetEnvVars={ws.setEnvVars}
                  onSyncOne={(id) => void sync.handleSyncOne(id)}
                  onFullSyncOne={(id) => void sync.handleFullSyncProject(id, true)}
                  onScanLocalOne={(id) => void sync.handleScanLocalOne(id)}
                  onSyncBatch={(ids, mode) => void sync.handleSyncBatch(ids, mode)}
                  onSyncAll={() => void sync.handleSyncAll()}
                  onAuditDepsOne={(id) => void sync.handleAuditDepsOne(id)}
                  onAuditCveOne={(id) => void sync.handleAuditCveOneProject(id)}
                  onAuditAllDeps={() => void sync.handleAuditAllDeps()}
                  onPullEnvTemplateOne={(id) => void sync.handlePullEnvTemplateOne(id)}
                  onLinkProjectToGitHub={sync.handleLinkProjectToGitHub}
                  onMergeProjects={ws.handleMergeProjects}
                  onMergeDuplicatePairs={ws.handleMergeDuplicatePairs}
                  onScanAccount={() => void sync.handleScanAccount()}
                  onQuickScanWorkspace={() => void sync.handleQuickScanWorkspace()}
                  onOpenGitHubAuth={() => setGithubModalOpen(true)}
                  onOpenLocalScanner={handleOpenLocalScanner}
                  onRefreshGitStatus={(project) =>
                    void consoleState.handleRefreshGitStatus(project, ws.handleUpdateProject, {
                      silent: false,
                      openConsole: true,
                    })
                  }
                  onGitAction={(project, action) =>
                    void consoleState.handleGitAction(project, action, ws.handleUpdateProject)
                  }
                  onOpenLocalTool={(project, target) =>
                    void consoleState.handleOpenLocalTool(project, target)
                  }
                  onOpenConsole={(projectId) => consoleState.openDrawer(projectId)}
                  consoleRunning={consoleState.running}
                />
              )}

              {activeSection === 'services' && (
                <ServicesView
                  services={ws.services}
                  projects={ws.projects}
                  domainScans={ws.domainScans}
                  onAddService={ws.handleAddService}
                  onUpdateService={ws.handleUpdateService}
                  onDeleteService={ws.handleDeleteService}
                  onSaveDomainScan={ws.handleSaveDomainScan}
                  onLog={consoleState.appendLog}
                  onOpenConsole={() => {
                    consoleState.setSourceFilter('services');
                    consoleState.openDrawer();
                  }}
                />
              )}

              {activeSection === 'env' && (
                <EnvVaultView
                  projects={ws.projects}
                  envVars={ws.envVars}
                  githubStatus={sync.githubStatus}
                  onSetEnvVars={ws.setEnvVars}
                  onPullEnvFromGitHub={(id) => void sync.handlePullEnvTemplateOne(id)}
                  onOpenLocalScanner={handleOpenLocalScanner}
                  onOpenVaultMigration={handleOpenVaultMigration}
                  onOpenGitHubAuth={() => setGithubModalOpen(true)}
                />
              )}

              {activeSection === 'tools' && (
                <ToolsView
                  activeTab={toolsTab}
                  onChangeTab={setToolsTab}
                  runbooks={ws.runbooks}
                  watchlist={ws.watchlist}
                  projects={ws.projects}
                  consoleRunning={consoleState.running}
                  onAddRunbook={ws.handleAddRunbook}
                  onUpdateRunbook={ws.handleUpdateRunbook}
                  onDeleteRunbook={ws.handleDeleteRunbook}
                  onAddWatch={ws.handleAddWatch}
                  onToggleWatch={ws.handleToggleWatch}
                  onUpdateWatch={ws.handleUpdateWatch}
                  onDeleteWatch={ws.handleDeleteWatch}
                  onRunCommand={(project, command, label) =>
                    void consoleState.handleRunCommand(project, command, label)
                  }
                  onOpenConsole={(projectId) => consoleState.openDrawer(projectId)}
                />
              )}
            </Suspense>
            </ErrorBoundary>
            </main>
          </SidebarLayout.Content>

          {/* Integrated Collapsible Console / Terminal Drawer (Ctrl+`) */}
          {consoleState.open && (() => {
            const SidebarFooterSlot = SidebarLayout.Footer;
            const drawerNode = (
              <ErrorBoundary compact resetKey="terminal-drawer" sectionLabel="Console">
                <TerminalDrawer
                  open={consoleState.open}
                  entries={consoleState.entries}
                  projects={ws.projects}
                  activeProjectId={consoleState.activeProjectId || activeProject?.id || ''}
                  sourceFilter={consoleState.sourceFilter}
                  running={
                    consoleState.running ||
                    sync.syncingAll ||
                    sync.auditingAllDeps ||
                    sync.syncingIds.size > 0 ||
                    sync.auditingIds.size > 0
                  }
                  onClose={consoleState.closeDrawer}
                  onClear={consoleState.clearLogs}
                  onChangeProjectId={consoleState.setActiveProjectId}
                  onChangeSourceFilter={consoleState.setSourceFilter}
                  onRunCommand={(project, command, label) =>
                    void consoleState.handleRunCommand(project, command, label)
                  }
                  onGitAction={(project, action) =>
                    void consoleState.handleGitAction(project, action, ws.handleUpdateProject)
                  }
                  onOpenLocalTool={(project, target) =>
                    void consoleState.handleOpenLocalTool(project, target)
                  }
                />
              </ErrorBoundary>
            );

            return typeof SidebarFooterSlot === 'function' ? (
              <SidebarFooterSlot flush className="border-t-0">
                {drawerNode}
              </SidebarFooterSlot>
            ) : (
              <footer
                className="mr-sidebar-layout__footer block shrink-0 min-w-0 border-t-0 bg-[var(--mr-bg-surface)] p-0"
                data-flush="true"
              >
                {drawerNode}
              </footer>
            );
          })()}
        </SidebarLayout.Main>
      </SidebarLayout>

      {/* Global Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        projects={ws.projects}
        envVars={ws.envVars}
        services={ws.services}
        runbooks={ws.runbooks}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate}
        onOpenProject={handleOpenProject}
        onOpenTools={handleOpenTools}
        onCopyText={(label, text) => void ws.handleCopyText(label, text)}
        onSyncAll={() => void sync.handleSyncAll()}
        onAuditAllDeps={() => void sync.handleAuditAllDeps()}
        onOpenLocalScanner={() => handleOpenLocalScanner()}
        onOpenVaultModal={handleOpenVaultModal}
        onToggleConsole={consoleState.toggleDrawer}
      />

      {/* Local Folder Scanner Modal */}
      <LocalScanModal
        open={scannerOpen}
        projects={ws.projects}
        workspacePath={ws.config.localWorkspacePath}
        defaultProjectId={scannerDefaultProjectId}
        onClose={() => setScannerOpen(false)}
        onApplyBatch={sync.handleApplyLocalScanBatch}
      />

      {/* Encrypted Vault Backup Modal */}
      <VaultBackupModal
        open={vaultModalOpen}
        onClose={() => setVaultModalOpen(false)}
        initialTab={vaultModalInitialTab}
        migrationContext={vaultModalMigration}
        getFullSnapshot={ws.getFullSnapshot}
        onExportSanitizedJson={ws.handleExportSanitizedJson}
        onRestoreSnapshot={ws.handleRestoreSnapshot}
      />

      {/* GitHub Private Access & Quota Modal */}
      <GitHubAuthModal
        open={githubModalOpen}
        onClose={() => setGithubModalOpen(false)}
        status={sync.githubStatus}
        checking={sync.checkingGitHub}
        saving={sync.savingGitHubToken}
        onTestConnection={() => sync.handleRefreshGitHubStatus(true)}
        onSaveToken={sync.handleSaveGitHubToken}
        onDeleteToken={sync.handleDeleteGitHubToken}
      />
    </div>
  );
}

export default App;
