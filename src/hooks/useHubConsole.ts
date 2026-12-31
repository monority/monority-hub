import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchLocalGitStatusServer,
  openLocalToolServer,
  runLocalCommandServer,
  runLocalGitActionServer,
  type LocalGitStatusResponse,
} from '../lib/apiClient';
import { createUniqueId } from '../lib/id';
import type {
  ConsoleEntry,
  ConsoleLevel,
  ConsoleSource,
  LocalGitSnapshot,
  RepoEntry,
} from '../types';

const MAX_CONSOLE_ENTRIES = 300;

export interface LogInput {
  source: ConsoleSource;
  level: ConsoleLevel;
  title: string;
  projectId?: string;
  projectName?: string;
  command?: string;
  output?: string;
  durationMs?: number;
  exitCode?: number;
  fallbackCopyCommand?: string;
}

function toGitSnapshot(status: LocalGitStatusResponse): LocalGitSnapshot {
  return {
    branch: status.branch,
    upstream: status.upstream,
    ahead: status.ahead,
    behind: status.behind,
    dirtyCount: status.dirtyCount,
    modifiedFiles: status.modifiedFiles,
    lastCommitHash: status.lastCommit?.hash,
    lastCommitSubject: status.lastCommit?.subject,
    lastCommitDate: status.lastCommit?.date,
    checkedAt: status.checkedAt,
  };
}

export function useHubConsole() {
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<'all' | ConsoleSource>('all');
  const [runningCount, setRunningCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const appendLog = useCallback((input: LogInput) => {
    const entry: ConsoleEntry = {
      id: createUniqueId('log'),
      timestamp: new Date().toISOString(),
      ...input,
    };
    setEntries((prev) => {
      const next = [...prev, entry];
      return next.length > MAX_CONSOLE_ENTRIES
        ? next.slice(next.length - MAX_CONSOLE_ENTRIES)
        : next;
    });
    if (!openRef.current) {
      setUnreadCount((c) => c + 1);
    }
    return entry;
  }, []);

  const openDrawer = useCallback((projectId?: string, preferredSource?: 'all' | ConsoleSource) => {
    if (projectId) setActiveProjectId(projectId);
    if (preferredSource) {
      setSourceFilter((prev) => {
        if (preferredSource === 'all') return 'all';
        if (prev !== 'all' && prev !== preferredSource) return preferredSource;
        return prev;
      });
    }
    openRef.current = true;
    setOpen(true);
    setUnreadCount(0);
  }, []);

  const closeDrawer = useCallback(() => {
    openRef.current = false;
    setOpen(false);
  }, []);

  const toggleDrawer = useCallback(() => {
    const next = !openRef.current;
    openRef.current = next;
    setOpen(next);
    if (next) setUnreadCount(0);
  }, []);

  const clearLogs = useCallback(() => {
    setEntries([]);
    setUnreadCount(0);
  }, []);

  const handleRunCommand = useCallback(
    async (project: RepoEntry | null, command: string, label?: string) => {
      const trimmedCmd = command.trim();
      if (!trimmedCmd) return;

      if (project) setActiveProjectId(project.id);
      setOpen(true);
      setUnreadCount(0);

      if (!project || !project.localPath?.trim()) {
        appendLog({
          source: 'command',
          level: 'warning',
          title: label
            ? `${label} — dossier local non renseigné`
            : 'Dossier local non renseigné pour exécuter cette commande',
          projectId: project?.id,
          projectName: project?.name,
          command: trimmedCmd,
          output:
            'Ajoute un chemin local dans la fiche du projet (ou scanne ton dossier PC) pour exécuter directement. Tu peux copier la commande ci-dessous en attendant.',
          fallbackCopyCommand: trimmedCmd,
        });
        return;
      }

      const fullCopyCmd = `cd ${JSON.stringify(project.localPath)} && ${trimmedCmd}`;
      appendLog({
        source: 'command',
        level: 'info',
        title: label ? `Exécution : ${label}` : `Exécution dans ${project.name}`,
        projectId: project.id,
        projectName: project.name,
        command: trimmedCmd,
      });

      setRunningCount((c) => c + 1);
      try {
        const res = await runLocalCommandServer(project.localPath, trimmedCmd);
        if (res.error || !res.data) {
          appendLog({
            source: 'command',
            level: 'warning',
            title: label ? `${label} — non exécutée sur le serveur` : 'Commande non exécutée',
            projectId: project.id,
            projectName: project.name,
            command: trimmedCmd,
            output: res.error || 'Exécution locale indisponible dans cet environnement.',
            fallbackCopyCommand: fullCopyCmd,
          });
          return;
        }

        const data = res.data;
        const combinedOutput = [data.stdout.trim(), data.stderr.trim()]
          .filter(Boolean)
          .join('\n');

        appendLog({
          source: 'command',
          level: data.ok ? 'success' : 'error',
          title: data.ok
            ? `${label || 'Commande'} terminée`
            : `${label || 'Commande'} en échec (code ${data.exitCode})`,
          projectId: project.id,
          projectName: project.name,
          command: data.command,
          output: combinedOutput || '(aucune sortie)',
          durationMs: data.durationMs,
          exitCode: data.exitCode,
          fallbackCopyCommand: data.ok ? undefined : fullCopyCmd,
        });
      } finally {
        setRunningCount((c) => Math.max(0, c - 1));
      }
    },
    [appendLog]
  );

  const handleRefreshGitStatus = useCallback(
    async (
      project: RepoEntry,
      onUpdateProject: (id: string, patch: Partial<RepoEntry>) => void,
      options?: { silent?: boolean; openConsole?: boolean }
    ): Promise<LocalGitSnapshot | null> => {
      if (!project.localPath?.trim()) {
        if (!options?.silent) {
          if (options?.openConsole) setOpen(true);
          appendLog({
            source: 'git',
            level: 'warning',
            title: `${project.name} — aucun chemin local configuré`,
            projectId: project.id,
            projectName: project.name,
            output: 'Renseigne le chemin local sur la fiche projet pour consulter l’état Git.',
          });
        }
        return null;
      }

      setRunningCount((c) => c + 1);
      try {
        const res = await fetchLocalGitStatusServer(project.localPath);
        if (res.error || !res.data) {
          if (!options?.silent) {
            appendLog({
              source: 'git',
              level: 'warning',
              title: `État Git indisponible pour ${project.name}`,
              projectId: project.id,
              projectName: project.name,
              output: res.error || 'Impossible de lire le dépôt Git sur cette machine.',
              fallbackCopyCommand: `cd ${JSON.stringify(project.localPath)} && git status -sb`,
            });
          }
          return null;
        }

        if (!res.data.isGitRepo) {
          if (!options?.silent) {
            appendLog({
              source: 'git',
              level: 'warning',
              title: `${project.name} — pas de dépôt Git détecté`,
              projectId: project.id,
              projectName: project.name,
              output: res.data.error || 'Aucun dossier .git trouvé dans ce répertoire.',
            });
          }
          return null;
        }

        const snapshot = toGitSnapshot(res.data);
        onUpdateProject(project.id, {
          gitBranch: snapshot.branch || project.gitBranch,
          localGit: snapshot,
        });

        if (!options?.silent) {
          const summaryParts = [
            snapshot.branch ? `branche ${snapshot.branch}` : null,
            snapshot.dirtyCount > 0 ? `${snapshot.dirtyCount} fichier(s) modifié(s)` : 'arbre propre',
            snapshot.ahead > 0 ? `${snapshot.ahead} en avance` : null,
            snapshot.behind > 0 ? `${snapshot.behind} en retard` : null,
          ]
            .filter(Boolean)
            .join(' · ');
          appendLog({
            source: 'git',
            level: snapshot.dirtyCount > 0 || snapshot.behind > 0 ? 'warning' : 'success',
            title: `Git ${project.name} : ${summaryParts}`,
            projectId: project.id,
            projectName: project.name,
            command: 'git status --porcelain=v2 --branch',
            output:
              snapshot.modifiedFiles && snapshot.modifiedFiles.length > 0
                ? snapshot.modifiedFiles.join('\n')
                : snapshot.lastCommitHash
                  ? `Dernier commit : ${snapshot.lastCommitHash} ${snapshot.lastCommitSubject ?? ''}`
                  : undefined,
          });
        }

        return snapshot;
      } finally {
        setRunningCount((c) => Math.max(0, c - 1));
      }
    },
    [appendLog]
  );

  const handleGitAction = useCallback(
    async (
      project: RepoEntry,
      action: 'status' | 'fetch' | 'pull',
      onUpdateProject: (id: string, patch: Partial<RepoEntry>) => void
    ) => {
      setActiveProjectId(project.id);
      setOpen(true);
      setUnreadCount(0);

      const cliLabel =
        action === 'fetch'
          ? 'git fetch --all --prune'
          : action === 'pull'
            ? 'git pull --ff-only'
            : 'git status --short --branch';

      if (!project.localPath?.trim()) {
        appendLog({
          source: 'git',
          level: 'warning',
          title: `${project.name} — dossier local manquant pour ${cliLabel}`,
          projectId: project.id,
          projectName: project.name,
          command: cliLabel,
          output: 'Configure le chemin local du projet dans l’onglet Aperçu.',
          fallbackCopyCommand: cliLabel,
        });
        return false;
      }

      const copyCmd = `cd ${JSON.stringify(project.localPath)} && ${cliLabel}`;
      appendLog({
        source: 'git',
        level: 'info',
        title: `${project.name} — ${cliLabel}`,
        projectId: project.id,
        projectName: project.name,
        command: cliLabel,
      });

      setRunningCount((c) => c + 1);
      try {
        const res = await runLocalGitActionServer(project.localPath, action);
        if (res.error || !res.data) {
          appendLog({
            source: 'git',
            level: 'warning',
            title: `${project.name} — échec ${cliLabel}`,
            projectId: project.id,
            projectName: project.name,
            command: cliLabel,
            output: res.error || 'Action Git indisponible sur ce serveur.',
            fallbackCopyCommand: copyCmd,
          });
          return false;
        }

        const data = res.data;
        if (data.gitStatus?.isGitRepo) {
          const snapshot = toGitSnapshot(data.gitStatus);
          onUpdateProject(project.id, {
            gitBranch: snapshot.branch || project.gitBranch,
            localGit: snapshot,
          });
        }

        const combined = [data.stdout.trim(), data.stderr.trim()].filter(Boolean).join('\n');
        appendLog({
          source: 'git',
          level: data.ok ? 'success' : 'error',
          title: data.ok
            ? `${project.name} — ${cliLabel} réussi`
            : `${project.name} — ${cliLabel} en échec (code ${data.exitCode})`,
          projectId: project.id,
          projectName: project.name,
          command: data.command,
          output: combined || '(déjà à jour)',
          durationMs: data.durationMs,
          exitCode: data.exitCode,
          fallbackCopyCommand: data.ok ? undefined : copyCmd,
        });
        return data.ok;
      } finally {
        setRunningCount((c) => Math.max(0, c - 1));
      }
    },
    [appendLog]
  );

  const handleOpenLocalTool = useCallback(
    async (project: RepoEntry, target: 'vscode' | 'terminal' | 'folder') => {
      const label =
        target === 'vscode'
          ? 'VS Code'
          : target === 'terminal'
            ? 'Terminal système'
            : 'Explorateur de fichiers';

      if (!project.localPath?.trim()) {
        setActiveProjectId(project.id);
        setOpen(true);
        appendLog({
          source: 'system',
          level: 'warning',
          title: `${project.name} — chemin local requis pour ouvrir ${label}`,
          projectId: project.id,
          projectName: project.name,
          output: 'Ajoute le chemin du dossier sur ton PC dans la fiche projet.',
        });
        return;
      }

      const res = await openLocalToolServer(project.localPath, target);
      if (res.data?.ok) {
        appendLog({
          source: 'system',
          level: 'success',
          title: `${project.name} — ouvert dans ${label}`,
          projectId: project.id,
          projectName: project.name,
          output: res.data.message,
        });
        return;
      }

      const fallbackCmd =
        res.data?.fallbackCommand ??
        (target === 'vscode'
          ? `code ${JSON.stringify(project.localPath)}`
          : `cd ${JSON.stringify(project.localPath)}`);

      setActiveProjectId(project.id);
      setOpen(true);
      appendLog({
        source: 'system',
        level: 'warning',
        title: `${project.name} — ouverture ${label} non disponible à distance`,
        projectId: project.id,
        projectName: project.name,
        output: res.data?.message || res.error || 'Copie la commande ci-dessous pour l’ouvrir sur ton PC.',
        fallbackCopyCommand: fallbackCmd,
      });
    },
    [appendLog]
  );

  return {
    entries,
    open,
    activeProjectId,
    setActiveProjectId,
    sourceFilter,
    setSourceFilter,
    running: runningCount > 0,
    unreadCount,
    appendLog,
    openDrawer,
    closeDrawer,
    toggleDrawer,
    clearLogs,
    handleRunCommand,
    handleRefreshGitStatus,
    handleGitAction,
    handleOpenLocalTool,
  };
}
