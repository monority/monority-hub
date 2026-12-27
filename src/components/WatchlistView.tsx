import { useMemo, useState } from 'react';
import { Bell, Plus, Trash2 } from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { EmptyState } from '@monority/ui/empty-state';
import { IconButton } from '@monority/ui/icon-button';
import { Input } from '@monority/ui/input';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { Select } from '@monority/ui/select';
import { Tooltip } from '@monority/ui/tooltip';
import { daysUntil } from '../lib/audit';
import type { RepoEntry, WatchItem } from '../types';

interface WatchlistViewProps {
  items: WatchItem[];
  projects: RepoEntry[];
  onAdd: (item: Omit<WatchItem, 'id'>) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

const KIND_LABELS: Record<WatchItem['kind'], string> = {
  token: 'Token / PAT',
  domain: 'Domaine / SSL',
  release: 'Release',
  dependency: 'Dépendance',
  task: 'Tâche',
};

const KIND_TONES: Record<WatchItem['kind'], BadgeTone> = {
  token: 'warning',
  domain: 'info',
  release: 'accent',
  dependency: 'neutral',
  task: 'neutral',
};

export function WatchlistView({
  items,
  projects,
  onAdd,
  onToggle,
  onDelete,
}: WatchlistViewProps) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<WatchItem['kind']>('token');
  const [projectId, setProjectId] = useState<string>('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [showDone, setShowDone] = useState(false);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const visible = useMemo(() => {
    return items
      .filter((i) => (showDone ? true : !i.done))
      .sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return 0;
      });
  }, [items, showDone]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd({
      title: title.trim(),
      kind,
      projectId: projectId || undefined,
      dueDate: dueDate || undefined,
      notes: notes.trim() || undefined,
      done: false,
    });
    setTitle('');
    setDueDate('');
    setNotes('');
  };

  return (
    <div className="space-y-6">
      <PageHeader>
        <PageHeaderMain>
          <PageHeaderTitle>Veille &amp; Rappels</PageHeaderTitle>
          <PageHeaderDescription>
            Expirations de tokens GitHub/npm, noms de domaine, releases à pousser et vérifications récurrentes.
          </PageHeaderDescription>
        </PageHeaderMain>
        <PageHeaderActions>
          <Checkbox
            size="sm"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
            label="Afficher les éléments terminés"
          />
        </PageHeaderActions>
      </PageHeader>

      {/* Add Form */}
      <Card padding="md">
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <Input
              size="sm"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Renouveler token npm, renouveler monority.dev, publier v1.1…"
            />
          </div>
          <div className="sm:col-span-2">
            <Select
              size="sm"
              value={kind}
              onChange={(e) => setKind(e.target.value as WatchItem['kind'])}
              options={Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))}
            />
          </div>
          <div className="sm:col-span-3">
            <Select
              size="sm"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              options={[
                { value: '', label: 'Global (aucun projet)' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
          <div className="sm:col-span-2">
            <Input
              size="sm"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div className="sm:col-span-10">
            <Input
              size="sm"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes optionnelles…"
            />
          </div>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              size="sm"
              variant="primary"
              fullWidth
              iconLeading={<Plus className="h-3.5 w-3.5" />}
            >
              Ajouter
            </Button>
          </div>
        </form>
      </Card>

      {/* List */}
      <Card padding="none" className="overflow-hidden">
        {visible.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Bell className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
              title="Aucun rappel actif"
              description="Ajoute une échéance de domaine, token ou release à suivre."
            />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--mr-border-subtle)]">
            {visible.map((item) => {
              const days = daysUntil(item.dueDate);
              const dueLabel =
                days === null
                  ? null
                  : days < 0
                    ? `En retard (${Math.abs(days)} j)`
                    : days === 0
                      ? 'Aujourd’hui'
                      : `Dans ${days} j · ${item.dueDate}`;
              const dueTone: BadgeTone =
                days !== null && days <= 7
                  ? 'danger'
                  : days !== null && days <= 30
                    ? 'warning'
                    : 'neutral';

              return (
                <li
                  key={item.id}
                  className={`flex items-start justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--mr-bg-sunken)]/60 ${
                    item.done ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <Checkbox
                      size="sm"
                      checked={item.done}
                      onChange={() => onToggle(item.id)}
                      aria-label={`Terminer ${item.title}`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-sm font-medium ${
                            item.done
                              ? 'text-[var(--mr-text-tertiary)] line-through'
                              : 'text-[var(--mr-text-primary)]'
                          }`}
                        >
                          {item.title}
                        </span>
                        <Badge size="sm" tone={KIND_TONES[item.kind]}>
                          {KIND_LABELS[item.kind]}
                        </Badge>
                        {item.projectId && projectMap.get(item.projectId) && (
                          <Badge size="sm" variant="outline" tone="neutral">
                            {projectMap.get(item.projectId)}
                          </Badge>
                        )}
                      </div>
                      {item.notes && (
                        <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">
                          {item.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {dueLabel && (
                      <Badge size="sm" dot={!item.done} tone={item.done ? 'neutral' : dueTone}>
                        {dueLabel}
                      </Badge>
                    )}
                    <Tooltip content={`Supprimer ${item.title}`}>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        tone="danger"
                        onClick={() => onDelete(item.id)}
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
  );
}
