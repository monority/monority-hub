import { useMemo, useState } from 'react';
import { Check, Copy, Pin, Plus, Search, Terminal, Trash2 } from 'lucide-react';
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
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const handleCopy = async (rb: RunbookCommand) => {
    try {
      await navigator.clipboard.writeText(rb.command);
      setCopiedId(rb.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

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
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Runbooks & Commandes rapides
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Tes commandes de build, Docker, release et maintenance — copiables en un clic ici ou depuis Ctrl+K.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Nouvelle commande</span>
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-6 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre (ex. Build image Docker multi-arch)"
            required
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-3 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as RunbookCategory)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-1 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {(Object.keys(CAT_LABELS) as RunbookCategory[]).map((k) => (
              <option key={k} value={k}>
                {CAT_LABELS[k]}
              </option>
            ))}
          </select>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="">Global (tous projets)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <textarea
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            rows={2}
            required
            placeholder="Commande shell, npm, tauri ou docker…"
            className="rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-6 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Note / prérequis (optionnel)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-5 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <button
            type="submit"
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Enregistrer
          </button>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chercher une commande…"
              className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">Tous les projets</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex flex-wrap rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
          {(['all', 'build', 'release', 'docker', 'dev', 'maintenance'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                categoryFilter === cat
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {cat === 'all' ? 'Tout' : CAT_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* Command list */}
      <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Terminal className="h-6 w-6 text-zinc-400" />
            <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Aucune commande correspondante
            </p>
          </div>
        ) : (
          filtered.map((rb) => (
            <div key={rb.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {rb.title}
                    </span>
                    <span className="text-zinc-300 dark:text-zinc-700">·</span>
                    <span className="text-zinc-500 dark:text-zinc-400">
                      {CAT_LABELS[rb.category]}
                    </span>
                    {rb.projectId && projectMap.get(rb.projectId) && (
                      <>
                        <span className="text-zinc-300 dark:text-zinc-700">·</span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {projectMap.get(rb.projectId)}
                        </span>
                      </>
                    )}
                  </div>
                  {rb.notes && (
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{rb.notes}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopy(rb)}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    {copiedId === rb.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedId === rb.id ? 'Copié' : 'Copier'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdate(rb.id, { pinned: !rb.pinned })}
                    className={`rounded p-1.5 transition-colors ${
                      rb.pinned
                        ? 'text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800'
                        : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
                    }`}
                    title={rb.pinned ? 'Désépingler' : 'Épingler en accès rapide'}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(rb.id)}
                    className="rounded p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    title="Supprimer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <pre className="mt-2.5 overflow-x-auto rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
                <code>{rb.command}</code>
              </pre>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
