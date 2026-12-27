import { lazy, Suspense, useEffect, useState } from 'react';
import {
  FolderGit2,
  Gamepad2,
  Github,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Wrench,
  X,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { IconButton } from '@monority/ui/icon-button';
import { Kbd } from '@monority/ui/kbd';
import { LogoMark } from '@monority/ui/logo-mark';
import { Spinner } from '@monority/ui/spinner';
import { StatusDot } from '@monority/ui/status-dot';
import { Tabs } from '@monority/ui/tabs';
import { Tooltip } from '@monority/ui/tooltip';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
import { GitHubAuthModal } from './components/GitHubAuthModal';
import { LocalScanModal } from './components/LocalScanModal';
import { ThemePicker } from './components/ThemePicker';
import { VaultBackupModal } from './components/VaultBackupModal';
import { useHubSync } from './hooks/useHubSync';
import { useHubWorkspace } from './hooks/useHubWorkspace';
import { isTauriRuntime } from './lib/apiClient';
import type { ActiveSection, PrimaryWorkspace } from './types';

// Lazy-loaded workspaces for lean initial bundle
const OverviewView = lazy(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const ProjectsView = lazy(() =>
  import('./components/ProjectsView').then((m) => ({ default: m.ProjectsView }))
);
const PcGitHubDiffView = lazy(() =>
  import('./components/PcGitHubDiffView').then((m) => ({ default: m.PcGitHubDiffView }))
);
const ReleaseBoardView = lazy(() =>
  import('./components/ReleaseBoardView').then((m) => ({ default: m.ReleaseBoardView }))
);
const DependenciesView = lazy(() =>
  import('./components/DependenciesView').then((m) => ({ default: m.DependenciesView }))
);
const EnvVaultView = lazy(() =>
  import('./components/EnvVaultView').then((m) => ({ default: m.EnvVaultView }))
);
const ServicesView = lazy(() =>
  import('./components/ServicesView').then((m) => ({ default: m.ServicesView }))
);
const ModsView = lazy(() =>
  import('./components/ModsView').then((m) => ({ default: m.ModsView }))
);
const RunbooksView = lazy(() =>
  import('./components/RunbooksView').then((m) => ({ default: m.RunbooksView }))
);
const OpsToolsView = lazy(() =>
  import('./components/OpsToolsView').then((m) => ({ default: m.OpsToolsView }))
);
const WatchlistView = lazy(() =>
  import('./components/WatchlistView').then((m) => ({ default: m.WatchlistView }))
);
const HubRepoView = lazy(() =>
  import('./components/HubRepoView').then((m) => ({ default: m.HubRepoView }))
);

function sectionToWorkspace(section: ActiveSection): PrimaryWorkspace {
  switch (section) {
    case 'overview':
      return 'overview';
    case 'projects':
    case 'pc-sync':
    case 'dependencies':
    case 'releases':
      return 'projects';
    case 'env':
      return 'env';
    case 'services':
      return 'services';
    case 'mods':
      return 'mods';
    case 'runbooks':
    case 'tools':
    case 'watchlist':
    case 'github-hub':
      return 'tools';
  }
}

const WORKSPACE_DEFAULT_SECTION: Record<PrimaryWorkspace, ActiveSection> = {
  overview: 'overview',
  projects: 'projects',
  env: 'env',
  services: 'services',
  mods: 'mods',
  tools: 'runbooks',
};

const WORKSPACE_LABELS: Record<PrimaryWorkspace, string> = {
  overview: 'Check-up',
  projects: 'Projets',
  env: 'Coffre .env',
  services: 'Services & Domaines',
  mods: 'Mods & Modpacks',
  tools: 'Outils & Export',
};

const SECTION_BREADCRUMBS: Record<ActiveSection, string> = {
  overview: 'Check-up du matin',
  projects: 'Mes projets',
  'pc-sync': 'PC vs GitHub',
  dependencies: 'Dépendances & CVE',
  releases: 'Releases (Kanban)',
  env: 'Variables & Diff',
  services: 'Services, Domaines & Uptime',
  mods: 'Mods & Modpacks',
  runbooks: 'Runbooks',
  tools: 'Outils Ops',
  watchlist: 'Veille & Rappels',
  'github-hub': 'Export Hub GitHub',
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
  const sync = useHubSync({
    authenticated: ws.authenticated,
    projects: ws.projects,
    setProjects: ws.setProjects,
    setEnvVars: ws.setEnvVars,
    config: ws.config,
    setConfig: ws.setConfig,
    setSelectedProjectId: ws.setSelectedProjectId,
    setFeedback: ws.setFeedback,
  });

  const [activeSection, setActiveSection] = useState<ActiveSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerDefaultProjectId, setScannerDefaultProjectId] = useState<string | null>(null);
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [vaultModalInitialTab, setVaultModalInitialTab] = useState<'export' | 'import'>('export');
  const [vaultModalMigration, setVaultModalMigration] = useState(false);
  const [githubModalOpen, setGithubModalOpen] = useState(false);

  const activeWorkspace = sectionToWorkspace(activeSection);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleNavigate = (section: ActiveSection) => {
    setActiveSection(section);
    setMobileNavOpen(false);
  };

  const handleSelectProjectAndOpen = (projectId: string) => {
    ws.setSelectedProjectId(projectId);
    setActiveSection('projects');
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

  const projectBadgeCount =
    ws.navCounts.vulnCount > 0
      ? ws.navCounts.vulnCount
      : ws.navCounts.pcDriftCount > 0
        ? ws.navCounts.pcDriftCount
        : ws.projects.length;

  const projectBadgeTone: BadgeTone =
    ws.navCounts.vulnCount > 0
      ? 'danger'
      : ws.navCounts.pcDriftCount > 0 || ws.navCounts.projectsAlertCount > 0
        ? 'warning'
        : 'neutral';

  const navItems: Array<{
    workspace: PrimaryWorkspace;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
    tone?: BadgeTone;
  }> = [
    {
      workspace: 'overview',
      label: 'Check-up',
      icon: LayoutDashboard,
    },
    {
      workspace: 'projects',
      label: 'Projets',
      icon: FolderGit2,
      count: projectBadgeCount,
      tone: projectBadgeTone,
    },
    {
      workspace: 'env',
      label: 'Coffre .env',
      icon: KeyRound,
      count: ws.navCounts.missingEnvCount,
      tone: ws.navCounts.missingEnvCount > 0 ? 'danger' : 'neutral',
    },
    {
      workspace: 'services',
      label: 'Services & Domaines',
      icon: Server,
      count: ws.services.length,
      tone: ws.navCounts.portConflictCount > 0 ? 'danger' : 'neutral',
    },
    {
      workspace: 'mods',
      label: 'Mods & Modpacks',
      icon: Gamepad2,
      count: ws.mods.length,
      tone: ws.navCounts.modsUpdateCount > 0 ? 'warning' : 'neutral',
    },
    {
      workspace: 'tools',
      label: 'Outils & Export',
      icon: Wrench,
      count: ws.navCounts.openWatchCount,
      tone: 'neutral',
    },
  ];

  const renderSidebarNav = () => (
    <div className="flex h-full flex-col bg-[var(--mr-bg-surface)]">
      {/* Brand Lockup */}
      <div className="flex h-14 items-center justify-between border-b border-[var(--mr-border-subtle)] px-4">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-85"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-primary)]">
            <LogoMark variant="current" size={16} label="Monority" />
          </span>
          <span className="font-display text-sm font-bold tracking-tight text-[var(--mr-text-primary)]">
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

      {/* Main Navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <div className="space-y-0.5">
          <p className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--mr-text-tertiary)]">
            Navigation
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeWorkspace === item.workspace;
            const isAlert = item.tone === 'danger' || item.tone === 'warning';
            return (
              <button
                key={item.workspace}
                type="button"
                onClick={() => handleNavigate(WORKSPACE_DEFAULT_SECTION[item.workspace])}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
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
                {typeof item.count === 'number' && item.count > 0 && (
                  isAlert ? (
                    <Badge size="sm" variant="subtle" tone={item.tone} className="font-mono tabular-nums">
                      {item.count}
                    </Badge>
                  ) : (
                    <span className="shrink-0 font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                      {item.count}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>

        {/* Pinned favorites */}
        {ws.pinnedProjects.length > 0 && (
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--mr-text-tertiary)]">
              Épinglés
            </p>
            <div className="space-y-0.5">
              {ws.pinnedProjects.map((p) => {
                const isSelected = activeSection === 'projects' && ws.selectedProjectId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProjectAndOpen(p.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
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
          </div>
        )}
      </nav>

      {/* Sidebar Footer: GitHub Connection Status + Reset */}
      <div className="border-t border-[var(--mr-border-subtle)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => setGithubModalOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-[var(--mr-bg-sunken)]"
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
    <div className="min-h-screen bg-[var(--mr-bg-canvas)] text-[var(--mr-text-primary)]">
      {/* Mobile drawer overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/55" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 w-64 border-r border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)]">
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      <div className="flex min-h-screen">
        {/* Desktop fixed sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-[var(--mr-border-subtle)] bg-[var(--mr-bg-surface)] lg:sticky lg:top-0 lg:block lg:h-screen">
          {renderSidebarNav()}
        </aside>

        {/* Main workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Clean sticky top bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-surface)] px-4 sm:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <IconButton
                label="Ouvrir le menu"
                variant="ghost"
                size="sm"
                className="lg:hidden"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu className="h-4 w-4" />
              </IconButton>
              <div className="flex min-w-0 items-center gap-1.5 text-sm">
                <span className="hidden text-[var(--mr-text-tertiary)] sm:inline">
                  {WORKSPACE_LABELS[activeWorkspace]}
                </span>
                <span className="hidden text-[var(--mr-text-tertiary)] sm:inline">/</span>
                <span className="truncate font-medium text-[var(--mr-text-primary)]">
                  {SECTION_BREADCRUMBS[activeSection]}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPaletteOpen(true)}
                iconLeading={<Search className="h-3.5 w-3.5" />}
              >
                <span className="hidden sm:inline">Rechercher…</span>
                <Kbd size="sm" className="ml-1 hidden sm:inline-flex">
                  Ctrl+K
                </Kbd>
              </Button>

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

              <Tooltip content="Sauvegarde & export chiffré" side="bottom">
                <IconButton
                  label="Sauvegarde et export chiffré"
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenVaultModal}
                >
                  <Lock className="h-3.5 w-3.5" />
                </IconButton>
              </Tooltip>

              <ThemePicker />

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
          </header>

          {/* Contextual Sub-tabs for grouped workspaces */}
          {activeWorkspace === 'projects' && (
            <div className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-surface)] px-5 pt-2 sm:px-8">
              <div className="mx-auto max-w-[1260px]">
                <Tabs
                  size="sm"
                  variant="flush"
                  value={activeSection}
                  onValueChange={(v) => setActiveSection(v as ActiveSection)}
                  items={[
                    { value: 'projects', label: `Mes projets (${ws.projects.length})` },
                    {
                      value: 'pc-sync',
                      label:
                        ws.navCounts.pcDriftCount > 0
                          ? `PC vs GitHub (${ws.navCounts.pcDriftCount})`
                          : 'PC vs GitHub',
                    },
                    {
                      value: 'dependencies',
                      label:
                        ws.navCounts.vulnCount > 0
                          ? `Dépendances & CVE (${ws.navCounts.vulnCount} CVE)`
                          : 'Dépendances & CVE',
                    },
                    {
                      value: 'releases',
                      label: `Releases (${ws.navCounts.activeReleasesCount})`,
                    },
                  ]}
                />
              </div>
            </div>
          )}

          {activeWorkspace === 'tools' && (
            <div className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-surface)] px-5 pt-2 sm:px-8">
              <div className="mx-auto max-w-[1260px]">
                <Tabs
                  size="sm"
                  variant="flush"
                  value={activeSection}
                  onValueChange={(v) => setActiveSection(v as ActiveSection)}
                  items={[
                    { value: 'runbooks', label: `Runbooks (${ws.runbooks.length})` },
                    { value: 'tools', label: 'Outils Ops' },
                    { value: 'watchlist', label: `Veille (${ws.navCounts.openWatchCount})` },
                    { value: 'github-hub', label: 'Export Hub GitHub' },
                  ]}
                />
              </div>
            </div>
          )}

          {/* Inline feedback bar */}
          {ws.feedback && (
            <div className="mx-auto w-full max-w-[1260px] px-5 pt-4 sm:px-8">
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
          <main className="mx-auto w-full max-w-[1260px] flex-1 px-5 py-7 sm:px-8">
            <Suspense fallback={<ViewFallback />}>
              {activeSection === 'overview' && (
                <OverviewView
                  projects={ws.projects}
                  mods={ws.mods}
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
                  onSelectProject={handleSelectProjectAndOpen}
                />
              )}

              {activeSection === 'projects' && (
                <ProjectsView
                  projects={ws.projects}
                  envVars={ws.envVars}
                  owner={ws.config.owner}
                  selectedProjectId={ws.selectedProjectId}
                  syncingIds={sync.syncingIds}
                  auditingIds={sync.auditingIds}
                  scanningAccount={sync.scanningAccount}
                  addingRepo={sync.addingRepo}
                  githubStatus={sync.githubStatus}
                  onSelectProject={ws.setSelectedProjectId}
                  onAddGitHubRepo={sync.handleAddGitHubRepo}
                  onAddManualProject={sync.handleAddManualProject}
                  onUpdateProject={ws.handleUpdateProject}
                  onDeleteProject={ws.handleDeleteProject}
                  onSyncOne={(id) => void sync.handleSyncOne(id)}
                  onAuditDepsOne={(id) => void sync.handleAuditDepsOne(id)}
                  onPullEnvTemplateOne={(id) => void sync.handlePullEnvTemplateOne(id)}
                  onScanAccount={() => void sync.handleScanAccount()}
                  onOpenGitHubAuth={() => setGithubModalOpen(true)}
                  onOpenLocalScanner={handleOpenLocalScanner}
                  onNavigate={handleNavigate}
                />
              )}

              {activeSection === 'pc-sync' && (
                <PcGitHubDiffView
                  projects={ws.projects}
                  envVars={ws.envVars}
                  workspacePath={ws.config.localWorkspacePath}
                  scanningWorkspace={sync.scanningWorkspace}
                  syncingIds={sync.syncingIds}
                  syncingAll={sync.syncingAll}
                  githubStatus={sync.githubStatus}
                  onSyncOne={(id) => void sync.handleSyncOne(id)}
                  onSyncAll={() => void sync.handleSyncAll()}
                  onQuickScanWorkspace={() => void sync.handleQuickScanWorkspace()}
                  onOpenLocalScanner={handleOpenLocalScanner}
                  onOpenGitHubAuth={() => setGithubModalOpen(true)}
                  onSelectProject={handleSelectProjectAndOpen}
                  onLinkProjectToGitHub={sync.handleLinkProjectToGitHub}
                  onMergeProjects={ws.handleMergeProjects}
                  onMergeDuplicatePairs={ws.handleMergeDuplicatePairs}
                />
              )}

              {activeSection === 'releases' && (
                <ReleaseBoardView
                  projects={ws.projects}
                  onUpdateProject={ws.handleUpdateProject}
                  onSelectProject={handleSelectProjectAndOpen}
                />
              )}

              {activeSection === 'dependencies' && (
                <DependenciesView
                  projects={ws.projects}
                  auditingIds={sync.auditingIds}
                  auditingAll={sync.auditingAllDeps}
                  onAuditOneProject={(id) => void sync.handleAuditDepsOne(id)}
                  onAuditAllProjects={() => void sync.handleAuditAllDeps()}
                  onAuditCveOneProject={(id) => void sync.handleAuditCveOneProject(id)}
                  onSaveProjectDeps={sync.handleSaveProjectDeps}
                  onOpenLocalScanner={handleOpenLocalScanner}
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

              {activeSection === 'services' && (
                <ServicesView
                  services={ws.services}
                  projects={ws.projects}
                  domainScans={ws.domainScans}
                  onAddService={ws.handleAddService}
                  onUpdateService={ws.handleUpdateService}
                  onDeleteService={ws.handleDeleteService}
                  onSaveDomainScan={ws.handleSaveDomainScan}
                />
              )}

              {activeSection === 'mods' && (
                <ModsView
                  mods={ws.mods}
                  modpacks={ws.modpacks}
                  onAddMod={ws.handleAddMod}
                  onUpdateMod={ws.handleUpdateMod}
                  onDeleteMod={ws.handleDeleteMod}
                  onAddModpack={ws.handleAddModpack}
                  onDeleteModpack={ws.handleDeleteModpack}
                />
              )}

              {activeSection === 'runbooks' && (
                <RunbooksView
                  runbooks={ws.runbooks}
                  projects={ws.projects}
                  onAdd={ws.handleAddRunbook}
                  onUpdate={ws.handleUpdateRunbook}
                  onDelete={ws.handleDeleteRunbook}
                />
              )}

              {activeSection === 'tools' && (
                <OpsToolsView
                  projects={ws.projects}
                  services={ws.services}
                  onInjectEnvSecret={ws.handleInjectEnvSecret}
                />
              )}

              {activeSection === 'watchlist' && (
                <WatchlistView
                  items={ws.watchlist}
                  projects={ws.projects}
                  onAdd={ws.handleAddWatch}
                  onToggle={ws.handleToggleWatch}
                  onDelete={ws.handleDeleteWatch}
                />
              )}

              {activeSection === 'github-hub' && (
                <HubRepoView
                  config={ws.config}
                  entries={ws.projects}
                  exportingZip={sync.exportingZip}
                  onChangeConfig={ws.setConfig}
                  onEditEntryField={ws.handleEditEntryField}
                  onDownloadZip={() => void sync.handleDownloadZip()}
                />
              )}
            </Suspense>
          </main>
        </div>
      </div>

      {/* Global Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        projects={ws.projects}
        envVars={ws.envVars}
        services={ws.services}
        mods={ws.mods}
        runbooks={ws.runbooks}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate}
        onSelectProject={handleSelectProjectAndOpen}
        onCopyText={(label, text) => void ws.handleCopyText(label, text)}
        onSyncAll={() => void sync.handleSyncAll()}
        onAuditAllDeps={() => void sync.handleAuditAllDeps()}
        onOpenLocalScanner={() => handleOpenLocalScanner()}
        onOpenVaultModal={handleOpenVaultModal}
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
