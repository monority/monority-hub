import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Code2,
  FolderOpen,
  GitBranch,
  Play,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { CopyButton } from '@monority/ui/copy-button';
import { IconButton } from '@monority/ui/icon-button';
import { Select } from '@monority/ui/select';
import { Spinner } from '@monority/ui/spinner';
import { Tooltip } from '@monority/ui/tooltip';
import type { ConsoleEntry, ConsoleLevel, ConsoleSource, RepoEntry } from '../types';

interface TerminalDrawerProps {
  open: boolean;
  entries: ConsoleEntry[];
  projects: RepoEntry[];
  activeProjectId: string;
  sourceFilter: 'all' | ConsoleSource;
  running: boolean;
  onClose: () => void;
  onClear: () => void;
  onChangeProjectId: (projectId: string) => void;
  onChangeSourceFilter: (filter: 'all' | ConsoleSource) => void;
  onRunCommand: (project: RepoEntry | null, command: string, label?: string) => void;
  onGitAction: (project: RepoEntry, action: 'status' | 'fetch' | 'pull') => void;
  onOpenLocalTool: (project: RepoEntry, target: 'vscode' | 'terminal' | 'folder') => void;
}

const SOURCE_TABS: Array<{ value: 'all' | ConsoleSource; label: string }> = [
  { value: 'all', label: 'Tout' },
  { value: 'sync', label: 'Synchro' },
  { value: 'git', label: 'Git' },
  { value: 'command', label: 'Commandes' },
  { value: 'services', label: 'Services' },
];

const SOURCE_LABELS: Record<ConsoleSource, string> = {
  sync: 'Synchro',
  git: 'Git',
  command: 'Commande',
  services: 'Services',
  system: 'Système',
};

const LEVEL_STYLES: Record<ConsoleLevel, { label: string; className: string }> = {
  info: { label: 'INFO', className: 'text-[var(--mr-text-tertiary)]' },
  success: { label: 'OK', className: 'text-emerald-600 dark:text-emerald-400' },
  warning: { label: 'ALERTE', className: 'text-amber-600 dark:text-amber-400' },
  error: { label: 'ERREUR', className: 'text-rose-600 dark:text-rose-400' },
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

export function TerminalDrawer({
  open,
  entries,
  projects,
  activeProjectId,
  sourceFilter,
  running,
  onClose,
  onClear,
  onChangeProjectId,
  onChangeSourceFilter,
  onRunCommand,
  onGitAction,
  onOpenLocalTool,
}: TerminalDrawerProps) {
  const [expanded, setExpanded] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const selectedProject = useMemo(() => {
    if (activeProjectId) {
      const found = projects.find((p) => p.id === activeProjectId);
      if (found) return found;
    }
    return projects.find((p) => Boolean(p.localPath)) ?? projects[0] ?? null;
  }, [projects, activeProjectId]);

  const filteredEntries = useMemo(() => {
    if (sourceFilter === 'all') return entries;
    return entries.filter((e) => e.source === sourceFilter);
  }, [entries, sourceFilter]);

  const fullLogText = useMemo(() => {
    return filteredEntries
      .map((e) => {
        const lvl = LEVEL_STYLES[e.level] ?? LEVEL_STYLES.info;
        const src = SOURCE_LABELS[e.source] ?? 'Système';
        const header = `[${formatTime(e.timestamp)}] [${lvl.label}] [${src}]${e.projectName ? ` [${e.projectName}]` : ''} ${e.title}`;
        const cmd = e.command ? `\n$ ${e.command}` : '';
        const out = e.output ? `\n${e.output}` : '';
        return `${header}${cmd}${out}`;
      })
      .join('\n\n');
  }, [filteredEntries]);

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, filteredEntries.length]);

  if (!open) return null;

  return (
    <section
      aria-label="Terminal et journal d’activité"
      className={`flex shrink-0 flex-col border-t border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)] transition-[height] duration-150 ${
        expanded ? 'h-[400px]' : 'h-[248px]'
      }`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mr-border-subtle)] px-4 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--mr-accent-solid)]" />
            <span className="text-xs font-semibold text-[var(--mr-text-primary)]">
              Console
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--mr-text-tertiary)]">
              {filteredEntries.length}
            </span>
            {running && <Spinner size="sm" label="Exécution en cours" />}
          </div>

          <div className="hidden h-4 w-px bg-[var(--mr-border-subtle)] sm:block" />

          {/* Source Filter Tabs */}
          <div className="flex items-center gap-0.5 rounded-md bg-[var(--mr-bg-sunken)] p-0.5">
            {SOURCE_TABS.map((tab) => {
              const active = sourceFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => onChangeSourceFilter(tab.value)}
                  className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--mr-bg-surface)] text-[var(--mr-text-primary)] shadow-xs'
                      : 'text-[var(--mr-text-tertiary)] hover:text-[var(--mr-text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {filteredEntries.length > 0 && (
            <CopyButton
              value={fullLogText}
              label="Copier le log"
              copiedLabel="Log copié"
              size="sm"
              variant="ghost"
            />
          )}
          <Tooltip content="Effacer le journal" side="top">
            <IconButton
              size="sm"
              variant="ghost"
              label="Effacer le journal"
              onClick={onClear}
              disabled={entries.length === 0}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconButton>
          </Tooltip>
          <Tooltip content={expanded ? 'Réduire la hauteur' : 'Agrandir la console'} side="top">
            <IconButton
              size="sm"
              variant="ghost"
              label={expanded ? 'Réduire la hauteur' : 'Agrandir la console'}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </IconButton>
          </Tooltip>
          <Tooltip content="Fermer (Ctrl+`)" side="top">
            <IconButton
              size="sm"
              variant="ghost"
              label="Fermer la console"
              onClick={onClose}
            >
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      {/* Quick Action Bar for Target Project */}
      {projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/55 px-4 py-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <div className="w-44">
              <Select
                size="sm"
                aria-label="Projet cible de la console"
                value={selectedProject?.id ?? ''}
                onChange={(e) => onChangeProjectId(e.target.value)}
                options={projects.map((p) => ({
                  value: p.id,
                  label: p.localPath ? p.name : `${p.name} (sans dossier)`,
                }))}
              />
            </div>

            {selectedProject && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={running}
                  iconLeading={<GitBranch className="h-3 w-3" />}
                  onClick={() => onGitAction(selectedProject, 'status')}
                >
                  git status
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={running}
                  onClick={() => onGitAction(selectedProject, 'fetch')}
                >
                  git fetch
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={running}
                  onClick={() => onGitAction(selectedProject, 'pull')}
                >
                  git pull
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={running}
                  iconLeading={<Play className="h-3 w-3" />}
                  onClick={() =>
                    onRunCommand(selectedProject, 'npm outdated', `npm outdated (${selectedProject.name})`)
                  }
                >
                  npm outdated
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={running}
                  iconLeading={<Play className="h-3 w-3" />}
                  onClick={() =>
                    onRunCommand(selectedProject, 'npm test', `npm test (${selectedProject.name})`)
                  }
                >
                  npm test
                </Button>
              </>
            )}
          </div>

          {selectedProject && (
            <div className="flex shrink-0 items-center gap-1">
              <Tooltip content="Ouvrir dans VS Code" side="top">
                <IconButton
                  size="sm"
                  variant="ghost"
                  label="Ouvrir dans VS Code"
                  onClick={() => onOpenLocalTool(selectedProject, 'vscode')}
                >
                  <Code2 className="h-3.5 w-3.5" />
                </IconButton>
              </Tooltip>
              <Tooltip content="Ouvrir le terminal système" side="top">
                <IconButton
                  size="sm"
                  variant="ghost"
                  label="Ouvrir le terminal système"
                  onClick={() => onOpenLocalTool(selectedProject, 'terminal')}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                </IconButton>
              </Tooltip>
            </div>
          )}
        </div>
      )}

      {/* Live Output Viewport */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--mr-bg-canvas)] px-4 py-3 font-mono text-xs"
      >
        {filteredEntries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-[var(--mr-text-tertiary)]">
            <p className="font-sans text-xs font-medium text-[var(--mr-text-secondary)]">
              Aucune activité enregistrée
            </p>
            <p className="font-sans text-xs">
              Lance une synchronisation, un test de service ou une commande rapide ci-dessus pour suivre les détails en direct.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredEntries.map((entry) => {
              const lvl = LEVEL_STYLES[entry.level] ?? LEVEL_STYLES.info;
              const srcLabel = SOURCE_LABELS[entry.source] ?? 'Système';
              return (
                <div
                  key={entry.id}
                  className="border-b border-[var(--mr-border-subtle)]/70 pb-2.5 last:border-b-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                      <span className="tabular-nums text-[11px] text-[var(--mr-text-tertiary)]">
                        {formatTime(entry.timestamp)}
                      </span>
                      <span className={`text-[11px] font-semibold ${lvl.className}`}>
                        {lvl.label}
                      </span>
                      <span className="text-[11px] text-[var(--mr-text-tertiary)]">
                        {srcLabel}
                        {entry.projectName ? ` · ${entry.projectName}` : ''}
                      </span>
                      <span className="font-sans text-xs font-medium text-[var(--mr-text-primary)]">
                        {entry.title}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-[var(--mr-text-tertiary)]">
                      {typeof entry.exitCode === 'number' && (
                        <span>code {entry.exitCode}</span>
                      )}
                      {typeof entry.durationMs === 'number' && (
                        <span>{entry.durationMs} ms</span>
                      )}
                    </div>
                  </div>

                  {entry.command && (
                    <p className="mt-1 select-all text-[11px] text-[var(--mr-accent-solid)]">
                      $ {entry.command}
                    </p>
                  )}

                  {entry.output && (
                    <pre className="mt-1.5 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/70 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--mr-text-secondary)]">
                      {entry.output}
                    </pre>
                  )}

                  {entry.fallbackCopyCommand && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <code className="max-w-full truncate rounded border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-surface)] px-2 py-0.5 text-[11px] text-[var(--mr-text-primary)]">
                        {entry.fallbackCopyCommand}
                      </code>
                      <CopyButton
                        value={entry.fallbackCopyCommand}
                        label="Copier la commande"
                        copiedLabel="Copié"
                        size="sm"
                        variant="outline"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
