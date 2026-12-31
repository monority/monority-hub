import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import {
  auditDependenciesAgainstNpm,
  auditVulnerabilitiesOsv,
  fetchNpmLatestVersion,
  mergeParsedEnvVars,
  parseEnvFileContent,
  parsePackageJsonDeps,
} from '../lib/audit';
import {
  fetchGitHubFileText,
  fetchGitHubRepoBundle,
  fetchUserPublicRepos,
  parseGitHubRepo,
  pullGitHubUpdates,
  setGitHubRateLimitListener,
} from '../lib/github';
import {
  deleteGitHubToken,
  fetchGitHubStatus,
  saveGitHubToken,
  scanLocalFolderServer,
} from '../lib/apiClient';
import { createUniqueId } from '../lib/id';
import {
  matchLocalProjectForGitHubRepo,
  matchProjectForScan,
  parseCargoTomlDeps,
  scanRawLocalFiles,
  type LocalScanResult,
} from '../lib/localScanner';
import { generateRepositoryFiles } from '../lib/repoGenerator';
import type {
  ConsoleSource,
  DependencyCheck,
  EnvVarEntry,
  GitHubConnectionStatus,
  HubRepoConfig,
  ItemCategory,
  RepoEntry,
} from '../types';
import type { FeedbackState } from './useHubWorkspace';
import type { LogInput } from './useHubConsole';

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'projet'
  );
}

export interface LocalScanBatchItem {
  targetProjectId: string | '__new__';
  newProjectName: string;
  result: LocalScanResult;
}

interface UseHubSyncParams {
  authenticated?: boolean;
  projects: RepoEntry[];
  setProjects: Dispatch<SetStateAction<RepoEntry[]>>;
  setEnvVars: Dispatch<SetStateAction<EnvVarEntry[]>>;
  config: HubRepoConfig;
  setConfig: Dispatch<SetStateAction<HubRepoConfig>>;
  setSelectedProjectId: Dispatch<SetStateAction<string | null>>;
  setFeedback: Dispatch<SetStateAction<FeedbackState | null>>;
  onLog?: (input: LogInput) => void;
  onOpenConsole?: (projectId?: string, preferredSource?: 'all' | ConsoleSource) => void;
  onRefreshGitStatus?: (project: RepoEntry, silent?: boolean) => Promise<unknown>;
}

export function useHubSync({
  authenticated = false,
  projects,
  setProjects,
  setEnvVars,
  config,
  setConfig,
  setSelectedProjectId,
  setFeedback,
  onLog,
  onOpenConsole,
  onRefreshGitStatus,
}: UseHubSyncParams) {
  const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set());
  const [auditingIds, setAuditingIds] = useState<Set<string>>(new Set());
  const [syncingAll, setSyncingAll] = useState(false);
  const [auditingAllDeps, setAuditingAllDeps] = useState(false);
  const [scanningAccount, setScanningAccount] = useState(false);
  const [scanningWorkspace, setScanningWorkspace] = useState(false);
  const [addingRepo, setAddingRepo] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);

  const [githubStatus, setGitHubStatus] = useState<GitHubConnectionStatus | null>(null);
  const [checkingGitHub, setCheckingGitHub] = useState(false);
  const [savingGitHubToken, setSavingGitHubToken] = useState(false);

  const handleRefreshGitHubStatus = useCallback(
    async (verify = true): Promise<GitHubConnectionStatus | null> => {
      setCheckingGitHub(true);
      try {
        const res = await fetchGitHubStatus(verify);
        if (res.data) {
          setGitHubStatus(res.data);
          return res.data;
        }
        return null;
      } finally {
        setCheckingGitHub(false);
      }
    },
    []
  );

  const handleSaveGitHubToken = useCallback(
    async (pat: string): Promise<{ ok: boolean; error?: string }> => {
      setSavingGitHubToken(true);
      try {
        const res = await saveGitHubToken(pat);
        if (res.data && res.data.valid) {
          setGitHubStatus(res.data);
          setFeedback({
            tone: 'success',
            message: res.data.login
              ? `GitHub connecté en tant que @${res.data.login} (dépôts privés activés).`
              : 'Token GitHub enregistré et chiffré dans le coffre.',
          });
          return { ok: true };
        }
        return {
          ok: false,
          error: res.error || res.data?.error || 'Impossible de valider ce token GitHub.',
        };
      } finally {
        setSavingGitHubToken(false);
      }
    },
    [setFeedback]
  );

  const handleDeleteGitHubToken = useCallback(async (): Promise<void> => {
    setSavingGitHubToken(true);
    try {
      const res = await deleteGitHubToken();
      if (res.data) {
        setGitHubStatus(res.data);
        setFeedback({
          tone: 'neutral',
          message:
            res.data.source === 'env'
              ? 'Token supprimé du coffre (bascule sur GITHUB_TOKEN d’environnement).'
              : 'Token GitHub supprimé du coffre (retour en mode public).',
        });
      }
    } finally {
      setSavingGitHubToken(false);
    }
  }, [setFeedback]);

  useEffect(() => {
    setGitHubRateLimitListener((info) => {
      setGitHubStatus((prev) => {
        if (!prev) {
          return {
            configured: false,
            source: 'none',
            rateLimitRemaining: info.remaining,
            rateLimitLimit: info.limit,
            rateLimitResetAt: info.resetAt,
          };
        }
        return {
          ...prev,
          rateLimitRemaining: info.remaining ?? prev.rateLimitRemaining,
          rateLimitLimit: info.limit ?? prev.rateLimitLimit,
          rateLimitResetAt: info.resetAt ?? prev.rateLimitResetAt,
        };
      });
    });
    return () => setGitHubRateLimitListener(null);
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setGitHubStatus(null);
      return;
    }
    void handleRefreshGitHubStatus(true);
  }, [authenticated, handleRefreshGitHubStatus]);

  const syncSingleProject = async (target: RepoEntry): Promise<{ ok: boolean; note?: string }> => {
    try {
      let updatedLatest = target.latestVersion;
      let updatedReleaseUrl = target.releaseUrl;
      let updatedPublishedAt = target.publishedAt;
      let updatedPushedAt = target.pushedAt;
      let updatedReleases = target.releases;
      let updatedDoc = target.docMarkdown;
      let updatedLicenseText = target.licenseText;
      let updatedLicenseSpdx = target.licenseSpdx;
      let updatedIsPrivate = target.isPrivate;
      let syncError: string | undefined;

      if (target.repo) {
        const ghRes = await pullGitHubUpdates(target.repo, {
          includeDocsAndLicense: true,
          releaseRepo: target.releaseRepo,
        });

        if (ghRes.data) {
          updatedIsPrivate = ghRes.data.isPrivate;
          if (ghRes.data.latestVersion) updatedLatest = ghRes.data.latestVersion;
          if (Array.isArray(ghRes.data.releases) && ghRes.data.releases.length > 0) {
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
                isPrivate: updatedIsPrivate,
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
    } catch (err) {
      const note =
        err instanceof Error ? err.message : 'Erreur inattendue pendant la synchronisation.';
      return { ok: false, note };
    }
  };

  const handleSyncOne = async (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    setSyncingIds((prev) => new Set(prev).add(id));
    setFeedback(null);
    const started = Date.now();
    onLog?.({
      source: 'sync',
      level: 'info',
      title: `Synchronisation GitHub / npm : ${target.name}`,
      projectId: target.id,
      projectName: target.name,
      output: target.repo ? `Dépôt : ${target.repo}` : target.npmPackage ? `Paquet npm : ${target.npmPackage}` : undefined,
    });

    try {
      const res = await syncSingleProject(target);
      const durationMs = Date.now() - started;

      onLog?.({
        source: 'sync',
        level: res.ok ? 'success' : 'warning',
        title: res.ok
          ? `${target.name} synchronisé (${res.note || 'à jour'})`
          : `${target.name} — ${res.note || 'dépôt privé ou inaccessible'}`,
        projectId: target.id,
        projectName: target.name,
        durationMs,
      });

      setFeedback({
        tone: res.ok ? 'success' : 'warning',
        message: res.ok
          ? `${target.name} synchronisé (${res.note || 'à jour'}).`
          : `${target.name} : ${res.note || 'dépôt privé ou inaccessible publiquement.'}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur de synchronisation.';
      onLog?.({
        source: 'sync',
        level: 'error',
        title: `${target.name} — erreur`,
        projectId: target.id,
        projectName: target.name,
        output: msg,
        durationMs: Date.now() - started,
      });
      setFeedback({ tone: 'error', message: `${target.name} : ${msg}` });
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleSyncAll = async () => {
    if (syncingAll) return;
    onOpenConsole?.(undefined, 'all');
    setSyncingAll(true);
    setFeedback(null);
    const started = Date.now();
    const candidates = projects.filter((p) => Boolean(p.repo || p.npmPackage));

    if (candidates.length === 0) {
      onLog?.({
        source: 'sync',
        level: 'warning',
        title: 'Synchronisation globale — aucun projet relié à GitHub ou npm',
        output: 'Ajoute un dépôt GitHub ou un paquet npm sur au moins un projet pour lancer la synchronisation.',
      });
      setFeedback({
        tone: 'warning',
        message: 'Aucun projet relié à GitHub ou npm à synchroniser.',
      });
      setSyncingAll(false);
      return;
    }

    onLog?.({
      source: 'sync',
      level: 'info',
      title: `Synchronisation globale lancée (${candidates.length} projet${candidates.length > 1 ? 's' : ''})`,
      output: candidates.map((c) => c.name).join(' · '),
    });

    let okCount = 0;
    let warnCount = 0;

    try {
      for (let idx = 0; idx < candidates.length; idx += 1) {
        const project = candidates[idx];
        const stepLabel = `[${idx + 1}/${candidates.length}]`;
        setSyncingIds((prev) => new Set(prev).add(project.id));
        const t0 = Date.now();
        try {
          const res = await syncSingleProject(project);
          if (res.ok) okCount += 1;
          else warnCount += 1;
          onLog?.({
            source: 'sync',
            level: res.ok ? 'success' : 'warning',
            title: `${stepLabel} ${project.name} — ${res.ok ? res.note || 'à jour' : res.note || 'inaccessible'}`,
            projectId: project.id,
            projectName: project.name,
            durationMs: Date.now() - t0,
          });
        } catch (err) {
          warnCount += 1;
          onLog?.({
            source: 'sync',
            level: 'error',
            title: `${stepLabel} ${project.name} — échec`,
            projectId: project.id,
            projectName: project.name,
            output: err instanceof Error ? err.message : 'Erreur inattendue.',
            durationMs: Date.now() - t0,
          });
        } finally {
          setSyncingIds((prev) => {
            const next = new Set(prev);
            next.delete(project.id);
            return next;
          });
        }
      }

      onLog?.({
        source: 'sync',
        level: warnCount > 0 ? 'warning' : 'success',
        title: `Synchronisation globale terminée (${okCount} OK${warnCount > 0 ? `, ${warnCount} alerte(s)` : ''})`,
        durationMs: Date.now() - started,
      });
      setFeedback({
        tone: warnCount > 0 ? 'warning' : 'success',
        message:
          warnCount > 0
            ? `Synchronisation terminée : ${okCount} OK, ${warnCount} dépôt(s) privé(s) ou sans release publique.`
            : `Tous les dépôts synchronisés (${okCount} vérifiés).`,
      });
    } finally {
      setSyncingAll(false);
    }
  };

  const auditDepsForProject = async (
    project: RepoEntry
  ): Promise<{ ok: boolean; outdated: number; vulns: number; total: number; error?: string }> => {
    let baseDeps = project.dependencies ?? [];
    let detectedVersion: string | undefined;

    if (project.repo) {
      const [pkgRes, rootCargoRes, tauriCargoRes] = await Promise.all([
        fetchGitHubFileText(project.repo, 'package.json'),
        fetchGitHubFileText(project.repo, 'Cargo.toml'),
        fetchGitHubFileText(project.repo, 'src-tauri/Cargo.toml'),
      ]);

      let nextNpm = baseDeps.filter((d) => (d.ecosystem ?? 'npm') === 'npm');
      let nextCargo = baseDeps.filter((d) => d.ecosystem === 'crates.io');
      let foundRemoteManifest = false;

      if (pkgRes.text) {
        const parsed = parsePackageJsonDeps(pkgRes.text);
        if (!parsed.error) {
          nextNpm = parsed.deps;
          detectedVersion = parsed.version;
          foundRemoteManifest = true;
        }
      }

      const cargoTexts = [rootCargoRes.text, tauriCargoRes.text].filter(
        (t): t is string => typeof t === 'string' && t.length > 0
      );
      if (cargoTexts.length > 0) {
        const parsedCargoMap = new Map<string, DependencyCheck>();
        for (const text of cargoTexts) {
          const parsedCargo = parseCargoTomlDeps(text);
          if (!detectedVersion && parsedCargo.version) detectedVersion = parsedCargo.version;
          for (const dep of parsedCargo.deps) {
            parsedCargoMap.set(`${dep.section}::${dep.name}`, dep);
          }
        }
        nextCargo = Array.from(parsedCargoMap.values());
        foundRemoteManifest = true;
      }

      if (foundRemoteManifest) {
        baseDeps = [...nextNpm, ...nextCargo];
      } else if (baseDeps.length === 0) {
        return {
          ok: false,
          outdated: 0,
          vulns: 0,
          total: 0,
          error:
            pkgRes.error?.includes('privé') || pkgRes.error?.includes('introuvable')
              ? 'Aucun package.json / Cargo.toml accessible — connecte GitHub ou scanne le dossier PC.'
              : pkgRes.error || 'package.json / Cargo.toml introuvable.',
        };
      }
    }

    if (baseDeps.length === 0) {
      return { ok: false, outdated: 0, vulns: 0, total: 0, error: 'Aucune dépendance à auditer.' };
    }

    const withRegistry = await auditDependenciesAgainstNpm(baseDeps);
    const osvRes = await auditVulnerabilitiesOsv(withRegistry);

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
    const started = Date.now();
    onLog?.({
      source: 'sync',
      level: 'info',
      title: `Audit dépendances & CVE : ${target.name}`,
      projectId: target.id,
      projectName: target.name,
    });

    try {
      const res = await auditDepsForProject(target);
      const durationMs = Date.now() - started;

      if (res.ok) {
        onLog?.({
          source: 'sync',
          level: res.vulns > 0 ? 'error' : res.outdated > 0 ? 'warning' : 'success',
          title: `${target.name} : ${res.total} déps · ${res.outdated} MAJ · ${res.vulns} CVE`,
          projectId: target.id,
          projectName: target.name,
          durationMs,
        });
        setFeedback({
          tone: res.vulns > 0 ? 'error' : res.outdated > 0 ? 'warning' : 'success',
          message: `${target.name} : ${res.total} dépendances auditées · ${res.outdated} MAJ · ${res.vulns} CVE (OSV.dev).`,
        });
      } else {
        onLog?.({
          source: 'sync',
          level: 'warning',
          title: `${target.name} : ${res.error}`,
          projectId: target.id,
          projectName: target.name,
          durationMs,
        });
        setFeedback({ tone: 'warning', message: `${target.name} : ${res.error}` });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur pendant l’audit des dépendances.';
      onLog?.({
        source: 'sync',
        level: 'error',
        title: `${target.name} — erreur d’audit`,
        projectId: target.id,
        projectName: target.name,
        output: msg,
        durationMs: Date.now() - started,
      });
      setFeedback({ tone: 'error', message: `${target.name} : ${msg}` });
    } finally {
      setAuditingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleAuditCveOneProject = async (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target?.dependencies || target.dependencies.length === 0) return;
    setAuditingIds((prev) => new Set(prev).add(id));
    const started = Date.now();
    try {
      const osvRes = await auditVulnerabilitiesOsv(target.dependencies);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, dependencies: osvRes.deps, cveCheckedAt: new Date().toISOString() }
            : p
        )
      );
      onLog?.({
        source: 'sync',
        level: osvRes.error ? 'warning' : osvRes.vulnCount > 0 ? 'error' : 'success',
        title: osvRes.error
          ? `${target.name} — erreur OSV.dev`
          : `${target.name} : scan CVE OSV.dev (${osvRes.vulnCount} trouvée${osvRes.vulnCount > 1 ? 's' : ''})`,
        projectId: target.id,
        projectName: target.name,
        output: osvRes.error,
        durationMs: Date.now() - started,
      });
      setFeedback({
        tone: osvRes.error ? 'warning' : osvRes.vulnCount > 0 ? 'error' : 'success',
        message: osvRes.error
          ? osvRes.error
          : `${target.name} : scan OSV.dev terminé (${osvRes.vulnCount} CVE trouvée${osvRes.vulnCount > 1 ? 's' : ''}).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors du scan OSV.dev.';
      onLog?.({
        source: 'sync',
        level: 'error',
        title: `${target.name} — erreur scan CVE`,
        projectId: target.id,
        projectName: target.name,
        output: msg,
        durationMs: Date.now() - started,
      });
      setFeedback({ tone: 'error', message: `${target.name} : ${msg}` });
    } finally {
      setAuditingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleAuditAllDeps = async () => {
    if (auditingAllDeps) return;
    onOpenConsole?.(undefined, 'all');
    setAuditingAllDeps(true);
    setFeedback(null);
    let auditedProjects = 0;
    let totalOutdated = 0;
    let totalVulns = 0;
    let skipped = 0;

    try {
      for (const project of projects) {
        if (!project.repo && (project.dependencies?.length ?? 0) === 0) continue;
        setAuditingIds((prev) => new Set(prev).add(project.id));
        try {
          const res = await auditDepsForProject(project);
          if (res.ok) {
            auditedProjects += 1;
            totalOutdated += res.outdated;
            totalVulns += res.vulns;
          } else {
            skipped += 1;
          }
        } catch {
          skipped += 1;
        } finally {
          setAuditingIds((prev) => {
            const next = new Set(prev);
            next.delete(project.id);
            return next;
          });
        }
      }

      setFeedback({
        tone: totalVulns > 0 ? 'error' : totalOutdated > 0 || skipped > 0 ? 'warning' : 'success',
        message: `Audit npm + OSV.dev : ${auditedProjects} projet(s) analysé(s), ${totalOutdated} MAJ, ${totalVulns} CVE${
          skipped > 0
            ? ` (${skipped} dépôt(s) privé(s) à scanner via "Scanner PC")`
            : ''
        }.`,
      });
    } finally {
      setAuditingAllDeps(false);
    }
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

  const handleApplyLocalScanBatch = async (payload: {
    items: LocalScanBatchItem[];
    importDeps: boolean;
    importEnv: boolean;
    runAuditAfter: boolean;
    workspacePath?: string;
    durationMs?: number;
  }) => {
    const { items, importDeps, importEnv, runAuditAfter, workspacePath, durationMs } = payload;
    if (items.length === 0) return;

    const now = new Date().toISOString();
    const createdEntries: RepoEntry[] = [];
    const updatesById = new Map<string, LocalScanResult>();
    const envMerges: Array<{ projectId: string; result: LocalScanResult }> = [];
    const auditQueue: Array<{ projectId: string; deps: DependencyCheck[] }> = [];
    const newlyLinkedToSync: RepoEntry[] = [];

    let totalDepsCount = 0;
    let totalEnvCount = 0;
    let autoLinkedGitCount = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const { result } = item;
      const initialDeps = importDeps ? result.dependencies : [];
      totalDepsCount += initialDeps.length;

      let projectId = item.targetProjectId;
      if (projectId === '__new__') {
        const cleanName = item.newProjectName.trim() || result.detectedName || result.rootFolderName;
        const id = createUniqueId(slugify(cleanName));
        const detectedRepo = result.detectedRepo || '';
        const newEntry: RepoEntry = {
          id,
          slug: slugify(cleanName),
          name: cleanName,
          category: result.cargoTomlFiles.length > 0 ? 'app' : 'tool',
          repo: detectedRepo,
          summary: detectedRepo
            ? `Dépôt ${detectedRepo} importé depuis ${result.rootFolderName}.`
            : `Projet local importé depuis ${result.rootFolderName}.`,
          localPath: result.scannedPath || result.rootFolderName,
          localScannedAt: now,
          localDepsCount: initialDeps.length,
          gitBranch: result.gitBranch,
          installedVersion: result.detectedVersion ? `v${result.detectedVersion}` : undefined,
          // Keep latestVersion '—' if linked to GitHub so GitHub sync populates the true remote version
          latestVersion: detectedRepo
            ? '—'
            : result.detectedVersion
              ? `v${result.detectedVersion}`
              : '—',
          dependencies: initialDeps.length > 0 ? initialDeps : undefined,
          depsCheckedAt: initialDeps.length > 0 ? now : undefined,
          licenseSpdx: 'LICENSE',
          licenseText: '',
          docPath: 'README.md',
          docMarkdown: `# ${cleanName}\n\nImporté localement depuis ${result.rootFolderName}.`,
          releases: [],
        };
        createdEntries.push(newEntry);
        if (detectedRepo) {
          autoLinkedGitCount += 1;
          newlyLinkedToSync.push(newEntry);
        }
        projectId = id;
      } else {
        updatesById.set(projectId, result);
        const existing = projects.find((p) => p.id === projectId);
        if (existing && !existing.repo && result.detectedRepo) {
          autoLinkedGitCount += 1;
          newlyLinkedToSync.push({
            ...existing,
            repo: result.detectedRepo,
            gitBranch: result.gitBranch || existing.gitBranch,
          });
        }
      }

      if (importEnv && result.envFiles.length > 0) {
        totalEnvCount += result.envFiles.reduce((acc, ef) => acc + ef.vars.length, 0);
        envMerges.push({ projectId, result });
      }

      if (importDeps && initialDeps.length > 0 && runAuditAfter) {
        auditQueue.push({ projectId, deps: initialDeps });
      }
    }

    // Remember workspace path automatically so future scans are 1-click
    if (workspacePath && workspacePath.trim()) {
      const cleanWsPath = workspacePath.trim();
      setConfig((prev) =>
        prev.localWorkspacePath === cleanWsPath ? prev : { ...prev, localWorkspacePath: cleanWsPath }
      );
    }

    // Single batched React state update for all projects (0 ms UI refresh)
    setProjects((prev) => {
      const updated = prev.map((p) => {
        const res = updatesById.get(p.id);
        if (!res) return p;
        const initialDeps = importDeps ? res.dependencies : [];
        return {
          ...p,
          repo: p.repo || res.detectedRepo || '',
          localScannedAt: now,
          localPath: res.scannedPath || res.rootFolderName || p.localPath,
          localDepsCount: importDeps ? initialDeps.length : p.localDepsCount,
          gitBranch: res.gitBranch || p.gitBranch,
          installedVersion: res.detectedVersion ? `v${res.detectedVersion}` : p.installedVersion,
          ...(importDeps && initialDeps.length > 0
            ? {
                dependencies: initialDeps,
                depsCheckedAt: now,
              }
            : {}),
        };
      });
      return createdEntries.length > 0 ? [...createdEntries, ...updated] : updated;
    });

    if (createdEntries.length === 1 && items.length === 1) {
      setSelectedProjectId(createdEntries[0].id);
    }

    // Single batched React state update for all .env files
    if (envMerges.length > 0) {
      setEnvVars((prev) => {
        let next = prev;
        for (const { projectId, result } of envMerges) {
          for (const ef of result.envFiles) {
            next = mergeParsedEnvVars(next, ef.vars, projectId, ef.scope, ef.isTemplate);
          }
        }
        return next;
      });
    }

    const speedNote = durationMs ? ` en ${durationMs} ms` : '';
    const scopeLabel =
      items.length === 1
        ? items[0].result.rootFolderName
        : `${items.length} projets`;
    const gitLinkNote =
      autoLinkedGitCount > 0
        ? ` · ${autoLinkedGitCount} lié${autoLinkedGitCount > 1 ? 's' : ''} à GitHub`
        : '';

    setFeedback({
      tone: 'success',
      message: `Scan PC importé (${scopeLabel}${speedNote}) : ${totalDepsCount} dép. · ${totalEnvCount} var. .env${gitLinkNote}${
        auditQueue.length > 0 ? ' — audit npm/CVE en arrière-plan…' : '.'
      }`,
    });

    // Background GitHub sync for projects whose GitHub remote was just discovered from .git/config
    if (newlyLinkedToSync.length > 0) {
      void (async () => {
        for (const target of newlyLinkedToSync.slice(0, 8)) {
          await syncSingleProject(target);
        }
      })();
    }

    // Background npm + OSV.dev audit using shared npm TTL cache (never blocks modal or UI)
    if (auditQueue.length > 0) {
      void (async () => {
        try {
          const auditedByProject = new Map<string, DependencyCheck[]>();
          let totalVulns = 0;

          await Promise.all(
            auditQueue.map(async ({ projectId, deps }) => {
              const withNpm = await auditDependenciesAgainstNpm(deps);
              const osv = await auditVulnerabilitiesOsv(withNpm);
              auditedByProject.set(projectId, osv.deps);
              totalVulns += osv.vulnCount;
            })
          );

          const auditNow = new Date().toISOString();
          setProjects((prev) =>
            prev.map((p) => {
              const auditedDeps = auditedByProject.get(p.id);
              if (!auditedDeps) return p;
              return {
                ...p,
                dependencies: auditedDeps,
                depsCheckedAt: auditNow,
                cveCheckedAt: auditNow,
              };
            })
          );

          setFeedback({
            tone: totalVulns > 0 ? 'error' : 'success',
            message: `Audit terminé (${scopeLabel}) : ${totalDepsCount} dép. vérifiées · ${totalVulns} CVE.`,
          });
        } catch {
          // Keep already-imported local scan data intact
        }
      })();
    }
  };

  const handleQuickScanWorkspace = async (pathOverride?: string): Promise<boolean> => {
    const targetPath = (pathOverride ?? config.localWorkspacePath ?? '').trim();
    if (!targetPath) return false;

    setScanningWorkspace(true);
    setFeedback(null);
    try {
      const res = await scanLocalFolderServer(targetPath);
      if (res.error || !res.data) {
        setFeedback({
          tone: 'warning',
          message: res.error || 'Impossible de scanner le dossier workspace configuré.',
        });
        return false;
      }

      const rawProjects =
        res.data.projects.length > 0
          ? res.data.projects
          : res.data.files.length > 0
            ? [
                {
                  folderName: res.data.rootFolderName,
                  resolvedPath: res.data.resolvedPath,
                  files: res.data.files,
                  skippedCount: res.data.skippedCount,
                  gitRemoteRepo: undefined,
                  gitBranch: undefined,
                },
              ]
            : [];

      const batchItems: LocalScanBatchItem[] = [];
      for (const proj of rawProjects) {
        const parsed = scanRawLocalFiles(proj.files, {
          rootFolderName: proj.folderName,
          scannedPath: proj.resolvedPath,
          skippedCount: proj.skippedCount,
          gitRemoteRepo: proj.gitRemoteRepo,
          gitBranch: proj.gitBranch,
        });
        if (
          parsed.packageJsonFiles.length === 0 &&
          parsed.cargoTomlFiles.length === 0 &&
          parsed.envFiles.length === 0 &&
          !parsed.detectedRepo
        ) {
          continue;
        }
        const matched = matchProjectForScan(parsed, projects);
        batchItems.push({
          targetProjectId: matched ? matched.id : '__new__',
          newProjectName: parsed.detectedName || parsed.rootFolderName,
          result: parsed,
        });
      }

      if (batchItems.length === 0) {
        setFeedback({
          tone: 'warning',
          message: `Aucun package.json, Cargo.toml, .env ou dépôt Git trouvé dans ${res.data.resolvedPath}.`,
        });
        return false;
      }

      await handleApplyLocalScanBatch({
        items: batchItems,
        importDeps: true,
        importEnv: true,
        runAuditAfter: true,
        workspacePath: res.data.mode === 'workspace' ? res.data.resolvedPath : undefined,
        durationMs: res.data.durationMs,
      });
      return true;
    } finally {
      setScanningWorkspace(false);
    }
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

  const handleLinkProjectToGitHub = async (
    projectId: string,
    rawRepoInput: string
  ): Promise<boolean> => {
    const slug = parseGitHubRepo(rawRepoInput);
    if (!slug) {
      setFeedback({
        tone: 'error',
        message: 'Format GitHub invalide. Utilise "utilisateur/depot" ou une URL github.com.',
      });
      return false;
    }

    const target = projects.find((p) => p.id === projectId);
    if (!target) return false;

    const updatedTarget: RepoEntry = {
      ...target,
      repo: slug,
      releaseUrl: target.releaseUrl || `https://github.com/${slug}/releases`,
      syncError: undefined,
    };

    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? updatedTarget : p))
    );
    setSyncingIds((prev) => new Set(prev).add(projectId));

    const res = await syncSingleProject(updatedTarget);

    setSyncingIds((prev) => {
      const next = new Set(prev);
      next.delete(projectId);
      return next;
    });

    setFeedback({
      tone: res.ok ? 'success' : 'warning',
      message: res.ok
        ? `${target.name} lié à ${slug} (${res.note || 'synchronisé'}).`
        : `${target.name} lié à ${slug} (${res.note || 'dépôt privé ou sans release publique'}).`,
    });
    return true;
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

    // If a matching local-only project already exists, link it instead of creating a duplicate
    const existingLocal = matchLocalProjectForGitHubRepo(slug, projects);

    setAddingRepo(true);
    setFeedback(null);
    const res = await fetchGitHubRepoBundle(slug);
    setAddingRepo(false);

    if (existingLocal) {
      const now = new Date().toISOString();
      if (res.data) {
        const d = res.data;
        setProjects((prev) =>
          prev.map((p) =>
            p.id === existingLocal.id
              ? {
                  ...p,
                  repo: d.repoSlug,
                  isPrivate: d.isPrivate,
                  summary: p.summary.startsWith('Projet local importé') ? d.description : p.summary,
                  homepage: p.homepage || d.homepage,
                  latestVersion: d.latestVersion,
                  releaseUrl: d.releases[0]?.htmlUrl || `https://github.com/${d.repoSlug}/releases`,
                  publishedAt: d.releases[0]?.publishedAt || p.publishedAt,
                  pushedAt: d.pushedAt || p.pushedAt,
                  licenseSpdx: d.licenseSpdx || p.licenseSpdx,
                  licenseText: d.licenseText || p.licenseText,
                  docMarkdown: d.readmeMarkdown || p.docMarkdown,
                  releases: d.releases.length > 0 ? d.releases : p.releases,
                  lastSyncedAt: now,
                  syncError: undefined,
                }
              : p
          )
        );
        setSelectedProjectId(existingLocal.id);
        setFeedback({
          tone: 'success',
          message: `${d.repoSlug} lié automatiquement au projet PC existant "${existingLocal.name}".`,
        });
        return;
      }

      setProjects((prev) =>
        prev.map((p) =>
          p.id === existingLocal.id
            ? { ...p, repo: slug, syncError: res.error }
            : p
        )
      );
      setSelectedProjectId(existingLocal.id);
      setFeedback({
        tone: 'warning',
        message: `${slug} lié au projet PC "${existingLocal.name}" (${res.error || 'configure un token GitHub pour les dépôts privés'}).`,
      });
      return;
    }

    if (res.data) {
      const d = res.data;
      const id = createUniqueId(slugify(d.name));
      const entry: RepoEntry = {
        id,
        slug: slugify(d.name),
        name: d.name,
        category,
        repo: d.repoSlug,
        isPrivate: d.isPrivate,
        summary: d.description,
        homepage: d.homepage,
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
      setFeedback({
        tone: 'success',
        message: `${d.repoSlug}${d.isPrivate ? ' (privé)' : ''} importé depuis GitHub.`,
      });
      return;
    }

    const repoName = slug.split('/')[1] || slug;
    const id = createUniqueId(slugify(repoName));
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
    const id = createUniqueId(slugify(payload.name));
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

    let effectiveLogin = githubStatus?.valid ? githubStatus.login : undefined;
    if (!effectiveLogin && githubStatus?.configured) {
      const refreshed = await handleRefreshGitHubStatus(true);
      effectiveLogin = refreshed?.valid ? refreshed.login : undefined;
    }

    const res = await fetchUserPublicRepos(config.owner || 'monority', {
      authenticatedLogin: effectiveLogin,
    });
    setScanningAccount(false);

    if (res.error || !res.repos) {
      setFeedback({
        tone: 'error',
        message: res.error || `Impossible de scanner @${config.owner}.`,
      });
      return;
    }

    const discoveredBySlug = new Map(
      res.repos.map((r) => [r.fullName.toLowerCase(), r])
    );

    // Refresh visibility flag (isPrivate) and pushedAt on already-tracked repos
    const existingSlugs = new Set(
      projects
        .map((p) => parseGitHubRepo(p.repo)?.toLowerCase() || p.repo.toLowerCase())
        .filter(Boolean)
    );
    const discovered = res.repos.filter(
      (r) =>
        !existingSlugs.has(r.fullName.toLowerCase()) &&
        !r.name.endsWith('-releases') &&
        r.name !== config.repoName
    );

    if (discovered.length === 0) {
      const visibilityUpdatedCount = projects.filter((p) => {
        const slug = parseGitHubRepo(p.repo)?.toLowerCase() || p.repo.toLowerCase();
        const match = slug ? discoveredBySlug.get(slug) : undefined;
        return Boolean(
          match && (p.isPrivate !== match.isPrivate || (match.pushedAt && p.pushedAt !== match.pushedAt))
        );
      }).length;

      if (visibilityUpdatedCount > 0) {
        setProjects((prev) =>
          prev.map((p) => {
            const slug = parseGitHubRepo(p.repo)?.toLowerCase() || p.repo.toLowerCase();
            const match = slug ? discoveredBySlug.get(slug) : undefined;
            if (!match) return p;
            if (p.isPrivate !== match.isPrivate || (match.pushedAt && p.pushedAt !== match.pushedAt)) {
              return {
                ...p,
                isPrivate: match.isPrivate,
                pushedAt: match.pushedAt || p.pushedAt,
              };
            }
            return p;
          })
        );
      }

      const scopeText = res.includedPrivate ? 'publics et privés' : 'publics';
      setFeedback({
        tone: 'neutral',
        message:
          visibilityUpdatedCount > 0
            ? `Tous les dépôts ${scopeText} de @${config.owner} sont déjà dans le hub (métadonnées mises à jour).`
            : `Tous les dépôts ${scopeText} de @${config.owner} sont déjà dans le hub.`,
      });
      return;
    }

    const linkedPatches = new Map<string, Partial<RepoEntry>>();
    const availableLocals = projects.filter((p) => !p.repo.trim());
    const usedLocalIds = new Set<string>();
    const created: RepoEntry[] = [];

    for (const r of discovered) {
      const candidate = matchLocalProjectForGitHubRepo(
        r.fullName,
        availableLocals.filter((p) => !usedLocalIds.has(p.id))
      );
      if (candidate) {
        usedLocalIds.add(candidate.id);
        linkedPatches.set(candidate.id, {
          repo: r.fullName,
          isPrivate: r.isPrivate,
          pushedAt: r.pushedAt || candidate.pushedAt,
          homepage: candidate.homepage || r.homepage,
          licenseSpdx: candidate.licenseSpdx === 'LICENSE' ? r.licenseSpdx : candidate.licenseSpdx,
          releaseUrl: candidate.releaseUrl || `https://github.com/${r.fullName}/releases`,
        });
      } else {
        created.push({
          id: createUniqueId(slugify(r.name)),
          slug: slugify(r.name),
          name: r.name,
          category: 'app',
          repo: r.fullName,
          isPrivate: r.isPrivate,
          summary: r.description,
          homepage: r.homepage,
          latestVersion: '—',
          pushedAt: r.pushedAt,
          licenseSpdx: r.licenseSpdx,
          licenseText: `Licence ${r.licenseSpdx} — ${r.fullName}`,
          docPath: 'README.md',
          docMarkdown: `# ${r.name}\n\n${r.description}`,
          releases: [],
        });
      }
    }

    setProjects((prev) => {
      const updated = prev.map((p) => {
        const patch = linkedPatches.get(p.id);
        if (patch) return { ...p, ...patch };
        const slug = parseGitHubRepo(p.repo)?.toLowerCase() || p.repo.toLowerCase();
        const match = slug ? discoveredBySlug.get(slug) : undefined;
        if (match && p.isPrivate !== match.isPrivate) {
          return { ...p, isPrivate: match.isPrivate };
        }
        return p;
      });
      return created.length > 0 ? [...created, ...updated] : updated;
    });

    const newPrivateCount = discovered.filter((r) => r.isPrivate).length;
    const newPublicCount = discovered.length - newPrivateCount;

    const parts: string[] = [];
    if (linkedPatches.size > 0) {
      parts.push(
        `${linkedPatches.size} projet${linkedPatches.size > 1 ? 's' : ''} PC relié${linkedPatches.size > 1 ? 's' : ''} à GitHub`
      );
    }
    if (created.length > 0) {
      if (newPrivateCount > 0 && newPublicCount > 0) {
        parts.push(
          `${created.length} dépôt(s) importé(s) (${newPrivateCount} privé${newPrivateCount > 1 ? 's' : ''}, ${newPublicCount} public${newPublicCount > 1 ? 's' : ''})`
        );
      } else if (newPrivateCount > 0) {
        parts.push(
          `${created.length} dépôt${created.length > 1 ? 's' : ''} privé${created.length > 1 ? 's' : ''} importé${created.length > 1 ? 's' : ''}`
        );
      } else {
        parts.push(`${created.length} nouveau(x) dépôt(s) public(s) importé(s)`);
      }
    }

    setFeedback({
      tone: 'success',
      message: `@${config.owner} : ${parts.join(' · ')}.`,
    });
  };

  // Dynamic import of jszip so it is excluded from initial JS bundle
  const handleDownloadZip = async () => {
    setExportingZip(true);
    try {
      const [{ default: JSZip }, files] = await Promise.all([
        import('jszip'),
        Promise.resolve(generateRepositoryFiles(config, projects)),
      ]);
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

  const handleScanLocalOne = async (id: string): Promise<boolean> => {
    const target = projects.find((p) => p.id === id);
    if (!target?.localPath?.trim()) {
      onLog?.({
        source: 'sync',
        level: 'warning',
        title: `${target?.name || 'Projet'} — aucun chemin local configuré`,
        projectId: target?.id,
        projectName: target?.name,
      });
      setFeedback({
        tone: 'warning',
        message: 'Configure d’abord le chemin local sur la fiche projet ou utilise "Scanner PC".',
      });
      return false;
    }

    setSyncingIds((prev) => new Set(prev).add(id));
    const started = Date.now();
    onLog?.({
      source: 'sync',
      level: 'info',
      title: `Scan dossier local : ${target.name}`,
      projectId: target.id,
      projectName: target.name,
      output: target.localPath,
    });

    try {
      const res = await scanLocalFolderServer(target.localPath);
      if (res.error || !res.data) {
        onLog?.({
          source: 'sync',
          level: 'warning',
          title: `Scan local impossible pour ${target.name}`,
          projectId: target.id,
          projectName: target.name,
          output: res.error || 'Dossier inaccessible sur cette machine.',
          durationMs: Date.now() - started,
        });
        setFeedback({
          tone: 'warning',
          message: res.error || `Dossier introuvable pour ${target.name}.`,
        });
        return false;
      }

      const firstProj = res.data.projects?.[0];
      const files = firstProj ? firstProj.files : res.data.files;
      const parsed = scanRawLocalFiles(files, {
        rootFolderName: firstProj?.folderName ?? res.data.rootFolderName,
        scannedPath: firstProj?.resolvedPath ?? res.data.resolvedPath,
        skippedCount: firstProj?.skippedCount ?? res.data.skippedCount,
        gitRemoteRepo: firstProj?.gitRemoteRepo,
        gitBranch: firstProj?.gitBranch,
      });

      await handleApplyLocalScanBatch({
        items: [
          {
            targetProjectId: target.id,
            newProjectName: target.name,
            result: parsed,
          },
        ],
        importDeps: true,
        importEnv: true,
        runAuditAfter: false,
        durationMs: res.data.durationMs,
      });

      const scannedEnvCount = parsed.envFiles.reduce((acc, f) => acc + f.vars.length, 0);
      onLog?.({
        source: 'sync',
        level: 'success',
        title: `Scan local OK : ${parsed.dependencies.length} dép(s) · ${scannedEnvCount} clé(s) .env`,
        projectId: target.id,
        projectName: target.name,
        output: [
          parsed.gitBranch ? `Branche : ${parsed.gitBranch}` : null,
          parsed.detectedVersion ? `Version locale : v${parsed.detectedVersion}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
        durationMs: Date.now() - started,
      });
      return true;
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleFullSyncProject = async (id: string, openConsole = true) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;

    if (openConsole) onOpenConsole?.(target.id, 'all');
    setSyncingIds((prev) => new Set(prev).add(id));
    setAuditingIds((prev) => new Set(prev).add(id));
    setFeedback(null);

    const totalStarted = Date.now();
    onLog?.({
      source: 'sync',
      level: 'info',
      title: `Synchronisation complète démarrée : ${target.name}`,
      projectId: target.id,
      projectName: target.name,
    });

    const summarySteps: string[] = [];
    let hasWarning = false;
    let effectiveTarget: RepoEntry = target;

    try {
      // 1. GitHub / npm metadata & releases
      if (target.repo || target.npmPackage) {
        const t0 = Date.now();
        const ghRes = await syncSingleProject(target);
        if (ghRes.ok) {
          summarySteps.push(`GitHub OK (${ghRes.note || 'à jour'})`);
        } else {
          hasWarning = true;
          summarySteps.push(`GitHub : ${ghRes.note || 'inaccessible'}`);
        }
        onLog?.({
          source: 'sync',
          level: ghRes.ok ? 'success' : 'warning',
          title: `[1/4] GitHub / npm — ${ghRes.ok ? ghRes.note || 'à jour' : ghRes.note || 'erreur'}`,
          projectId: target.id,
          projectName: target.name,
          durationMs: Date.now() - t0,
        });
      }

      // 2. Local folder scan + local Git status (when localPath is configured)
      if (target.localPath?.trim()) {
        const t0 = Date.now();
        const scanRes = await scanLocalFolderServer(target.localPath);
        if (scanRes.data) {
          const firstProj = scanRes.data.projects?.[0];
          const files = firstProj?.files ?? scanRes.data.files ?? [];
          const parsed = scanRawLocalFiles(files, {
            rootFolderName: firstProj?.folderName ?? scanRes.data.rootFolderName,
            scannedPath: firstProj?.resolvedPath ?? scanRes.data.resolvedPath,
            skippedCount: firstProj?.skippedCount ?? scanRes.data.skippedCount,
            gitRemoteRepo: firstProj?.gitRemoteRepo,
            gitBranch: firstProj?.gitBranch,
          });
          await handleApplyLocalScanBatch({
            items: [{ targetProjectId: target.id, newProjectName: target.name, result: parsed }],
            importDeps: true,
            importEnv: true,
            runAuditAfter: false,
            durationMs: scanRes.data.durationMs,
          });
          if (parsed.dependencies.length > 0) {
            effectiveTarget = {
              ...effectiveTarget,
              dependencies: parsed.dependencies,
              repo: effectiveTarget.repo || parsed.detectedRepo || '',
            };
          }
          const scannedEnvCount = parsed.envFiles.reduce((acc, f) => acc + f.vars.length, 0);
          summarySteps.push(`PC local OK`);
          onLog?.({
            source: 'sync',
            level: 'success',
            title: `[2/4] Scan PC local — ${parsed.dependencies.length} dép(s), ${scannedEnvCount} clé(s) .env`,
            projectId: target.id,
            projectName: target.name,
            durationMs: Date.now() - t0,
          });
        } else {
          hasWarning = true;
          onLog?.({
            source: 'sync',
            level: 'warning',
            title: `[2/4] Scan PC local ignoré`,
            projectId: target.id,
            projectName: target.name,
            output: scanRes.error || 'Dossier non accessible sur cette machine.',
            durationMs: Date.now() - t0,
          });
        }

        if (onRefreshGitStatus) {
          await onRefreshGitStatus(effectiveTarget, false);
        }
      }

      // 3. Dependencies & OSV CVE audit
      if (effectiveTarget.repo || (effectiveTarget.dependencies?.length ?? 0) > 0) {
        const t0 = Date.now();
        const depRes = await auditDepsForProject(effectiveTarget);
        if (depRes.ok) {
          summarySteps.push(`${depRes.total} déps (${depRes.outdated} MAJ, ${depRes.vulns} CVE)`);
          onLog?.({
            source: 'sync',
            level: depRes.vulns > 0 ? 'error' : depRes.outdated > 0 ? 'warning' : 'success',
            title: `[3/4] Dépendances & CVE — ${depRes.total} analysées, ${depRes.outdated} MAJ, ${depRes.vulns} CVE`,
            projectId: target.id,
            projectName: target.name,
            durationMs: Date.now() - t0,
          });
        } else {
          onLog?.({
            source: 'sync',
            level: 'info',
            title: `[3/4] Dépendances — ${depRes.error || 'ignoré'}`,
            projectId: target.id,
            projectName: target.name,
            durationMs: Date.now() - t0,
          });
        }
      }

      // 4. .env.example template check on GitHub
      if (effectiveTarget.repo) {
        const t0 = Date.now();
        let foundFile = '';
        let foundText: string | null = null;
        for (const file of ['.env.example', '.env.sample', '.env.template']) {
          const fileRes = await fetchGitHubFileText(effectiveTarget.repo, file);
          if (fileRes.text) {
            foundText = fileRes.text;
            foundFile = file;
            break;
          }
        }
        if (foundText) {
          const parsedEnv = parseEnvFileContent(foundText);
          const keys = parsedEnv.map((e) => e.key);
          setProjects((prev) =>
            prev.map((p) => (p.id === target.id ? { ...p, envTemplateKeys: keys } : p))
          );
          setEnvVars((prev) => mergeParsedEnvVars(prev, parsedEnv, target.id, 'local', true));
          onLog?.({
            source: 'sync',
            level: 'success',
            title: `[4/4] Modèle ${foundFile} — ${keys.length} variable(s) détectée(s)`,
            projectId: target.id,
            projectName: target.name,
            durationMs: Date.now() - t0,
          });
        } else {
          onLog?.({
            source: 'sync',
            level: 'info',
            title: `[4/4] Aucun .env.example distant trouvé`,
            projectId: target.id,
            projectName: target.name,
            durationMs: Date.now() - t0,
          });
        }
      }

      const totalMs = Date.now() - totalStarted;
      onLog?.({
        source: 'sync',
        level: hasWarning ? 'warning' : 'success',
        title: `Synchronisation complète terminée : ${target.name}`,
        projectId: target.id,
        projectName: target.name,
        output: summarySteps.join(' · ') || 'Vérification terminée.',
        durationMs: totalMs,
      });

      setFeedback({
        tone: hasWarning ? 'warning' : 'success',
        message: `${target.name} : ${summarySteps.join(' · ') || 'synchronisation terminée'}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inattendue pendant la synchronisation.';
      onLog?.({
        source: 'sync',
        level: 'error',
        title: `Erreur synchronisation : ${target.name}`,
        projectId: target.id,
        projectName: target.name,
        output: msg,
        durationMs: Date.now() - totalStarted,
      });
      setFeedback({ tone: 'error', message: `${target.name} : ${msg}` });
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setAuditingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleSyncBatch = async (ids: string[], mode: 'sync' | 'full' | 'deps') => {
    const targets = projects.filter((p) => ids.includes(p.id));
    if (targets.length === 0) return;

    onOpenConsole?.(targets[0].id, 'all');
    const started = Date.now();
    const label =
      mode === 'full'
        ? 'Synchronisation complète'
        : mode === 'deps'
          ? 'Audit dépendances & CVE'
          : 'Synchronisation GitHub';

    onLog?.({
      source: 'sync',
      level: 'info',
      title: `Lot : ${label} (${targets.length} projet${targets.length > 1 ? 's' : ''})`,
      output: targets.map((t) => t.name).join(', '),
    });

    try {
      for (const target of targets) {
        if (mode === 'full') {
          await handleFullSyncProject(target.id, false);
        } else if (mode === 'deps') {
          await handleAuditDepsOne(target.id);
        } else {
          await handleSyncOne(target.id);
        }
      }

      onLog?.({
        source: 'sync',
        level: 'success',
        title: `Lot terminé : ${targets.length} projet${targets.length > 1 ? 's' : ''} traité${targets.length > 1 ? 's' : ''}`,
        durationMs: Date.now() - started,
      });
    } catch (err) {
      onLog?.({
        source: 'sync',
        level: 'error',
        title: 'Erreur lors du traitement du lot',
        output: err instanceof Error ? err.message : 'Erreur inattendue.',
        durationMs: Date.now() - started,
      });
    }
  };

  return {
    syncingIds,
    auditingIds,
    syncingAll,
    auditingAllDeps,
    scanningAccount,
    scanningWorkspace,
    addingRepo,
    exportingZip,
    githubStatus,
    checkingGitHub,
    savingGitHubToken,
    handleRefreshGitHubStatus,
    handleSaveGitHubToken,
    handleDeleteGitHubToken,
    handleSyncOne,
    handleSyncAll,
    handleScanLocalOne,
    handleFullSyncProject,
    handleSyncBatch,
    handleAuditDepsOne,
    handleAuditCveOneProject,
    handleAuditAllDeps,
    handleSaveProjectDeps,
    handleApplyLocalScanBatch,
    handleQuickScanWorkspace,
    handlePullEnvTemplateOne,
    handleLinkProjectToGitHub,
    handleAddGitHubRepo,
    handleAddManualProject,
    handleScanAccount,
    handleDownloadZip,
  };
}
