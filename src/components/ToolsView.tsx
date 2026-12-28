import { useMemo, useState } from 'react';
import { Bell, Pin, Plus, Terminal, Trash2 } from 'lucide-react';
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
  onAddRunbook: (item: Omit<RunbookCommand, 'id'>) => void;
  onUpdateRunbook: (id: string, patch: Partial<RunbookCommand>) => void;
  onDeleteRunbook: (id: string) => void;
  onAddWatch: (item: Omit<WatchItem, 'id'>) => void;
  onToggleWatch: (id: string) => void;
  onDeleteWatch: (id: string) => void;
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

export function ToolsView({
  activeTab,
  onChangeTab,
  runbooks,
  watchlist,
  projects,
  onAddRunbook,
  onUpdateRunbook,
  onDeleteRunbook,
  onAddWatch,
  onToggleWatch,
  onDeleteWatch,
}: ToolsViewProps) {
  // Runbooks state
  const [rbSearch, setRbSearch] = useState('');
  const [rbCategory, setRbCategory] = useState<'all' | RunbookCategory>('all');
  const [rbModalOpen, setRbModalOpen] = useState(false);
  const [rbTitle, setRbTitle] = useState('');
  const [rbCommand, setRbCommand] = useState('');
  const [rbCatInput, setRbCatInput] = useState<RunbookCategory>('build');
  const [rbProjectId, setRbProjectId] = useState('');
  const [rbNotes, setRbNotes] = useState('');

  // Watchlist state
  const [showDone, setShowDone] = useState(false);
  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [wTitle, setWTitle] = useState('');
  const [wKind, setWKind] = useState<WatchItem['kind']>('token');
  const [wProjectId, setWProjectId] = useState('');
  const [wDueDate, setWDueDate] = useState('');
  const [wNotes, setWNotes] = useState('');

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const filteredRunbooks = useMemo(() => {
    const q = rbSearch.trim().toLowerCase();
    return runbooks
      .filter((r) => {
        if (rbCategory !== 'all' && r.category !== rbCategory) return false;
        if (q) {
          const pName = r.projectId ? projectMap.get(r.projectId)?.toLowerCase() ?? '' : '';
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

  const handleSubmitRunbook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rbTitle.trim() || !rbCommand.trim()) return;
    onAddRunbook({
      title: rbTitle.trim(),
      command: rbCommand.trim(),
      category: rbCatInput,
      projectId: rbProjectId || undefined,
      notes: rbNotes.trim() || undefined,
      pinned: false,
    });
    setRbTitle('');
    setRbCommand('');
    setRbNotes('');
    setRbModalOpen(false);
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
    <div className="space-y-6">
      <PageHeader>
        <PageHeaderMain>
          <PageHeaderTitle>Outils</PageHeaderTitle>
          <PageHeaderDescription>
            Commandes récurrentes copiables en un clic et rappels d’échéances.
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          {activeTab === 'runbooks' ? (
            <Button
              size="sm"
              variant="primary"
              iconLeading={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setRbModalOpen(true)}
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
              Nouveau rappel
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

      {/* TAB 1: RUNBOOKS */}
      {activeTab === 'runbooks' && (
        <div className="space-y-4">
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
                  description="Ajoute une commande fréquente pour la copier ici ou depuis Ctrl+K."
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      iconLeading={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => setRbModalOpen(true)}
                    >
                      Nouvelle commande
                    </Button>
                  }
                />
              </div>
            ) : (
              filteredRunbooks.map((rb) => {
                const projName = rb.projectId ? projectMap.get(rb.projectId) : undefined;
                const meta = [CAT_LABELS[rb.category], projName, rb.pinned ? 'Épinglée' : null]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={rb.id} className="space-y-2.5 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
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
                        <CopyButton
                          value={rb.command}
                          label="Copier"
                          copiedLabel="Copié"
                          size="sm"
                          variant="outline"
                        />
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
                  description="Ajoute une expiration de token, un renouvellement de domaine ou une tâche à ne pas oublier."
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      iconLeading={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => setWatchModalOpen(true)}
                    >
                      Nouveau rappel
                    </Button>
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--mr-border-subtle)]">
                {visibleWatchlist.map((item) => {
                  const days = daysUntil(item.dueDate);
                  const projName = item.projectId ? projectMap.get(item.projectId) : undefined;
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
                      className={`flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--mr-bg-sunken)]/45 ${
                        item.done ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-3">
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

                      <div className="flex shrink-0 items-center gap-3">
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

      {/* Create Runbook Modal */}
      <Modal
        open={rbModalOpen}
        onOpenChange={(next) => {
          if (!next) setRbModalOpen(false);
        }}
        onClose={() => setRbModalOpen(false)}
        title="Nouvelle commande"
        description="Enregistre une commande récurrente pour la copier en un clic."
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
                { value: '', label: 'Global (tous projets)' },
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
            placeholder="npm run tauri:build"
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
              onClick={() => setRbModalOpen(false)}
            >
              Annuler
            </Button>
            <Button type="submit" size="sm" variant="primary">
              Enregistrer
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
        title="Nouveau rappel"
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
