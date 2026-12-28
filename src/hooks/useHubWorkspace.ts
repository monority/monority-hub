import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_HUB_CONFIG,
  SEED_ENV_VARS,
  SEED_MODPACKS,
  SEED_MODS,
  SEED_REPOS,
  SEED_RUNBOOKS,
  SEED_SERVICES,
  SEED_WATCHLIST,
} from '../data/seedRepos';
import {
  fetchAuthStatus,
  fetchServerState,
  logoutSession,
  saveServerState,
  setSessionToken,
  setUnauthorizedHandler,
} from '../lib/apiClient';
import {
  compareProjectLocalVsGitHub,
  computeModStatus,
  computeProjectHealth,
  detectPortConflicts,
} from '../lib/audit';
import { createUniqueId } from '../lib/id';
import type {
  DomainScanReport,
  EnvScope,
  EnvVarEntry,
  HubRepoConfig,
  ModItem,
  Modpack,
  RepoEntry,
  RunbookCommand,
  ServiceEntry,
  WatchItem,
} from '../types';

export interface FeedbackState {
  tone: 'neutral' | 'success' | 'warning' | 'error';
  message: string;
}

const STORAGE_PROJECTS_KEY = 'monority_hub_projects_v8';
const STORAGE_MODS_KEY = 'monority_hub_mods_v1';
const STORAGE_MODPACKS_KEY = 'monority_hub_modpacks_v1';
const STORAGE_ENV_KEY = 'monority_hub_env_v1';
const STORAGE_SERVICES_KEY = 'monority_hub_services_v1';
const STORAGE_RUNBOOKS_KEY = 'monority_hub_runbooks_v1';
const STORAGE_WATCH_KEY = 'monority_hub_watchlist_v1';
const STORAGE_CFG_KEY = 'monority_hub_cfg_v8';
const STORAGE_SCANS_KEY = 'monority_hub_domain_scans_v1';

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

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function useHubWorkspace() {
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

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => projects[0]?.id ?? null
  );
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Server auth & multi-device hydration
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

  // Debounced auto-save to server (AES-256-GCM encrypted at rest on disk)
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
    const pcDriftCount = projects.filter((p) => {
      const cmp = compareProjectLocalVsGitHub(p, envVars);
      return cmp.status === 'pc_behind' || cmp.status === 'pc_ahead';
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
      pcDriftCount,
      activeReleasesCount,
      vulnCount,
      outdatedDepsCount,
      missingEnvCount,
      portConflictCount,
      modsUpdateCount,
      openWatchCount,
    };
  }, [projects, mods, envVars, services, watchlist]);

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

  const handleMergeProjects = (localSourceId: string, githubTargetId: string) => {
    if (localSourceId === githubTargetId) return;
    const localProj = projects.find((p) => p.id === localSourceId);
    const targetProj = projects.find((p) => p.id === githubTargetId);
    if (!localProj || !targetProj) return;

    setProjects((prev) =>
      prev
        .filter((p) => p.id !== localSourceId)
        .map((p) => {
          if (p.id !== githubTargetId) return p;
          const mergedDeps =
            (localProj.dependencies?.length ?? 0) > 0
              ? localProj.dependencies
              : p.dependencies;
          return {
            ...p,
            localPath: localProj.localPath || p.localPath,
            localScannedAt: localProj.localScannedAt || p.localScannedAt,
            localDepsCount: localProj.localDepsCount ?? p.localDepsCount,
            gitBranch: localProj.gitBranch || p.gitBranch,
            installedVersion: localProj.installedVersion || p.installedVersion,
            dependencies: mergedDeps,
            depsCheckedAt: localProj.depsCheckedAt || p.depsCheckedAt,
            cveCheckedAt: localProj.cveCheckedAt || p.cveCheckedAt,
            repo: p.repo || localProj.repo,
          };
        })
    );

    // Re-point .env entries from localSourceId to githubTargetId (deduping by scope+key)
    setEnvVars((prev) => {
      const existingKeys = new Set(
        prev
          .filter((e) => e.projectId === githubTargetId)
          .map((e) => `${e.scope}:${e.key}`)
      );
      const next: EnvVarEntry[] = [];
      for (const entry of prev) {
        if (entry.projectId !== localSourceId) {
          next.push(entry);
          continue;
        }
        const sig = `${entry.scope}:${entry.key}`;
        if (existingKeys.has(sig)) {
          // If the local duplicate has a configured value and target didn't, prefer local value
          const targetIdx = next.findIndex(
            (e) =>
              e.projectId === githubTargetId &&
              e.scope === entry.scope &&
              e.key === entry.key
          );
          if (targetIdx >= 0 && !next[targetIdx].configured && entry.configured) {
            next[targetIdx] = {
              ...next[targetIdx],
              value: entry.value,
              configured: true,
              updatedAt: entry.updatedAt,
            };
          }
          continue;
        }
        existingKeys.add(sig);
        next.push({ ...entry, projectId: githubTargetId });
      }
      return next;
    });

    setServices((prev) =>
      prev.map((s) => (s.projectId === localSourceId ? { ...s, projectId: githubTargetId } : s))
    );
    setRunbooks((prev) =>
      prev.map((r) => (r.projectId === localSourceId ? { ...r, projectId: githubTargetId } : r))
    );
    setWatchlist((prev) =>
      prev.map((w) => (w.projectId === localSourceId ? { ...w, projectId: githubTargetId } : w))
    );
    if (selectedProjectId === localSourceId) {
      setSelectedProjectId(githubTargetId);
    }

    setFeedback({
      tone: 'success',
      message: `Projet local "${localProj.name}" lié et fusionné avec "${targetProj.name}" (${targetProj.repo}).`,
    });
  };

  const handleMergeDuplicatePairs = (
    pairs: Array<{ localProject: RepoEntry; githubProject: RepoEntry }>
  ) => {
    if (pairs.length === 0) return;
    const mapLocalToTarget = new Map(
      pairs.map((pair) => [pair.localProject.id, pair.githubProject.id])
    );
    const localById = new Map(pairs.map((pair) => [pair.localProject.id, pair.localProject]));
    const targetByLocal = new Map(
      pairs.map((pair) => [pair.githubProject.id, pair.localProject])
    );

    setProjects((prev) =>
      prev
        .filter((p) => !localById.has(p.id))
        .map((p) => {
          const localProj = targetByLocal.get(p.id);
          if (!localProj) return p;
          return {
            ...p,
            localPath: localProj.localPath || p.localPath,
            localScannedAt: localProj.localScannedAt || p.localScannedAt,
            localDepsCount: localProj.localDepsCount ?? p.localDepsCount,
            gitBranch: localProj.gitBranch || p.gitBranch,
            installedVersion: localProj.installedVersion || p.installedVersion,
            dependencies:
              (localProj.dependencies?.length ?? 0) > 0
                ? localProj.dependencies
                : p.dependencies,
            depsCheckedAt: localProj.depsCheckedAt || p.depsCheckedAt,
            cveCheckedAt: localProj.cveCheckedAt || p.cveCheckedAt,
          };
        })
    );

    setEnvVars((prev) => {
      const seen = new Set<string>();
      const out: EnvVarEntry[] = [];
      for (const entry of prev) {
        const mappedId = mapLocalToTarget.get(entry.projectId) ?? entry.projectId;
        const sig = `${mappedId}:${entry.scope}:${entry.key}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push(mappedId === entry.projectId ? entry : { ...entry, projectId: mappedId });
      }
      return out;
    });

    setServices((prev) =>
      prev.map((s) =>
        s.projectId && mapLocalToTarget.has(s.projectId)
          ? { ...s, projectId: mapLocalToTarget.get(s.projectId) }
          : s
      )
    );
    setRunbooks((prev) =>
      prev.map((r) =>
        r.projectId && mapLocalToTarget.has(r.projectId)
          ? { ...r, projectId: mapLocalToTarget.get(r.projectId) }
          : r
      )
    );
    setWatchlist((prev) =>
      prev.map((w) =>
        w.projectId && mapLocalToTarget.has(w.projectId)
          ? { ...w, projectId: mapLocalToTarget.get(w.projectId) }
          : w
      )
    );

    setFeedback({
      tone: 'success',
      message: `${pairs.length} doublon${pairs.length > 1 ? 's' : ''} PC ↔ GitHub fusionné${pairs.length > 1 ? 's' : ''}.`,
    });
  };

  const handleEditEntryField = (
    appId: string,
    field: 'docMarkdown' | 'licenseText',
    content: string
  ) => {
    setProjects((prev) => prev.map((p) => (p.id === appId ? { ...p, [field]: content } : p)));
  };

  // Services CRUD
  const handleAddService = (svc: Omit<ServiceEntry, 'id'>) => {
    const id = createUniqueId('svc');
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
          id: createUniqueId('env'),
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
    const id = createUniqueId('mod');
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
    const id = createUniqueId('pack');
    setModpacks((prev) => [{ ...pack, id }, ...prev]);
  };
  const handleDeleteModpack = (id: string) => {
    setModpacks((prev) => prev.filter((p) => p.id !== id));
    setMods((prev) => prev.map((m) => (m.modpackId === id ? { ...m, modpackId: undefined } : m)));
  };

  // Runbooks CRUD
  const handleAddRunbook = (rb: Omit<RunbookCommand, 'id'>) => {
    const id = createUniqueId('rb');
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
    const id = createUniqueId('watch');
    setWatchlist((prev) => [{ ...item, id }, ...prev]);
  };
  const handleToggleWatch = (id: string) => {
    setWatchlist((prev) => prev.map((w) => (w.id === id ? { ...w, done: !w.done } : w)));
  };
  const handleUpdateWatch = (id: string, patch: Partial<WatchItem>) => {
    setWatchlist((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };
  const handleDeleteWatch = (id: string) => {
    setWatchlist((prev) => prev.filter((w) => w.id !== id));
  };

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

  return {
    // State
    projects,
    setProjects,
    mods,
    modpacks,
    envVars,
    setEnvVars,
    services,
    runbooks,
    watchlist,
    config,
    setConfig,
    domainScans,
    selectedProjectId,
    setSelectedProjectId,
    feedback,
    setFeedback,
    // Auth & server sync
    authLoading,
    authConfigured,
    authEnvOverride,
    authenticated,
    refreshingServer,
    hasLocalMigrationData,
    hydrateFromServer,
    handleAuthenticated,
    handleLockSession,
    // Derived
    pinnedProjects,
    navCounts,
    // Handlers
    handleCopyText,
    handleUpdateProject,
    handleDeleteProject,
    handleMergeProjects,
    handleMergeDuplicatePairs,
    handleEditEntryField,
    handleAddService,
    handleUpdateService,
    handleDeleteService,
    handleSaveDomainScan,
    handleInjectEnvSecret,
    handleAddMod,
    handleUpdateMod,
    handleDeleteMod,
    handleAddModpack,
    handleDeleteModpack,
    handleAddRunbook,
    handleUpdateRunbook,
    handleDeleteRunbook,
    handleAddWatch,
    handleToggleWatch,
    handleUpdateWatch,
    handleDeleteWatch,
    getFullSnapshot,
    handleExportSanitizedJson,
    handleRestoreSnapshot,
    handleResetDefaults,
  };
}
