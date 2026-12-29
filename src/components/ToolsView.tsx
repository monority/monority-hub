import { useMemo, useState } from 'react';
import {
  Bell,
  CalendarPlus,
  CopyPlus,
  Pencil,
  Pin,
  Play,
  Plus,
  Terminal,
  Trash2,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { CopyButton } from '@monority/ui/copy-button';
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
import { daysUntil } from '../lib/audit';
import type {
  RepoEntry,
  RunbookCategory,
  RunbookCommand,
  ToolsTab,
  WatchItem,
} from '../types';

interface ToolsViewProps {
  activeTab: ToolsTab;
  onChangeTab: (tab: ToolsTab) => void;
  runbooks: RunbookCommand[];
  watchlist: WatchItem[];
  projects: RepoEntry[];
  consoleRunning?: boolean;
  onAddRunbook: (item: Omit<RunbookCommand, 'id'>) => void;
  onUpdateRunbook: (id: string, patch: Partial<RunbookCommand>) => void;
  onDeleteRunbook: (id: string) => void;
  onAddWatch: (item: Omit<WatchItem, 'id'>) => void;
  onToggleWatch: (id: string) => void;
  onUpdateWatch: (id: string, patch: Partial<WatchItem>) => void;
  onDeleteWatch: (id: string) => void;
  onRunCommand: (project: RepoEntry | null, command: string, label?: string) => void;
  onOpenConsole: (projectId?: string) => void;
}

const CAT_LABELS: Record<RunbookCategory, string> = {
  build: 'Build',
  release: 'Release',
  docker: 'Docker',
  dev: 'Dev local',
  maintenance: 'Maintenance',
};

const WATCH_KIND_LABELS: Record<WatchItem['kind'], string> = {
  token: 'Token / PAT',
  domain: 'Domaine / SSL',
  release: 'Release',
  dependency: 'Dépendance',
  task: 'Tâche',
};

const QUICK_PRESETS: Array<{ label: string; command: string; category: RunbookCategory }> = [
  { label: 'Git status & pull', command: 'git status -sb && git pull --ff-only', category: 'dev' },
  { label: 'Installer déps', command: 'npm install', category: 'dev' },
  { label: 'Build projet', command: 'npm run build', category: 'build' },
  { label: 'Lancer tests', command: 'npm test', category: 'build' },
  { label: 'Vérifier MAJ npm', command: 'npm outdated', category: 'maintenance' },
  { label: 'Audit npm', command: 'npm audit --omit=dev', category: 'maintenance' },
];

function addDaysIso(baseDateStr: string | undefined, daysToAdd: number): string {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  let base = today;
  if (baseDateStr) {
    const parsed = new Date(`${baseDateStr}T12:00:00`);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > today.getTime()) {
      base = parsed;
    }
  }
  const next = new Date(base.getTime() + daysToAdd * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export function ToolsView({
  activeTab,
  onChangeTab,
  runbooks,
  watchlist,
  projects,
  consoleRunning = false,
  onAddRunbook,
  onUpdateRunbook,
  onDeleteRunbook,
  onAddWatch,
  onToggleWatch,
  onUpdateWatch,
  onDeleteWatch,
  onRunCommand,
  onOpenConsole,
}: ToolsViewProps) {
  // Runbooks state
  const [rbSearch, setRbSearch] = useState('');
  const [rbCategory, setRbCategory] = useState<'all' | RunbookCategory>('all');
  const [targetProjectId, setTargetProjectId] = useState<string>(
    () => projects.find((p) => Boolean(p.localPath))?.id ?? projects[0]?.id ?? ''
  );

  // Create / Edit Runbook modal
  const [rbModalOpen, setRbModalOpen] = useState(false);
  const [editingRbId, setEditingRbId] = useState<string | null>(null);
  const [rbTitle, setRbTitle] = useState('');
  const [rbCommand, setRbCommand] = useState('');
  const [rbCatInput, setRbCatInput] = useState<RunbookCategory>('build');
  const [rbProjectId, setRbProjectId] = useState('');
  const [rbNotes, setRbNotes] = useState('');

  // Watchlist state + 1-line quick add
  const [showDone, setShowDone] = useState(false);
  const [quickWatchTitle, setQuickWatchTitle] = useState('');
  const [quickWatchDays, setQuickWatchDays] = useState<number | null>(7);
  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [wTitle, setWTitle] = useState('');
  const [wKind, setWKind] = useState<WatchItem['kind']>('token');
  const [wProjectId, setWProjectId] = useState('');
  const [wDueDate, setWDueDate] = useState('');
  const [wNotes, setWNotes] = useState('');

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const activeTargetProject = useMemo(() => {
    if (targetProjectId && projectMap.has(targetProjectId)) {
      return projectMap.get(targetProjectId) ?? null;
    }
    return projects.find((p) => Boolean(p.localPath)) ?? projects[0] ?? null;
  }, [targetProjectId, projectMap, projects]);

  const filteredRunbooks = useMemo(() => {
    const q = rbSearch.trim().toLowerCase();
    return runbooks
      .filter((r) => {
        if (rbCategory !== 'all' && r.category !== rbCategory) return false;
        if (q) {
          const pName = r.projectId ? projectMap.get(r.projectId)?.name.toLowerCase() ?? '' : '';
          return (
            r.title.toLowerCase().includes(q) ||
            r.command.toLowerCase().includes(q) ||
            (r.notes ?? '').toLowerCase().includes(q) ||
            pName.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [runbooks, rbCategory, rbSearch, projectMap]);

  const openWatchCount = useMemo(() => watchlist.filter((w) => !w.done).length, [watchlist]);

  const visibleWatchlist = useMemo(() => {
    return watchlist
      .filter((i) => (showDone ? true : !i.done))
      .sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return 0;
      });
  }, [watchlist, showDone]);

  const openCreateRunbookModal = () => {
    setEditingRbId(null);
    setRbTitle('');
    setRbCommand('');
    setRbCatInput('build');
    setRbProjectId(activeTargetProject?.id ?? '');
    setRbNotes('');
    setRbModalOpen(true);
  };

  const openEditRunbookModal = (rb: RunbookCommand) => {
    setEditingRbId(rb.id);
    setRbTitle(rb.title);
    setRbCommand(rb.command);
    setRbCatInput(rb.category);
    setRbProjectId(rb.projectId ?? '');
    setRbNotes(rb.notes ?? '');
    setRbModalOpen(true);
  };

  const handleDuplicateRunbook = (rb: RunbookCommand) => {
    onAddRunbook({
      title: `${rb.title} (copie)`,
      command: rb.command,
      category: rb.category,
      projectId: rb.projectId,
      notes: rb.notes,
      pinned: false,
    });
  };

  const handleSubmitRunbook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rbTitle.trim() || !rbCommand.trim()) return;
    if (editingRbId) {
      onUpdateRunbook(editingRbId, {
        title: rbTitle.trim(),
        command: rbCommand.trim(),
        category: rbCatInput,
        projectId: rbProjectId || undefined,
        notes: rbNotes.trim() || undefined,
      });
    } else {
      onAddRunbook({
        title: rbTitle.trim(),
        command: rbCommand.trim(),
        category: rbCatInput,
        projectId: rbProjectId || undefined,
        notes: rbNotes.trim() || undefined,
        pinned: false,
      });
    }
    setEditingRbId(null);
    setRbTitle('');
    setRbCommand('');
    setRbNotes('');
    setRbModalOpen(false);
  };

  const handleQuickAddWatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickWatchTitle.trim()) return;
    onAddWatch({
      title: quickWatchTitle.trim(),
      kind: 'task',
      dueDate: quickWatchDays !== null ? addDaysIso(undefined, quickWatchDays) : undefined,
      done: false,
    });
    setQuickWatchTitle('');
  };

  const handleSubmitWatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wTitle.trim()) return;
    onAddWatch({
      title: wTitle.trim(),
      kind: wKind,
      projectId: wProjectId || undefined,
      dueDate: wDueDate || undefined,
      notes: wNotes.trim() || undefined,
      done: false,
    });
    setWTitle('');
    setWDueDate('');
    setWNotes('');
    setWatchModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader size="sm">
        <PageHeaderMain>
          <PageHeaderTitle>Outils</PageHeaderTitle>
          <PageHeaderDescription>
            Actions rapides dans la console intégrée, runbooks réutilisables et rappels d’échéances.
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          <Button
            size="sm"
            variant="outline"
            iconLeading={<Terminal className="h-3.5 w-3.5" />}
            onClick={() => onOpenConsole(activeTargetProject?.id)}
          >
            Console
          </Button>
          {activeTab === 'runbooks' ? (
            <Button
              size="sm"
              variant="primary"
              iconLeading={<Plus className="h-3.5 w-3.5" />}
              onClick={openCreateRunbookModal}
            >
              Nouvelle commande
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              iconLeading={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setWatchModalOpen(true)}
            >
              Rappel détaillé
            </Button>
          )}
        </PageHeaderActions>
      </PageHeader>

      <div className="border-b border-[var(--mr-border-subtle)]">
        <Tabs
          size="sm"
          variant="flush"
          value={activeTab}
          onValueChange={(v) => onChangeTab(v as ToolsTab)}
          items={[
            { value: 'runbooks', label: `Runbooks (${runbooks.length})` },
            { value: 'watchlist', label: `Veille & Rappels (${openWatchCount})` },
          ]}
        />
      </div>

      {/* TAB 1: RUNBOOKS & QUICK PRESETS */}
      {activeTab === 'runbooks' && (
        <div className="space-y-4">
          {/* 1-Click Quick Command Presets */}
          <Card padding="md" className="space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xs font-semibold text-[var(--mr-text-primary)]">
                  Commandes rapides (1 clic)
                </h2>
                <p className="text-xs text-[var(--mr-text-tertiary)]">
                  Exécute directement dans la console sur le projet choisi.
                </p>
              </div>
              {projects.length > 0 && (
                <div className="w-56">
                  <Select
                    size="sm"
                    aria-label="Projet cible pour les commandes rapides"
                    value={activeTargetProject?.id ?? ''}
                    onChange={(e) => setTargetProjectId(e.target.value)}
                    options={projects.map((p) => ({
                      value: p.id,
                      label: p.localPath ? p.name : `${p.name} (sans dossier)`,
                    }))}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {QUICK_PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  size="sm"
                  variant="outline"
                  disabled={consoleRunning}
                  iconLeading={<Play className="h-3 w-3" />}
                  onClick={() =>
                    onRunCommand(activeTargetProject, preset.command, preset.label)
                  }
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </Card>

          {/* Search & Category Filter */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="w-64">
              <SearchField
                size="sm"
                clearable
                value={rbSearch}
                onChange={(e) => setRbSearch(e.target.value)}
                onClear={() => setRbSearch('')}
                placeholder="Chercher une commande…"
              />
            </div>

            <SegmentedControl
              size="sm"
              value={rbCategory}
              onValueChange={(v) => setRbCategory(v as 'all' | RunbookCategory)}
              options={[
                { value: 'all', label: 'Tout' },
                { value: 'build', label: 'Build' },
                { value: 'release', label: 'Release' },
                { value: 'docker', label: 'Docker' },
                { value: 'dev', label: 'Dev' },
                { value: 'maintenance', label: 'Maintenance' },
              ]}
            />
          </div>

          <Card padding="none" className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden">
            {filteredRunbooks.length === 0 ? (
              <div className="p-10">
                <EmptyState
                  icon={<Terminal className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                  title="Aucune commande"
                  description="Ajoute une commande fréquente pour l’exécuter ou la copier en un clic."
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      iconLeading={<Plus className="h-3.5 w-3.5" />}
                      onClick={openCreateRunbookModal}
                    >
                      Nouvelle commande
                    </Button>
                  }
                />
              </div>
            ) : (
              filteredRunbooks.map((rb) => {
                const linkedProject = rb.projectId ? projectMap.get(rb.projectId) ?? null : null;
                const execProject = linkedProject ?? activeTargetProject;
                const meta = [CAT_LABELS[rb.category], linkedProject?.name, rb.pinned ? 'Épinglée' : null]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={rb.id} className="space-y-2.5 px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--mr-text-primary)]">
                          {rb.title}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--mr-text-tertiary)]">
                          {meta}
                          {rb.notes ? ` · ${rb.notes}` : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={consoleRunning}
                          iconLeading={<Play className="h-3 w-3" />}
                          onClick={() => onRunCommand(execProject, rb.command, rb.title)}
                        >
                          Exécuter
                        </Button>
                        <CopyButton
                          value={rb.command}
                          label="Copier"
                          copiedLabel="Copié"
                          size="sm"
                          variant="outline"
                        />
                        <Tooltip content="Modifier">
                          <IconButton
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditRunbookModal(rb)}
                            label={`Modifier ${rb.title}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip content="Dupliquer">
                          <IconButton
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDuplicateRunbook(rb)}
                            label={`Dupliquer ${rb.title}`}
                          >
                            <CopyPlus className="h-3.5 w-3.5" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip content={rb.pinned ? 'Désépingler' : 'Épingler sur l’Accueil'}>
                          <IconButton
                            size="sm"
                            variant={rb.pinned ? 'secondary' : 'ghost'}
                            onClick={() => onUpdateRunbook(rb.id, { pinned: !rb.pinned })}
                            label={rb.pinned ? 'Désépingler' : 'Épingler'}
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip content="Supprimer">
                          <IconButton
                            size="sm"
                            variant="ghost"
                            tone="danger"
                            onClick={() => onDeleteRunbook(rb.id)}
                            label="Supprimer cette commande"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </Tooltip>
                      </div>
                    </div>

                    <pre className="overflow-x-auto rounded-md border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/70 px-3 py-2 font-mono text-xs text-[var(--mr-text-primary)]">
                      <code>{rb.command}</code>
                    </pre>
                  </div>
                );
              })
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: WATCHLIST & RAPPELS */}
      {activeTab === 'watchlist' && (
        <div className="space-y-4">
          {/* 1-Line Quick Add Reminder Bar */}
          <Card padding="sm">
            <form
              onSubmit={handleQuickAddWatch}
              className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
            >
              <div className="flex-1">
                <Input
                  size="sm"
                  value={quickWatchTitle}
                  onChange={(e) => setQuickWatchTitle(e.target.value)}
                  placeholder="Ajout rapide : ex. Renouveler token GitHub, vérifier SSL…"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: 'Demain', days: 1 },
                  { label: '+7 j', days: 7 },
                  { label: '+30 j', days: 30 },
                  { label: 'Sans date', days: null },
                ].map((opt) => {
                  const active = quickWatchDays === opt.days;
                  return (
                    <Button
                      key={opt.label}
                      type="button"
                      size="sm"
                      variant={active ? 'secondary' : 'ghost'}
                      onClick={() => setQuickWatchDays(opt.days)}
                    >
                      {opt.label}
                    </Button>
                  );
                })}
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  disabled={!quickWatchTitle.trim()}
                  iconLeading={<CalendarPlus className="h-3.5 w-3.5" />}
                >
                  Ajouter
                </Button>
              </div>
            </form>
          </Card>

          <div className="flex items-center justify-end">
            <Checkbox
              size="sm"
              checked={showDone}
              onChange={(e) => setShowDone(e.target.checked)}
              label="Afficher les rappels terminés"
            />
          </div>

          <Card padding="none" className="overflow-hidden">
            {visibleWatchlist.length === 0 ? (
              <div className="p-10">
                <EmptyState
                  icon={<Bell className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
                  title="Aucun rappel en cours"
                  description="Utilise la barre rapide ci-dessus ou ajoute un rappel détaillé lié à un projet."
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      iconLeading={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => setWatchModalOpen(true)}
                    >
                      Rappel détaillé
                    </Button>
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--mr-border-subtle)]">
                {visibleWatchlist.map((item) => {
                  const days = daysUntil(item.dueDate);
                  const projName = item.projectId ? projectMap.get(item.projectId)?.name : undefined;
                  const meta = [WATCH_KIND_LABELS[item.kind], projName, item.notes]
                    .filter(Boolean)
                    .join(' · ');

                  const isUrgent = !item.done && days !== null && days <= 30;
                  const dueTone: BadgeTone =
                    days !== null && days <= 7 ? 'danger' : 'warning';
                  const dueLabel =
                    days === null
                      ? null
                      : days < 0
                        ? `En retard (${Math.abs(days)} j)`
                        : days === 0
                          ? 'Aujourd’hui'
                          : `Dans ${days} j`;

                  return (
                    <li
                      key={item.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--mr-bg-sunken)]/45 ${
                        item.done ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <Checkbox
                          size="sm"
                          checked={item.done}
                          onChange={() => onToggleWatch(item.id)}
                          aria-label={`Terminer ${item.title}`}
                        />
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-medium ${
                              item.done
                                ? 'text-[var(--mr-text-tertiary)] line-through'
                                : 'text-[var(--mr-text-primary)]'
                            }`}
                          >
                            {item.title}
                          </p>
                          {meta && (
                            <p className="mt-0.5 truncate text-xs text-[var(--mr-text-tertiary)]">
                              {meta}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {!item.done && (
                          <div className="flex items-center gap-0.5">
                            {[1, 7, 30].map((d) => (
                              <Tooltip key={d} content={`Reporter de +${d} jour${d > 1 ? 's' : ''}`}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateWatch(item.id, {
                                      dueDate: addDaysIso(item.dueDate, d),
                                    })
                                  }
                                  className="rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--mr-text-tertiary)] transition-colors hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]"
                                >
                                  +{d}j
                                </button>
                              </Tooltip>
                            ))}
                          </div>
                        )}

                        {dueLabel &&
                          (isUrgent ? (
                            <Badge size="sm" variant="subtle" tone={dueTone}>
                              {dueLabel}
                            </Badge>
                          ) : (
                            <span className="font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                              {item.dueDate}
                            </span>
                          ))}

                        <Tooltip content="Supprimer">
                          <IconButton
                            size="sm"
                            variant="ghost"
                            tone="danger"
                            onClick={() => onDeleteWatch(item.id)}
                            label={`Supprimer ${item.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </Tooltip>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Create / Edit Runbook Modal */}
      <Modal
        open={rbModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setRbModalOpen(false);
            setEditingRbId(null);
          }
        }}
        onClose={() => {
          setRbModalOpen(false);
          setEditingRbId(null);
        }}
        title={editingRbId ? 'Modifier la commande' : 'Nouvelle commande'}
        description="Enregistre une commande récurrente pour l’exécuter dans la console ou la copier en un clic."
      >
        <form onSubmit={handleSubmitRunbook} className="space-y-4">
          <Input
            label="Titre"
            size="sm"
            required
            value={rbTitle}
            onChange={(e) => setRbTitle(e.target.value)}
            placeholder="Ex. Build binaire portable Tauri"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Catégorie"
              size="sm"
              value={rbCatInput}
              onChange={(e) => setRbCatInput(e.target.value as RunbookCategory)}
              options={(Object.keys(CAT_LABELS) as RunbookCategory[]).map((k) => ({
                value: k,
                label: CAT_LABELS[k],
              }))}
            />
            <Select
              label="Projet lié"
              size="sm"
              value={rbProjectId}
              onChange={(e) => setRbProjectId(e.target.value)}
              options={[
                { value: '', label: 'Global (projet actif de la console)' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
          <Textarea
            label="Commande"
            rows={3}
            required
            value={rbCommand}
            onChange={(e) => setRbCommand(e.target.value)}
            placeholder="npm run build && npm test"
            className="font-mono text-xs"
          />
          <Input
            label="Note (optionnel)"
            size="sm"
            value={rbNotes}
            onChange={(e) => setRbNotes(e.target.value)}
            placeholder="Prérequis ou contexte…"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setRbModalOpen(false);
                setEditingRbId(null);
              }}
            >
              Annuler
            </Button>
            <Button type="submit" size="sm" variant="primary">
              {editingRbId ? 'Mettre à jour' : 'Enregistrer'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Watch Item Modal */}
      <Modal
        open={watchModalOpen}
        onOpenChange={(next) => {
          if (!next) setWatchModalOpen(false);
        }}
        onClose={() => setWatchModalOpen(false)}
        title="Nouveau rappel détaillé"
        description="Suis une expiration de token, un renouvellement de domaine ou une tâche planifiée."
      >
        <form onSubmit={handleSubmitWatch} className="space-y-4">
          <Input
            label="Intitulé"
            size="sm"
            required
            value={wTitle}
            onChange={(e) => setWTitle(e.target.value)}
            placeholder="Ex. Renouveler token GitHub PAT"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Type"
              size="sm"
              value={wKind}
              onChange={(e) => setWKind(e.target.value as WatchItem['kind'])}
              options={Object.entries(WATCH_KIND_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Input
              label="Échéance (optionnel)"
              size="sm"
              type="date"
              value={wDueDate}
              onChange={(e) => setWDueDate(e.target.value)}
            />
          </div>
          <Select
            label="Projet lié"
            size="sm"
            value={wProjectId}
            onChange={(e) => setWProjectId(e.target.value)}
            options={[
              { value: '', label: 'Global (aucun projet)' },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <Input
            label="Notes (optionnel)"
            size="sm"
            value={wNotes}
            onChange={(e) => setWNotes(e.target.value)}
            placeholder="Détails supplémentaires…"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setWatchModalOpen(false)}
            >
              Annuler
            </Button>
            <Button type="submit" size="sm" variant="primary">
              Ajouter le rappel
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
