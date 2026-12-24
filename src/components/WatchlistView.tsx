import { useMemo, useState } from 'react';
import { Bell, Plus, Trash2 } from 'lucide-react';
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

export function WatchlistView({ items, projects, onAdd, onToggle, onDelete }: WatchlistViewProps) {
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Veille & Rappels
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Expirations de tokens GitHub/npm, noms de domaine, releases à pousser et vérifications récurrentes.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
          />
          <span>Afficher les éléments terminés</span>
        </label>
      </div>

      {/* Add Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs"
      >
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex: Renouveler token npm, renouveler monority.dev, publier v1.1..."
          className="sm:col-span-5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
        />
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as WatchItem['kind'])}
          className="sm:col-span-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
        >
          {Object.entries(KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="sm:col-span-3 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
        >
          <option value="">Global (aucun projet)</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className="sm:col-span-2 px-3 py-2 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
        />
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes optionnelles..."
          className="sm:col-span-10 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
        />
        <button
          type="submit"
          className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ajouter</span>
        </button>
      </form>

      {/* List */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] overflow-hidden">
        {visible.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <Bell className="w-6 h-6 mx-auto text-zinc-400" />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Aucun rappel actif.</p>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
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
              const dueColor =
                days !== null && days <= 7
                  ? 'text-red-700 dark:text-red-400 font-medium'
                  : days !== null && days <= 30
                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : 'text-zinc-500 dark:text-zinc-400';

              return (
                <li
                  key={item.id}
                  className={`px-5 py-3.5 flex items-start justify-between gap-4 ${
                    item.done ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => onToggle(item.id)}
                      className="mt-1"
                      aria-label={`Terminer ${item.title}`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          item.done
                            ? 'line-through text-zinc-500'
                            : 'text-zinc-950 dark:text-zinc-100'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        <span>{KIND_LABELS[item.kind]}</span>
                        {item.projectId && projectMap.get(item.projectId) && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{projectMap.get(item.projectId)}</span>
                          </>
                        )}
                        {item.notes && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{item.notes}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {dueLabel && (
                      <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${dueColor}`}>
                        {dueLabel}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      aria-label={`Supprimer ${item.title}`}
                      className="p-1.5 rounded text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
