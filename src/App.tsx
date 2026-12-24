import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Bell,
  FolderGit2,
  Gamepad2,
  GitBranch,
  Kanban,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Moon,
  Package,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Sun,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
import { DependenciesView } from './components/DependenciesView';
import { EnvVaultView } from './components/EnvVaultView';
import { HubRepoView } from './components/HubRepoView';
import { LocalScanModal } from './components/LocalScanModal';
import { ModsView } from './components/ModsView';
import { OpsToolsView } from './components/OpsToolsView';
import { OverviewView } from './components/OverviewView';
import { ProjectsView } from './components/ProjectsView';
import { ReleaseBoardView } from './components/ReleaseBoardView';
import { RunbooksView } from './components/RunbooksView';
import { ServicesView } from './components/ServicesView';
import { VaultBackupModal } from './components/VaultBackupModal';
import { WatchlistView } from './components/WatchlistView';
import {
  DEFAULT_HUB_CONFIG,
  SEED_ENV_VARS,
  SEED_MODPACKS,
  SEED_MODS,
  SEED_REPOS,
  SEED_RUNBOOKS,
  SEED_SERVICES,
  SEED_WATCHLIST,
} from './data/seedRepos';
import {
  fetchAuthStatus,
  fetchServerState,
  logoutSession,
  saveServerState,
  setSessionToken,
  setUnauthorizedHandler,
} from './lib/apiClient';
import {
  auditDependenciesAgainstNpm,
  auditVulnerabilitiesOsv,
  computeModStatus,
  computeProjectHealth,
  detectPortConflicts,
  fetchNpmLatestVersion,
  mergeParsedEnvVars,
  parseEnvFileContent,
  parsePackageJsonDeps,
} from './lib/audit';
import {
  fetchGitHubFileText,
  fetchGitHubRepoBundle,
  fetchUserPublicRepos,
  parseGitHubRepo,
  pullGitHubUpdates,
} from './lib/github';
import type { LocalScanResult } from './lib/localScanner';
import { generateRepositoryFiles } from './lib/repoGenerator';
import type {
  ActiveSection,
  DependencyCheck,
  DomainScanReport,
  EnvScope,
  EnvVarEntry,
  HubRepoConfig,
  ItemCategory,
  ModItem,
  Modpack,
  RepoEntry,
  RunbookCommand,
  ServiceEntry,
  WatchItem,
} from './types';

const STORAGE_PROJECTS_KEY = 'monority_hub_projects_v8';
const STORAGE_MODS_KEY = 'monority_hub_mods_v1';
const STORAGE_MODPACKS_KEY = 'monority_hub_modpacks_v1';
const STORAGE_ENV_KEY = 'monority_hub_env_v1';
const STORAGE_SERVICES_KEY = 'monority_hub_services_v1';
const STORAGE_RUNBOOKS_KEY = 'monority_hub_runbooks_v1';
const STORAGE_WATCH_KEY = 'monority_hub_watchlist_v1';
const STORAGE_CFG_KEY = 'monority_hub_cfg_v8';
const STORAGE_SCANS_KEY = 'monority_hub_domain_scans_v1';
const THEME_STORAGE_KEY = 'depothub_theme_v1';

const LEGACY_STORAGE_KEYS = [
  STORAGE_PROJECTS_KEY,
  STORAGE_MODS_KEY,
  STORAGE_MODPACKS_KEY,
  STORAGE_ENV_KEY,
  STORAGE_SERVICES_KEY,
  STORAGE_RUNBOOKS_KEY,
  STORAGE_WATCH_KEY,
  STORAGE_CFG_KEY,
  STORAGE_SCANS_KEY,
];

function clearLegacyBrowserStorage(): void {
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

interface FeedbackState {
  tone: 'neutral' | 'success' | 'warning' | 'error';
  message: string;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'projet'
  );
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const SECTION_LABELS: Record<ActiveSection, string> = {
  overview: 'Check-up & Vue',
  projects: 'Projets & Dépôts',
  releases: 'Releases (Kanban)',
  dependencies: 'Dépendances & CVE',
  env: 'Coffre .env',
  services: 'Services & Domaines',
  mods: 'Mods & Modpacks',
  runbooks: 'Runbooks',
  tools: 'Outils Ops',
  watchlist: 'Veille & Rappels',
  'github-hub': 'Export Hub GitHub',
};

export function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [activeSection, setActiveSection] = useState<ActiveSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [projects, setProjects] = useState<RepoEntry[]>(() => {
    const saved = readJsonStorage<RepoEntry[]>(STORAGE_PROJECTS_KEY, SEED_REPOS);
    return Array.isArray(saved) && saved.length > 0 ? saved : SEED_REPOS;
  });
  const [mods, setMods] = useState<ModItem[]>(() =>
    readJsonStorage<ModItem[]>(STORAGE_MODS_KEY, SEED_MODS)
  );
  const [modpacks, setModpacks] = useState<Modpack[]>(() =>
    readJsonStorage<Modpack[]>(STORAGE_MODPACKS_KEY, SEED_MODPACKS)
  );
  const [envVars, setEnvVars] = useState<EnvVarEntry[]>(() =>
    readJsonStorage<EnvVarEntry[]>(STORAGE_ENV_KEY, SEED_ENV_VARS)
  );
  const [services, setServices] = useState<ServiceEntry[]>(() =>
    readJsonStorage<ServiceEntry[]>(STORAGE_SERVICES_KEY, SEED_SERVICES)
  );
  const [runbooks, setRunbooks] = useState<RunbookCommand[]>(() =>
    readJsonStorage<RunbookCommand[]>(STORAGE_RUNBOOKS_KEY, SEED_RUNBOOKS)
  );
  const [watchlist, setWatchlist] = useState<WatchItem[]>(() =>
    readJsonStorage<WatchItem[]>(STORAGE_WATCH_KEY, SEED_WATCHLIST)
  );
  const [config, setConfig] = useState<HubRepoConfig>(() => ({
    ...DEFAULT_HUB_CONFIG,
    ...readJsonStorage<Partial<HubRepoConfig>>(STORAGE_CFG_KEY, {}),
  }));
  const [domainScans, setDomainScans] = useState<Record<string, DomainScanReport>>(() =>
    readJsonStorage<Record<string, DomainScanReport>>(STORAGE_SCANS_KEY, {})
  );

  // Multi-device server auth & sync state
  const [authLoading, setAuthLoading] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(false);
  const [authEnvOverride, setAuthEnvOverride] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [serverHydrated, setServerHydrated] = useState(false);
  const [refreshingServer, setRefreshingServer] = useState(false);
  const skipNextSaveRef = useRef(false);
  const hasLocalMigrationData = useMemo(() => {
    try {
      return Boolean(
        localStorage.getItem(STORAGE_PROJECTS_KEY) ||
          localStorage.getItem(STORAGE_ENV_KEY) ||
          localStorage.getItem(STORAGE_SERVICES_KEY)
      );
    } catch {
      return false;
    }
  }, []);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => projects[0]?.id ?? null
  );
  const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set());
  const [auditingIds, setAuditingIds] = useState<Set<string>>(new Set());
  const [syncingAll, setSyncingAll] = useState(false);
  const [auditingAllDeps, setAuditingAllDeps] = useState(false);
  const [scanningAccount, setScanningAccount] = useState(false);
  const [addingRepo, setAddingRepo] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Modals & Palette
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerDefaultProjectId, setScannerDefaultProjectId] = useState<string | null>(null);
  const [vaultModalOpen, setVaultModalOpen] = useState(false);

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

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const applyServerSnapshot = useCallback((parsed: Record<string, unknown>) => {
    skipNextSaveRef.current = true;
    if (Array.isArray(parsed.projects)) {
      const nextProjects = parsed.projects as RepoEntry[];
      setProjects(nextProjects);
      setSelectedProjectId((prev) =>
        prev && nextProjects.some((p) => p.id === prev) ? prev : (nextProjects[0]?.id ?? null)
      );
    }
    if (Array.isArray(parsed.mods)) setMods(parsed.mods as ModItem[]);
    if (Array.isArray(parsed.modpacks)) setModpacks(parsed.modpacks as Modpack[]);
    if (Array.isArray(parsed.envVars)) setEnvVars(parsed.envVars as EnvVarEntry[]);
    if (Array.isArray(parsed.services)) setServices(parsed.services as ServiceEntry[]);
    if (Array.isArray(parsed.runbooks)) setRunbooks(parsed.runbooks as RunbookCommand[]);
    if (Array.isArray(parsed.watchlist)) setWatchlist(parsed.watchlist as WatchItem[]);
    if (parsed.config && typeof parsed.config === 'object') {
      setConfig((prev) => ({ ...prev, ...(parsed.config as Partial<HubRepoConfig>) }));
    }
    if (parsed.domainScans && typeof parsed.domainScans === 'object') {
      setDomainScans(parsed.domainScans as Record<string, DomainScanReport>);
    }
  }, []);

  const hydrateFromServer = useCallback(
    async (notify = false) => {
      setRefreshingServer(true);
      const res = await fetchServerState();
      setRefreshingServer(false);
      if (res.error) {
        if (notify) {
          setFeedback({ tone: 'warning', message: res.error });
        }
        return false;
      }
      if (res.data?.state && typeof res.data.state === 'object') {
        applyServerSnapshot(res.data.state);
        setServerHydrated(true);
        if (notify) {
          setFeedback({ tone: 'success', message: 'Données synchronisées depuis le serveur.' });
        }
        return true;
      }
      // First session on empty server store: push initial snapshot on next effect
      skipNextSaveRef.current = false;
      setServerHydrated(true);
      return true;
    },
    [applyServerSnapshot]
  );

  // Check server auth status on mount & handle 401 expiry
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setServerHydrated(false);
      setAuthenticated(false);
      setEnvVars([]);
      setFeedback({ tone: 'warning', message: 'Session expirée — saisis ton mot de passe maître.' });
    });

    let active = true;
    void fetchAuthStatus().then(async (res) => {
      if (!active) return;
      if (res.data) {
        setAuthConfigured(res.data.configured);
        setAuthEnvOverride(res.data.envOverride);
        if (res.data.authenticated) {
          setAuthenticated(true);
          await hydrateFromServer(false);
        }
      }
      if (active) setAuthLoading(false);
    });

    return () => {
      active = false;
      setUnauthorizedHandler(null);
    };
  }, [hydrateFromServer]);

  // Debounced multi-device auto-save to Node.js server
  useEffect(() => {
    if (!authenticated || !serverHydrated) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void saveServerState({
        schemaVersion: 3,
        exportedAt: new Date().toISOString(),
        config,
        projects,
        mods,
        modpacks,
        envVars,
        services,
        runbooks,
        watchlist,
        domainScans,
      });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    authenticated,
    serverHydrated,
    config,
    projects,
    mods,
    modpacks,
    envVars,
    services,
    runbooks,
    watchlist,
    domainScans,
  ]);

  const pinnedProjects = useMemo(() => projects.filter((p) => p.pinned), [projects]);

  const navCounts = useMemo(() => {
    const projectsAlertCount = projects.filter((p) => {
      const s = computeProjectHealth(p, envVars).status;
      return s === 'attention' || s === 'update_available';
    }).length;
    const activeReleasesCount = projects.filter(
      (p) => p.releaseBoard && p.releaseBoard.stage !== 'synced'
    ).length;
    const allDeps = projects.flatMap((p) => p.dependencies ?? []);
    const vulnCount = allDeps.reduce((acc, d) => acc + (d.vulnerabilities?.length ?? 0), 0);
    const outdatedDepsCount = allDeps.filter(
      (d) => d.updateKind === 'major' || d.updateKind === 'minor' || d.updateKind === 'patch'
    ).length;
    const missingEnvCount = envVars.filter((e) => e.required && !e.configured).length;
    const portConflictCount = detectPortConflicts(services).size;
    const modsUpdateCount = mods.filter((m) => computeModStatus(m) === 'update_available').length;
    const openWatchCount = watchlist.filter((w) => !w.done).length;
    return {
      projectsAlertCount,
      activeReleasesCount,
      vulnCount,
      outdatedDepsCount,
      missingEnvCount,
      portConflictCount,
      modsUpdateCount,
      openWatchCount,
    };
  }, [projects, mods, envVars, services, watchlist]);

  const handleNavigate = (section: ActiveSection) => {
    setActiveSection(section);
    setMobileNavOpen(false);
  };

  const handleSelectProjectAndOpen = (projectId: string) => {
    setSelectedProjectId(projectId);
    setActiveSection('projects');
    setMobileNavOpen(false);
  };

  const handleOpenLocalScanner = (projectId?: string) => {
    setScannerDefaultProjectId(projectId ?? selectedProjectId ?? projects[0]?.id ?? null);
    setScannerOpen(true);
  };

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ tone: 'success', message: `Copié : ${label}` });
    } catch {
      setFeedback({ tone: 'warning', message: 'Accès au presse-papiers refusé par le navigateur.' });
    }
  };

  const handleUpdateProject = (id: string, patch: Partial<RepoEntry>) => {
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (selectedProjectId === id) {
        setSelectedProjectId(next[0]?.id ?? null);
      }
      return next;
    });
    setEnvVars((prev) => prev.filter((e) => e.projectId !== id));
    setFeedback({ tone: 'neutral', message: 'Projet retiré du hub.' });
  };

  const syncSingleProject = async (target: RepoEntry): Promise<{ ok: boolean; note?: string }> => {
    let updatedLatest = target.latestVersion;
    let updatedReleaseUrl = target.releaseUrl;
    let updatedPublishedAt = target.publishedAt;
    let updatedPushedAt = target.pushedAt;
    let updatedReleases = target.releases;
    let updatedDoc = target.docMarkdown;
    let updatedLicenseText = target.licenseText;
    let updatedLicenseSpdx = target.licenseSpdx;
    let syncError: string | undefined;

    if (target.repo) {
      const ghRes = await pullGitHubUpdates(target.repo, {
        includeDocsAndLicense: true,
        releaseRepo: target.releaseRepo,
      });

      if (ghRes.data) {
        if (ghRes.data.latestVersion) updatedLatest = ghRes.data.latestVersion;
        if (ghRes.data.releases.length > 0) {
          updatedReleases = ghRes.data.releases;
          updatedReleaseUrl = ghRes.data.releases[0].htmlUrl || updatedReleaseUrl;
          updatedPublishedAt = ghRes.data.releases[0].publishedAt || updatedPublishedAt;
        }
        if (ghRes.data.pushedAt) updatedPushedAt = ghRes.data.pushedAt;
        if (ghRes.data.readmeMarkdown) updatedDoc = ghRes.data.readmeMarkdown;
        if (ghRes.data.licenseText) updatedLicenseText = ghRes.data.licenseText;
        if (ghRes.data.licenseSpdx) updatedLicenseSpdx = ghRes.data.licenseSpdx;
      } else {
        syncError = ghRes.error;
      }
    }

    if (target.npmPackage) {
      const npmLatest = await fetchNpmLatestVersion(target.npmPackage);
      if (npmLatest) {
        const formatted = `v${npmLatest}`;
        if (!updatedLatest || updatedLatest === '—' || syncError) {
          updatedLatest = formatted;
          updatedReleaseUrl = `https://www.npmjs.com/package/${target.npmPackage}`;
          syncError = undefined;
        }
      }
    }

    const now = new Date().toISOString();
    setProjects((prev) =>
      prev.map((p) =>
        p.id === target.id
          ? {
              ...p,
              latestVersion: updatedLatest,
              releaseUrl: updatedReleaseUrl,
              publishedAt: updatedPublishedAt,
              pushedAt: updatedPushedAt,
              releases: updatedReleases,
              docMarkdown: updatedDoc,
              licenseText: updatedLicenseText,
              licenseSpdx: updatedLicenseSpdx,
              lastSyncedAt: now,
              syncError,
            }
          : p
      )
    );

    return syncError ? { ok: false, note: syncError } : { ok: true, note: updatedLatest };
  };

  const handleSyncOne = async (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    setSyncingIds((prev) => new Set(prev).add(id));
    setFeedback(null);

    const res = await syncSingleProject(target);

    setSyncingIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

    setFeedback({
      tone: res.ok ? 'success' : 'warning',
      message: res.ok
        ? `${target.name} synchronisé (${res.note || 'à jour'}).`
        : `${target.name} : ${res.note || 'dépôt privé ou inaccessible publiquement.'}`,
    });
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setFeedback(null);
    let okCount = 0;
    let warnCount = 0;

    for (const project of projects) {
      if (!project.repo && !project.npmPackage) continue;
      setSyncingIds((prev) => new Set(prev).add(project.id));
      const res = await syncSingleProject(project);
      if (res.ok) okCount += 1;
      else warnCount += 1;
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(project.id);
        return next;
      });
    }

    setSyncingAll(false);
    setFeedback({
      tone: warnCount > 0 ? 'warning' : 'success',
      message:
        warnCount > 0
          ? `Synchronisation terminée : ${okCount} OK, ${warnCount} dépôt(s) privé(s) ou sans release publique.`
          : `Tous les dépôts synchronisés (${okCount} vérifiés).`,
    });
  };

  const auditDepsForProject = async (
    project: RepoEntry
  ): Promise<{ ok: boolean; outdated: number; vulns: number; total: number; error?: string }> => {
    let baseDeps = project.dependencies ?? [];
    let detectedVersion: string | undefined;

    if (project.repo) {
      const pkgRes = await fetchGitHubFileText(project.repo, 'package.json');
      if (pkgRes.text) {
        const parsed = parsePackageJsonDeps(pkgRes.text);
        if (!parsed.error) {
          const existingCargo = baseDeps.filter((d) => d.ecosystem === 'crates.io');
          baseDeps = [...parsed.deps, ...existingCargo];
          detectedVersion = parsed.version;
        }
      } else if (baseDeps.length === 0) {
        return {
          ok: false,
          outdated: 0,
          vulns: 0,
          total: 0,
          error:
            pkgRes.error?.includes('privé') || pkgRes.error?.includes('introuvable')
              ? 'Dépôt privé ou sans package.json public — utilise "Scanner un dossier" pour l’auditer localement.'
              : pkgRes.error || 'package.json introuvable.',
        };
      }
    }

    if (baseDeps.length === 0) {
      return { ok: false, outdated: 0, vulns: 0, total: 0, error: 'Aucune dépendance à auditer.' };
    }

    const withNpm = await auditDependenciesAgainstNpm(baseDeps);
    const osvRes = await auditVulnerabilitiesOsv(withNpm);

    const outdated = osvRes.deps.filter(
      (d) => d.updateKind === 'major' || d.updateKind === 'minor' || d.updateKind === 'patch'
    ).length;

    const now = new Date().toISOString();
    setProjects((prev) =>
      prev.map((p) =>
        p.id === project.id
          ? {
              ...p,
              dependencies: osvRes.deps,
              depsCheckedAt: now,
              cveCheckedAt: now,
              installedVersion:
                p.installedVersion || (detectedVersion ? `v${detectedVersion}` : undefined),
            }
          : p
      )
    );

    return { ok: true, outdated, vulns: osvRes.vulnCount, total: osvRes.deps.length };
  };

  const handleAuditDepsOne = async (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    setAuditingIds((prev) => new Set(prev).add(id));
    setFeedback(null);

    const res = await auditDepsForProject(target);

    setAuditingIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

    if (res.ok) {
      setFeedback({
        tone: res.vulns > 0 ? 'error' : res.outdated > 0 ? 'warning' : 'success',
        message: `${target.name} : ${res.total} dépendances auditées · ${res.outdated} MAJ · ${res.vulns} CVE (OSV.dev).`,
      });
    } else {
      setFeedback({ tone: 'warning', message: `${target.name} : ${res.error}` });
    }
  };

  const handleAuditCveOneProject = async (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target?.dependencies || target.dependencies.length === 0) return;
    setAuditingIds((prev) => new Set(prev).add(id));
    const osvRes = await auditVulnerabilitiesOsv(target.dependencies);
    setProjects((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, dependencies: osvRes.deps, cveCheckedAt: new Date().toISOString() }
          : p
      )
    );
    setAuditingIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setFeedback({
      tone: osvRes.error ? 'warning' : osvRes.vulnCount > 0 ? 'error' : 'success',
      message: osvRes.error
        ? osvRes.error
        : `${target.name} : scan OSV.dev terminé (${osvRes.vulnCount} CVE trouvée${osvRes.vulnCount > 1 ? 's' : ''}).`,
    });
  };

  const handleAuditAllDeps = async () => {
    setAuditingAllDeps(true);
    setFeedback(null);
    let auditedProjects = 0;
    let totalOutdated = 0;
    let totalVulns = 0;
    let skipped = 0;

    for (const project of projects) {
      if (!project.repo && (project.dependencies?.length ?? 0) === 0) continue;
      setAuditingIds((prev) => new Set(prev).add(project.id));
      const res = await auditDepsForProject(project);
      if (res.ok) {
        auditedProjects += 1;
        totalOutdated += res.outdated;
        totalVulns += res.vulns;
      } else {
        skipped += 1;
      }
      setAuditingIds((prev) => {
        const next = new Set(prev);
        next.delete(project.id);
        return next;
      });
    }

    setAuditingAllDeps(false);
    setFeedback({
      tone: totalVulns > 0 ? 'error' : totalOutdated > 0 || skipped > 0 ? 'warning' : 'success',
      message: `Audit npm + OSV.dev : ${auditedProjects} projet(s) analysé(s), ${totalOutdated} MAJ, ${totalVulns} CVE${
        skipped > 0
          ? ` (${skipped} dépôt(s) privé(s) à scanner via "Scanner un dossier")`
          : ''
      }.`,
    });
  };

  const handleSaveProjectDeps = (projectId: string, deps: DependencyCheck[]) => {
    const now = new Date().toISOString();
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId ? { ...p, dependencies: deps, depsCheckedAt: now, cveCheckedAt: now } : p
      )
    );
    const outdated = deps.filter(
      (d) => d.updateKind === 'major' || d.updateKind === 'minor' || d.updateKind === 'patch'
    ).length;
    const vulns = deps.reduce((acc, d) => acc + (d.vulnerabilities?.length ?? 0), 0);
    setFeedback({
      tone: vulns > 0 ? 'error' : outdated > 0 ? 'warning' : 'success',
      message: `${deps.length} dépendances auditées · ${outdated} MAJ · ${vulns} CVE.`,
    });
  };

  const handleApplyLocalScan = async (payload: {
    targetProjectId: string | '__new__';
    newProjectName: string;
    result: LocalScanResult;
    importDeps: boolean;
    importEnv: boolean;
    runAuditAfter: boolean;
  }) => {
    const { result, importDeps, importEnv, runAuditAfter } = payload;
    let projectId = payload.targetProjectId;

    if (projectId === '__new__') {
      const id = `${slugify(payload.newProjectName)}-${Date.now().toString(36)}`;
      const entry: RepoEntry = {
        id,
        slug: slugify(payload.newProjectName),
        name: payload.newProjectName,
        category: result.cargoTomlFiles.length > 0 ? 'app' : 'tool',
        repo: '',
        summary: `Projet local importé depuis ${result.rootFolderName}.`,
        localPath: result.rootFolderName,
        installedVersion: result.detectedVersion ? `v${result.detectedVersion}` : undefined,
        latestVersion: result.detectedVersion ? `v${result.detectedVersion}` : '—',
        licenseSpdx: 'LICENSE',
        licenseText: '',
        docPath: 'README.md',
        docMarkdown: `# ${payload.newProjectName}\n\nImporté localement depuis ${result.rootFolderName}.`,
        releases: [],
      };
      setProjects((prev) => [entry, ...prev]);
      projectId = id;
      setSelectedProjectId(id);
    }

    let finalDeps = result.dependencies;
    let vulnCount = 0;
    if (importDeps && finalDeps.length > 0 && runAuditAfter) {
      const withNpm = await auditDependenciesAgainstNpm(finalDeps);
      const osv = await auditVulnerabilitiesOsv(withNpm);
      finalDeps = osv.deps;
      vulnCount = osv.vulnCount;
    }

    if (importDeps && finalDeps.length > 0) {
      const now = new Date().toISOString();
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                dependencies: finalDeps,
                depsCheckedAt: now,
                cveCheckedAt: runAuditAfter ? now : p.cveCheckedAt,
                installedVersion:
                  result.detectedVersion ? `v${result.detectedVersion}` : p.installedVersion,
                localPath: p.localPath || result.rootFolderName,
              }
            : p
        )
      );
    }

    let importedEnvCount = 0;
    if (importEnv && result.envFiles.length > 0) {
      setEnvVars((prev) => {
        let next = prev;
        for (const ef of result.envFiles) {
          importedEnvCount += ef.vars.length;
          next = mergeParsedEnvVars(next, ef.vars, projectId, ef.scope, ef.isTemplate);
        }
        return next;
      });
    }

    setFeedback({
      tone: vulnCount > 0 ? 'error' : 'success',
      message: `Scan local terminé (${result.rootFolderName}) : ${
        importDeps ? `${finalDeps.length} dépendances` : '0 dép.'
      }${runAuditAfter && importDeps ? ` (${vulnCount} CVE)` : ''} · ${
        importEnv ? `${importedEnvCount} var. .env` : '0 .env'
      }.`,
    });
  };

  const handlePullEnvTemplateOne = async (projectId: string) => {
    const project = projects.find((p) => p.id === projectId);
    if (!project?.repo) {
      setFeedback({
        tone: 'warning',
        message: 'Aucun dépôt GitHub associé. Utilise le scanner de dossier local.',
      });
      return;
    }

    const candidates = ['.env.example', '.env.sample', '.env.template'];
    let foundText: string | null = null;
    let foundName = '';

    for (const file of candidates) {
      const res = await fetchGitHubFileText(project.repo, file);
      if (res.text) {
        foundText = res.text;
        foundName = file;
        break;
      }
    }

    if (!foundText) {
      setFeedback({
        tone: 'warning',
        message: `Aucun .env.example public trouvé sur ${project.repo}. Scanne le dossier local du projet.`,
      });
      return;
    }

    const parsed = parseEnvFileContent(foundText);
    if (parsed.length === 0) {
      setFeedback({
        tone: 'warning',
        message: `${foundName} trouvé sur ${project.repo}, mais aucune variable KEY=VALUE détectée.`,
      });
      return;
    }

    setEnvVars((prev) => mergeParsedEnvVars(prev, parsed, projectId, 'local', true));
    setFeedback({
      tone: 'success',
      message: `${parsed.length} clé(s) importée(s) depuis ${project.repo}/${foundName}.`,
    });
  };

  const handleAddGitHubRepo = async (input: string, category: ItemCategory) => {
    const slug = parseGitHubRepo(input);
    if (!slug) {
      setFeedback({
        tone: 'error',
        message: 'Format GitHub invalide. Utilise "utilisateur/depot" ou une URL github.com.',
      });
      return;
    }

    if (projects.some((p) => p.repo.toLowerCase() === slug.toLowerCase())) {
      setFeedback({ tone: 'warning', message: `Le dépôt ${slug} est déjà dans le hub.` });
      return;
    }

    setAddingRepo(true);
    setFeedback(null);
    const res = await fetchGitHubRepoBundle(slug);
    setAddingRepo(false);

    if (res.data) {
      const d = res.data;
      const id = `${slugify(d.name)}-${Date.now().toString(36)}`;
      const entry: RepoEntry = {
        id,
        slug: slugify(d.name),
        name: d.name,
        category,
        repo: d.repoSlug,
        summary: d.description,
        homepage: d.homepage,
        installedVersion: d.latestVersion,
        latestVersion: d.latestVersion,
        releaseUrl: d.releases[0]?.htmlUrl || `https://github.com/${d.repoSlug}/releases`,
        publishedAt: d.releases[0]?.publishedAt,
        pushedAt: d.pushedAt,
        licenseSpdx: d.licenseSpdx || 'MIT',
        licenseText: d.licenseText || `Licence ${d.licenseSpdx || 'MIT'} — ${d.repoSlug}`,
        docPath: 'README.md',
        docMarkdown: d.readmeMarkdown || `# ${d.name}\n\n${d.description}`,
        releases: d.releases,
        lastSyncedAt: new Date().toISOString(),
      };
      setProjects((prev) => [entry, ...prev]);
      setSelectedProjectId(id);
      setFeedback({ tone: 'success', message: `${d.repoSlug} importé depuis GitHub.` });
      return;
    }

    const repoName = slug.split('/')[1] || slug;
    const id = `${slugify(repoName)}-${Date.now().toString(36)}`;
    const entry: RepoEntry = {
      id,
      slug: slugify(repoName),
      name: repoName,
      category,
      repo: slug,
      summary: `Dépôt ${slug} (privé ou local).`,
      latestVersion: '—',
      licenseSpdx: 'LICENSE',
      licenseText: `Propriétaire — ${slug}`,
      docPath: 'README.md',
      docMarkdown: `# ${repoName}\n\nDépôt privé suivi localement.`,
      releases: [],
      syncError: res.error,
    };
    setProjects((prev) => [entry, ...prev]);
    setSelectedProjectId(id);
    setFeedback({
      tone: 'warning',
      message: `${slug} ajouté en mode privé/local (${res.error || 'inaccessible publiquement'}).`,
    });
  };

  const handleAddManualProject = (payload: {
    name: string;
    category: ItemCategory;
    summary: string;
    installedVersion: string;
    latestVersion: string;
    homepage: string;
    localPath: string;
  }) => {
    const id = `${slugify(payload.name)}-${Date.now().toString(36)}`;
    const entry: RepoEntry = {
      id,
      slug: slugify(payload.name),
      name: payload.name,
      category: payload.category,
      repo: '',
      summary: payload.summary,
      homepage: payload.homepage || undefined,
      localPath: payload.localPath || undefined,
      installedVersion: payload.installedVersion || undefined,
      latestVersion: payload.latestVersion || '—',
      licenseSpdx: 'LICENSE',
      licenseText: '',
      docPath: 'README.md',
      docMarkdown: `# ${payload.name}\n\n${payload.summary}`,
      releases: [],
    };
    setProjects((prev) => [entry, ...prev]);
    setSelectedProjectId(id);
    setFeedback({ tone: 'success', message: `Projet local "${payload.name}" ajouté.` });
  };

  const handleScanAccount = async () => {
    setScanningAccount(true);
    setFeedback(null);
    const res = await fetchUserPublicRepos(config.owner || 'monority');
    setScanningAccount(false);

    if (res.error || !res.repos) {
      setFeedback({
        tone: 'error',
        message: res.error || `Impossible de scanner @${config.owner}.`,
      });
      return;
    }

    const existingSlugs = new Set(projects.map((p) => p.repo.toLowerCase()));
    const newOnes = res.repos.filter(
      (r) =>
        !existingSlugs.has(r.fullName.toLowerCase()) &&
        !r.name.endsWith('-releases') &&
        r.name !== config.repoName
    );

    if (newOnes.length === 0) {
      setFeedback({
        tone: 'neutral',
        message: `Tous les dépôts publics de @${config.owner} sont déjà dans le hub.`,
      });
      return;
    }

    const created: RepoEntry[] = newOnes.map((r) => ({
      id: `${slugify(r.name)}-${Date.now().toString(36)}`,
      slug: slugify(r.name),
      name: r.name,
      category: 'app',
      repo: r.fullName,
      summary: r.description,
      homepage: r.homepage,
      latestVersion: '—',
      pushedAt: r.pushedAt,
      licenseSpdx: r.licenseSpdx,
      licenseText: `Licence ${r.licenseSpdx} — ${r.fullName}`,
      docPath: 'README.md',
      docMarkdown: `# ${r.name}\n\n${r.description}`,
      releases: [],
    }));

    setProjects((prev) => [...created, ...prev]);
    setFeedback({
      tone: 'success',
      message: `${created.length} nouveau(x) dépôt(s) public(s) importé(s) depuis @${config.owner}.`,
    });
  };

  // Services CRUD
  const handleAddService = (svc: Omit<ServiceEntry, 'id'>) => {
    const id = `svc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setServices((prev) => [{ ...svc, id }, ...prev]);
  };
  const handleUpdateService = (id: string, patch: Partial<ServiceEntry>) => {
    setServices((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };
  const handleDeleteService = (id: string) => {
    setServices((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSaveDomainScan = (report: DomainScanReport) => {
    setDomainScans((prev) => ({ ...prev, [report.domain]: report }));
  };

  const handleInjectEnvSecret = (payload: {
    projectId: string;
    key: string;
    value: string;
    scope: EnvScope;
  }) => {
    const cleanKey = payload.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!cleanKey) return;
    const now = new Date().toISOString();
    setEnvVars((prev) => {
      const idx = prev.findIndex(
        (e) =>
          e.projectId === payload.projectId &&
          e.key === cleanKey &&
          e.scope === payload.scope
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          value: payload.value,
          configured: true,
          isSecret: true,
          updatedAt: now,
        };
        return next;
      }
      return [
        {
          id: `env-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          projectId: payload.projectId,
          key: cleanKey,
          scope: payload.scope,
          required: true,
          configured: true,
          isSecret: true,
          value: payload.value,
          note: 'Généré via Outils Ops',
          updatedAt: now,
        },
        ...prev,
      ];
    });
    const projName = projects.find((p) => p.id === payload.projectId)?.name || 'le projet';
    setFeedback({
      tone: 'success',
      message: `${cleanKey} injecté dans le coffre .env (${payload.scope}) de ${projName}.`,
    });
  };

  // Mods & Modpacks CRUD
  const handleAddMod = (mod: Omit<ModItem, 'id'>) => {
    const id = `mod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setMods((prev) => [{ ...mod, id }, ...prev]);
    setFeedback({ tone: 'success', message: `Mod "${mod.name}" ajouté.` });
  };
  const handleUpdateMod = (id: string, patch: Partial<ModItem>) => {
    setMods((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };
  const handleDeleteMod = (id: string) => {
    setMods((prev) => prev.filter((m) => m.id !== id));
  };
  const handleAddModpack = (pack: Omit<Modpack, 'id'>) => {
    const id = `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setModpacks((prev) => [{ ...pack, id }, ...prev]);
  };
  const handleDeleteModpack = (id: string) => {
    setModpacks((prev) => prev.filter((p) => p.id !== id));
    setMods((prev) => prev.map((m) => (m.modpackId === id ? { ...m, modpackId: undefined } : m)));
  };

  // Runbooks CRUD
  const handleAddRunbook = (rb: Omit<RunbookCommand, 'id'>) => {
    const id = `rb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setRunbooks((prev) => [{ ...rb, id }, ...prev]);
  };
  const handleUpdateRunbook = (id: string, patch: Partial<RunbookCommand>) => {
    setRunbooks((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };
  const handleDeleteRunbook = (id: string) => {
    setRunbooks((prev) => prev.filter((r) => r.id !== id));
  };

  // Watchlist CRUD
  const handleAddWatch = (item: Omit<WatchItem, 'id'>) => {
    const id = `watch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setWatchlist((prev) => [{ ...item, id }, ...prev]);
  };
  const handleToggleWatch = (id: string) => {
    setWatchlist((prev) => prev.map((w) => (w.id === id ? { ...w, done: !w.done } : w)));
  };
  const handleDeleteWatch = (id: string) => {
    setWatchlist((prev) => prev.filter((w) => w.id !== id));
  };

  // Hub Generator
  const handleEditEntryField = (
    appId: string,
    field: 'docMarkdown' | 'licenseText',
    content: string
  ) => {
    setProjects((prev) => prev.map((p) => (p.id === appId ? { ...p, [field]: content } : p)));
  };

  const handleDownloadZip = async () => {
    setExportingZip(true);
    try {
      const files = generateRepositoryFiles(config, projects);
      const zip = new JSZip();
      for (const file of files) {
        zip.file(file.path, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${config.repoName || 'monority-hub'}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setFeedback({
        tone: 'success',
        message: `Archive ${config.repoName || 'monority-hub'}.zip générée (${files.length} fichiers).`,
      });
    } catch {
      setFeedback({ tone: 'error', message: 'Impossible de générer l’archive .zip.' });
    } finally {
      setExportingZip(false);
    }
  };

  // Vault / Backup handlers
  const getFullSnapshot = () => ({
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    config,
    projects,
    mods,
    modpacks,
    envVars,
    services,
    runbooks,
    watchlist,
    domainScans,
  });

  const handleExportSanitizedJson = () => {
    const safeEnv = envVars.map((e) =>
      e.isSecret ? { ...e, value: '', configured: e.configured } : e
    );
    const payload = {
      ...getFullSnapshot(),
      envVars: safeEnv,
      note: 'Les valeurs des variables .env secrètes ont été exclues.',
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monority-hub-sanitized-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleRestoreSnapshot = (parsed: Record<string, unknown>, sourceLabel: string) => {
    if (Array.isArray(parsed.projects)) setProjects(parsed.projects as RepoEntry[]);
    if (Array.isArray(parsed.mods)) setMods(parsed.mods as ModItem[]);
    if (Array.isArray(parsed.modpacks)) setModpacks(parsed.modpacks as Modpack[]);
    if (Array.isArray(parsed.envVars)) setEnvVars(parsed.envVars as EnvVarEntry[]);
    if (Array.isArray(parsed.services)) setServices(parsed.services as ServiceEntry[]);
    if (Array.isArray(parsed.runbooks)) setRunbooks(parsed.runbooks as RunbookCommand[]);
    if (Array.isArray(parsed.watchlist)) setWatchlist(parsed.watchlist as WatchItem[]);
    if (parsed.config && typeof parsed.config === 'object') {
      setConfig((prev) => ({ ...prev, ...(parsed.config as Partial<HubRepoConfig>) }));
    }
    if (parsed.domainScans && typeof parsed.domainScans === 'object') {
      setDomainScans(parsed.domainScans as Record<string, DomainScanReport>);
    }
    setFeedback({ tone: 'success', message: `Sauvegarde "${sourceLabel}" restaurée avec succès.` });
  };

  const handleResetDefaults = () => {
    setProjects(SEED_REPOS);
    setMods(SEED_MODS);
    setModpacks(SEED_MODPACKS);
    setEnvVars(SEED_ENV_VARS);
    setServices(SEED_SERVICES);
    setRunbooks(SEED_RUNBOOKS);
    setWatchlist(SEED_WATCHLIST);
    setConfig(DEFAULT_HUB_CONFIG);
    setDomainScans({});
    setSelectedProjectId(SEED_REPOS[0]?.id ?? null);
    setFeedback({ tone: 'neutral', message: 'Données initiales Monority restaurées.' });
  };

  const handleAuthenticated = async (token: string, migrated: boolean) => {
    setSessionToken(token);
    setAuthConfigured(true);
    setAuthenticated(true);
    clearLegacyBrowserStorage();
    if (migrated) {
      skipNextSaveRef.current = true;
      setServerHydrated(true);
      setFeedback({
        tone: 'success',
        message: 'Mot de passe configuré et données locales migrées vers le serveur.',
      });
    } else {
      await hydrateFromServer(false);
    }
  };

  const handleLockSession = async () => {
    await logoutSession();
    setServerHydrated(false);
    setAuthenticated(false);
    setEnvVars([]);
    setDomainScans({});
    setFeedback(null);
  };

  const navItems: Array<{
    id: ActiveSection;
    label: string;
    group: 'pilotage' | 'outils';
    icon: typeof LayoutDashboard;
    count?: number;
    tone?: 'danger' | 'warn' | 'muted';
  }> = [
    { id: 'overview', label: 'Check-up & Vue', group: 'pilotage', icon: LayoutDashboard },
    {
      id: 'projects',
      label: 'Projets & Dépôts',
      group: 'pilotage',
      icon: FolderGit2,
      count: projects.length,
      tone: navCounts.projectsAlertCount > 0 ? 'warn' : 'muted',
    },
    {
      id: 'releases',
      label: 'Releases (Kanban)',
      group: 'pilotage',
      icon: Kanban,
      count: navCounts.activeReleasesCount,
      tone: 'muted',
    },
    {
      id: 'dependencies',
      label: 'Dépendances & CVE',
      group: 'pilotage',
      icon: Package,
      count: navCounts.vulnCount > 0 ? navCounts.vulnCount : navCounts.outdatedDepsCount,
      tone: navCounts.vulnCount > 0 ? 'danger' : navCounts.outdatedDepsCount > 0 ? 'warn' : 'muted',
    },
    {
      id: 'services',
      label: 'Services & Domaines',
      group: 'pilotage',
      icon: Server,
      count: services.length,
      tone: navCounts.portConflictCount > 0 ? 'danger' : 'muted',
    },
    {
      id: 'mods',
      label: 'Mods & Modpacks',
      group: 'pilotage',
      icon: Gamepad2,
      count: mods.length,
      tone: navCounts.modsUpdateCount > 0 ? 'warn' : 'muted',
    },
    {
      id: 'env',
      label: 'Coffre .env',
      group: 'outils',
      icon: KeyRound,
      count: navCounts.missingEnvCount,
      tone: navCounts.missingEnvCount > 0 ? 'danger' : 'muted',
    },
    {
      id: 'runbooks',
      label: 'Runbooks',
      group: 'outils',
      icon: Terminal,
      count: runbooks.length,
      tone: 'muted',
    },
    {
      id: 'tools',
      label: 'Outils Ops',
      group: 'outils',
      icon: Wrench,
    },
    {
      id: 'watchlist',
      label: 'Veille & Rappels',
      group: 'outils',
      icon: Bell,
      count: navCounts.openWatchCount,
      tone: 'muted',
    },
    {
      id: 'github-hub',
      label: 'Export Hub GitHub',
      group: 'outils',
      icon: GitBranch,
    },
  ];

  const renderSidebarNav = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-200 px-4 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="flex items-center gap-2.5 text-left"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
            M
          </span>
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold leading-tight text-zinc-900 dark:text-zinc-100">
              Monority Hub
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Poste central · @{config.owner}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 lg:hidden dark:text-zinc-400 dark:hover:bg-zinc-800"
          aria-label="Fermer le menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {/* Pinned favorites */}
        {pinnedProjects.length > 0 && (
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
              Favoris épinglés
            </p>
            <div className="space-y-0.5">
              {pinnedProjects.map((p) => {
                const isSelected = activeSection === 'projects' && selectedProjectId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProjectAndOpen(p.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-zinc-100 font-medium text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 hover:bg-zinc-100/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/50 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Pin className="h-3 w-3 shrink-0 text-zinc-400" />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {p.latestVersion || '—'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(['pilotage', 'outils'] as const).map((group) => (
          <div key={group}>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
              {group === 'pilotage' ? 'Pilotage' : 'Outils & Export'}
            </p>
            <div className="space-y-0.5">
              {navItems
                .filter((item) => item.group === group)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${
                        active
                          ? 'bg-zinc-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900'
                          : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800/70'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            active
                              ? 'text-zinc-300 dark:text-zinc-600'
                              : item.tone === 'danger'
                                ? 'font-semibold text-rose-600 dark:text-rose-400'
                                : item.tone === 'warn'
                                  ? 'font-semibold text-amber-600 dark:text-amber-400'
                                  : 'text-zinc-400 dark:text-zinc-500'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="truncate">Sync multi-appareils</span>
          <button
            type="button"
            onClick={handleResetDefaults}
            title="Réinitialiser les données Monority par défaut"
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthGate
        configured={authConfigured}
        envOverride={authEnvOverride}
        hasLocalMigrationData={hasLocalMigrationData}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        onAuthenticated={(token, migrated) => void handleAuthenticated(token, migrated)}
        getMigrationSnapshot={getFullSnapshot}
      />
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Mobile drawer overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-white dark:bg-zinc-900">
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      <div className="flex min-h-screen">
        {/* Desktop fixed sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-zinc-200 bg-white lg:sticky lg:top-0 lg:block lg:h-screen dark:border-zinc-800 dark:bg-zinc-900/70">
          {renderSidebarNav()}
        </aside>

        {/* Main workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-zinc-200 bg-white/95 px-4 backdrop-blur sm:px-6 dark:border-zinc-800 dark:bg-zinc-950/90">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 lg:hidden dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                aria-label="Ouvrir le menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 items-center gap-1.5 text-sm">
                <span className="hidden text-zinc-400 sm:inline dark:text-zinc-500">
                  Monority Hub
                </span>
                <span className="hidden text-zinc-300 sm:inline dark:text-zinc-700">/</span>
                <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                  {SECTION_LABELS[activeSection]}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Rechercher…</span>
                <kbd className="hidden rounded border border-zinc-200 bg-white px-1 py-0.5 font-mono text-[10px] text-zinc-500 sm:inline dark:border-zinc-700 dark:bg-zinc-950">
                  Ctrl+K
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => void hydrateFromServer(true)}
                disabled={refreshingServer}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                title="Recharger les données depuis le serveur"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingServer ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">Actualiser</span>
              </button>

              <button
                type="button"
                onClick={() => setVaultModalOpen(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sauvegarde</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                title={darkMode ? 'Passer en mode clair' : 'Passer en mode sombre'}
                aria-label={darkMode ? 'Passer en mode clair' : 'Passer en mode sombre'}
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => void handleLockSession()}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                title="Verrouiller la session"
                aria-label="Verrouiller la session"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Inline feedback bar */}
          {feedback && (
            <div
              className={`border-b px-4 py-2.5 text-xs sm:px-6 ${
                feedback.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                  : feedback.tone === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                    : feedback.tone === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
                <span>{feedback.message}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
                  aria-label="Fermer le message"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Active view content */}
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
            {activeSection === 'overview' && (
              <OverviewView
                projects={projects}
                mods={mods}
                envVars={envVars}
                services={services}
                runbooks={runbooks}
                watchlist={watchlist}
                syncingAll={syncingAll}
                auditingAllDeps={auditingAllDeps}
                onSyncAll={() => void handleSyncAll()}
                onAuditAllDeps={() => void handleAuditAllDeps()}
                onOpenLocalScanner={() => handleOpenLocalScanner()}
                onNavigate={handleNavigate}
                onSelectProject={handleSelectProjectAndOpen}
              />
            )}

            {activeSection === 'projects' && (
              <ProjectsView
                projects={projects}
                envVars={envVars}
                owner={config.owner}
                selectedProjectId={selectedProjectId}
                syncingIds={syncingIds}
                auditingIds={auditingIds}
                scanningAccount={scanningAccount}
                addingRepo={addingRepo}
                onSelectProject={setSelectedProjectId}
                onAddGitHubRepo={handleAddGitHubRepo}
                onAddManualProject={handleAddManualProject}
                onUpdateProject={handleUpdateProject}
                onDeleteProject={handleDeleteProject}
                onSyncOne={(id) => void handleSyncOne(id)}
                onAuditDepsOne={(id) => void handleAuditDepsOne(id)}
                onPullEnvTemplateOne={(id) => void handlePullEnvTemplateOne(id)}
                onScanAccount={() => void handleScanAccount()}
                onOpenLocalScanner={handleOpenLocalScanner}
                onNavigate={handleNavigate}
              />
            )}

            {activeSection === 'releases' && (
              <ReleaseBoardView
                projects={projects}
                onUpdateProject={handleUpdateProject}
                onSelectProject={handleSelectProjectAndOpen}
              />
            )}

            {activeSection === 'dependencies' && (
              <DependenciesView
                projects={projects}
                auditingIds={auditingIds}
                auditingAll={auditingAllDeps}
                onAuditOneProject={(id) => void handleAuditDepsOne(id)}
                onAuditAllProjects={() => void handleAuditAllDeps()}
                onAuditCveOneProject={(id) => void handleAuditCveOneProject(id)}
                onSaveProjectDeps={handleSaveProjectDeps}
                onOpenLocalScanner={handleOpenLocalScanner}
              />
            )}

            {activeSection === 'env' && (
              <EnvVaultView
                projects={projects}
                envVars={envVars}
                onSetEnvVars={setEnvVars}
                onPullEnvFromGitHub={(id) => void handlePullEnvTemplateOne(id)}
                onOpenLocalScanner={handleOpenLocalScanner}
              />
            )}

            {activeSection === 'services' && (
              <ServicesView
                services={services}
                projects={projects}
                domainScans={domainScans}
                onAddService={handleAddService}
                onUpdateService={handleUpdateService}
                onDeleteService={handleDeleteService}
                onSaveDomainScan={handleSaveDomainScan}
              />
            )}

            {activeSection === 'mods' && (
              <ModsView
                mods={mods}
                modpacks={modpacks}
                onAddMod={handleAddMod}
                onUpdateMod={handleUpdateMod}
                onDeleteMod={handleDeleteMod}
                onAddModpack={handleAddModpack}
                onDeleteModpack={handleDeleteModpack}
              />
            )}

            {activeSection === 'runbooks' && (
              <RunbooksView
                runbooks={runbooks}
                projects={projects}
                onAdd={handleAddRunbook}
                onUpdate={handleUpdateRunbook}
                onDelete={handleDeleteRunbook}
              />
            )}

            {activeSection === 'tools' && (
              <OpsToolsView
                projects={projects}
                services={services}
                onInjectEnvSecret={handleInjectEnvSecret}
              />
            )}

            {activeSection === 'watchlist' && (
              <WatchlistView
                items={watchlist}
                projects={projects}
                onAdd={handleAddWatch}
                onToggle={handleToggleWatch}
                onDelete={handleDeleteWatch}
              />
            )}

            {activeSection === 'github-hub' && (
              <HubRepoView
                config={config}
                entries={projects}
                exportingZip={exportingZip}
                onChangeConfig={setConfig}
                onEditEntryField={handleEditEntryField}
                onDownloadZip={() => void handleDownloadZip()}
              />
            )}
          </main>
        </div>
      </div>

      {/* Global Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        projects={projects}
        envVars={envVars}
        services={services}
        mods={mods}
        runbooks={runbooks}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate}
        onSelectProject={handleSelectProjectAndOpen}
        onCopyText={(label, text) => void handleCopyText(label, text)}
        onSyncAll={() => void handleSyncAll()}
        onAuditAllDeps={() => void handleAuditAllDeps()}
        onOpenLocalScanner={() => handleOpenLocalScanner()}
        onOpenVaultModal={() => setVaultModalOpen(true)}
      />

      {/* Local Folder Scanner Modal */}
      <LocalScanModal
        open={scannerOpen}
        projects={projects}
        defaultProjectId={scannerDefaultProjectId}
        onClose={() => setScannerOpen(false)}
        onApplyScan={handleApplyLocalScan}
      />

      {/* Encrypted Vault Backup Modal */}
      <VaultBackupModal
        open={vaultModalOpen}
        onClose={() => setVaultModalOpen(false)}
        getFullSnapshot={getFullSnapshot}
        onExportSanitizedJson={handleExportSanitizedJson}
        onRestoreSnapshot={handleRestoreSnapshot}
      />
    </div>
  );
}

export default App;
