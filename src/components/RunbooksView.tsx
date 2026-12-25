import { useMemo, useState } from 'react';
import { Pin, Plus, Terminal, Trash2 } from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { CopyButton } from '@monority/ui/copy-button';
import { EmptyState } from '@monority/ui/empty-state';
import { Input } from '@monority/ui/input';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Textarea } from '@monority/ui/textarea';
import type { RepoEntry, RunbookCategory, RunbookCommand } from '../types';

interface RunbooksViewProps {
  runbooks: RunbookCommand[];
  projects: RepoEntry[];
  onAdd: (item: Omit<RunbookCommand, 'id'>) => void;
  onUpdate: (id: string, patch: Partial<RunbookCommand>) => void;
  onDelete: (id: string) => void;
}

const CAT_LABELS: Record<RunbookCategory, string> = {
  build: 'Build',
  release: 'Release',
  docker: 'Docker',
  dev: 'Dev local',
  maintenance: 'Maintenance',
};

export function RunbooksView({
  runbooks,
  projects,
  onAdd,
  onUpdate,
  onDelete,
}: RunbooksViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | RunbookCategory>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [command, setCommand] = useState('');
  const [category, setCategory] = useState<RunbookCategory>('build');
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runbooks
      .filter((r) => {
        if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
        if (projectFilter !== 'all' && (r.projectId || '') !== projectFilter) return false;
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
  }, [runbooks, categoryFilter, projectFilter, search, projectMap]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !command.trim()) return;
    onAdd({
      title: title.trim(),
      command: command.trim(),
      category,
      projectId: projectId || undefined,
      notes: notes.trim() || undefined,
      pinned: false,
    });
    setTitle('');
    setCommand('');
    setNotes('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
            Runbooks & Commandes rapides
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            Tes commandes de build, Docker, release et maintenance — copiables en un clic ici ou depuis Ctrl+K.
          </p>
        </div>

        <Button
          size="sm"
          variant="primary"
          iconLeading={<Plus className="h-3.5 w-3.5" />}
          onClick={() => setShowAdd((v) => !v)}
        >
          Nouvelle commande
        </Button>
      </div>

      {showAdd && (
        <Card padding="md">
          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <div className="sm:col-span-3">
              <Input
                size="sm"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Titre (ex. Build image Docker multi-arch)"
                required
              />
            </div>
            <div className="sm:col-span-1">
              <Select
                size="sm"
                value={category}
                onChange={(e) => setCategory(e.target.value as RunbookCategory)}
                options={(Object.keys(CAT_LABELS) as RunbookCategory[]).map((k) => ({
                  value: k,
                  label: CAT_LABELS[k],
                }))}
              />
            </div>
            <div className="sm:col-span-2">
              <Select
                size="sm"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={[
                  { value: '', label: 'Global (tous projets)' },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </div>
            <div className="sm:col-span-6">
              <Textarea
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                rows={2}
                required
                placeholder="Commande shell, npm, tauri ou docker…"
                className="font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-5">
              <Input
                size="sm"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Note / prérequis (optionnel)"
              />
            </div>
            <div>
              <Button type="submit" size="sm" variant="primary" fullWidth>
                Enregistrer
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Filters */}
      <Card padding="sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="min-w-[200px] flex-1 sm:max-w-xs">
              <SearchField
                size="sm"
                clearable
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
                placeholder="Chercher une commande…"
              />
            </div>
            <Select
              size="sm"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              options={[
                { value: 'all', label: 'Tous les projets' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>

          <SegmentedControl
            size="sm"
            value={categoryFilter}
            onValueChange={(v) => setCategoryFilter(v as 'all' | RunbookCategory)}
            options={[
              { value: 'all', label: 'Tout' },
              { value: 'build', label: 'Build' },
              { value: 'release', label: 'Release' },
              { value: 'docker', label: 'Docker' },
              { value: 'dev', label: 'Dev local' },
              { value: 'maintenance', label: 'Maintenance' },
            ]}
          />
        </div>
      </Card>

      {/* Command list */}
      <Card padding="none" className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Terminal className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
              title="Aucune commande correspondante"
              description="Ajoute une commande fréquente pour la copier en un clic."
            />
          </div>
        ) : (
          filtered.map((rb) => (
            <div key={rb.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-[var(--mr-text-primary)]">{rb.title}</span>
                    <span className="text-[var(--mr-text-tertiary)]">·</span>
                    <span className="text-[var(--mr-text-secondary)]">
                      {CAT_LABELS[rb.category]}
                    </span>
                    {rb.projectId && projectMap.get(rb.projectId) && (
                      <>
                        <span className="text-[var(--mr-text-tertiary)]">·</span>
                        <span className="text-[var(--mr-text-secondary)]">
                          {projectMap.get(rb.projectId)}
                        </span>
                      </>
                    )}
                  </div>
                  {rb.notes && (
                    <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">{rb.notes}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <CopyButton
                    value={rb.command}
                    label="Copier"
                    copiedLabel="Copié"
                    size="sm"
                    variant="outline"
                  />
                  <Button
                    size="sm"
                    variant={rb.pinned ? 'primary' : 'ghost'}
                    iconOnly
                    onClick={() => onUpdate(rb.id, { pinned: !rb.pinned })}
                    title={rb.pinned ? 'Désépingler' : 'Épingler en accès rapide'}
                    aria-label="Épingler"
                    iconLeading={<Pin className="h-3.5 w-3.5" />}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    tone="danger"
                    iconOnly
                    onClick={() => onDelete(rb.id)}
                    title="Supprimer"
                    aria-label="Supprimer"
                    iconLeading={<Trash2 className="h-3.5 w-3.5" />}
                  />
                </div>
              </div>

              <pre className="mt-2.5 overflow-x-auto rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] px-3 py-2 font-mono text-xs text-[var(--mr-text-primary)]">
                <code>{rb.command}</code>
              </pre>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
