import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Kanban,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  createChecklistFromTemplate,
  RELEASE_CHECKLIST_TEMPLATES,
} from '../data/seedRepos';
import type { ReleaseBoardState, ReleaseStage, RepoEntry } from '../types';

interface ReleaseBoardViewProps {
  projects: RepoEntry[];
  onUpdateProject: (id: string, patch: Partial<RepoEntry>) => void;
  onSelectProject: (id: string) => void;
}

const STAGES: Array<{ id: ReleaseStage; label: string; subtitle: string }> = [
  { id: 'prep', label: 'Préparation', subtitle: 'Version, .env, notes' },
  { id: 'build', label: 'Tests & Build', subtitle: 'Compilation, Docker, CVE' },
  { id: 'publish', label: 'Publication', subtitle: 'GitHub Releases, npm' },
  { id: 'synced', label: 'Synchronisé', subtitle: 'Hub & vitrines à jour' },
];

export function ReleaseBoardView({
  projects,
  onUpdateProject,
  onSelectProject,
}: ReleaseBoardViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    projects.find((p) => !p.releaseBoard)?.id ?? projects[0]?.id ?? ''
  );
  const [targetVersion, setTargetVersion] = useState('v1.0.0');
  const [templateKey, setTemplateKey] =
    useState<keyof typeof RELEASE_CHECKLIST_TEMPLATES>('tauri');
  const [newStepByProject, setNewStepByProject] = useState<Record<string, string>>({});

  const boardProjects = projects.filter((p) => Boolean(p.releaseBoard));

  const handleStartCycle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId) return;
    const board: ReleaseBoardState = {
      targetVersion: targetVersion.trim() || 'v1.0.0',
      stage: 'prep',
      checklist: createChecklistFromTemplate(templateKey),
      updatedAt: new Date().toISOString(),
    };
    onUpdateProject(selectedProjectId, { releaseBoard: board });
  };

  const updateBoard = (project: RepoEntry, updater: (b: ReleaseBoardState) => ReleaseBoardState) => {
    if (!project.releaseBoard) return;
    onUpdateProject(project.id, {
      releaseBoard: { ...updater(project.releaseBoard), updatedAt: new Date().toISOString() },
    });
  };

  const moveStage = (project: RepoEntry, direction: -1 | 1) => {
    if (!project.releaseBoard) return;
    const idx = STAGES.findIndex((s) => s.id === project.releaseBoard!.stage);
    const nextIdx = Math.max(0, Math.min(STAGES.length - 1, idx + direction));
    updateBoard(project, (b) => ({ ...b, stage: STAGES[nextIdx].id }));
  };

  const toggleChecklistItem = (project: RepoEntry, itemId: string) => {
    updateBoard(project, (b) => ({
      ...b,
      checklist: b.checklist.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item
      ),
    }));
  };

  const addChecklistItem = (project: RepoEntry) => {
    const label = (newStepByProject[project.id] ?? '').trim();
    if (!label) return;
    updateBoard(project, (b) => ({
      ...b,
      checklist: [
        ...b.checklist,
        { id: `chk-${Date.now().toString(36)}`, label, done: false },
      ],
    }));
    setNewStepByProject((prev) => ({ ...prev, [project.id]: '' }));
  };

  const removeChecklistItem = (project: RepoEntry, itemId: string) => {
    updateBoard(project, (b) => ({
      ...b,
      checklist: b.checklist.filter((item) => item.id !== itemId),
    }));
  };

  const resetCycle = (project: RepoEntry) => {
    updateBoard(project, (b) => ({
      ...b,
      stage: 'prep',
      checklist: b.checklist.map((item) => ({ ...item, done: false })),
    }));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Kanban & Checklists de Releases
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Suis chaque cycle de version étape par étape avec des checklists réutilisables par type de projet.
        </p>
      </div>

      {/* Start or reset a release cycle */}
      <form
        onSubmit={handleStartCycle}
        className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-6 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <select
          value={selectedProjectId}
          onChange={(e) => setSelectedProjectId(e.target.value)}
          className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} {p.releaseBoard ? `(en cours : ${p.releaseBoard.targetVersion})` : ''}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={targetVersion}
          onChange={(e) => setTargetVersion(e.target.value)}
          placeholder="Version cible (ex. v1.0.1)"
          className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-1 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />

        <select
          value={templateKey}
          onChange={(e) =>
            setTemplateKey(e.target.value as keyof typeof RELEASE_CHECKLIST_TEMPLATES)
          }
          className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        >
          {(
            Object.keys(RELEASE_CHECKLIST_TEMPLATES) as Array<
              keyof typeof RELEASE_CHECKLIST_TEMPLATES
            >
          ).map((k) => (
            <option key={k} value={k}>
              Modèle : {RELEASE_CHECKLIST_TEMPLATES[k].label}
            </option>
          ))}
        </select>

        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Lancer cycle</span>
        </button>
      </form>

      {/* 4-column Kanban board */}
      {boardProjects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-zinc-200 bg-white px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <Kanban className="h-6 w-6 text-zinc-400" />
          <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Aucun cycle de release actif
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Sélectionne un projet ci-dessus pour démarrer sa checklist de publication.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
          {STAGES.map((stage, stageIdx) => {
            const columnProjects = boardProjects.filter(
              (p) => p.releaseBoard?.stage === stage.id
            );
            return (
              <div
                key={stage.id}
                className="flex flex-col rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="flex items-center justify-between border-b border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
                  <div>
                    <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {stage.label}
                    </h2>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {stage.subtitle}
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {columnProjects.length}
                  </span>
                </div>

                <div className="flex-1 divide-y divide-zinc-200 dark:divide-zinc-800">
                  {columnProjects.length === 0 ? (
                    <p className="px-3.5 py-6 text-center text-[11px] text-zinc-400 dark:text-zinc-500">
                      Vide
                    </p>
                  ) : (
                    columnProjects.map((project) => {
                      const board = project.releaseBoard!;
                      const doneCount = board.checklist.filter((c) => c.done).length;
                      const totalCount = board.checklist.length;
                      return (
                        <div key={project.id} className="space-y-3 p-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onSelectProject(project.id)}
                                className="truncate text-left text-xs font-semibold text-zinc-900 hover:underline dark:text-zinc-100"
                              >
                                {project.name}
                              </button>
                              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                <input
                                  type="text"
                                  value={board.targetVersion}
                                  onChange={(e) =>
                                    updateBoard(project, (b) => ({
                                      ...b,
                                      targetVersion: e.target.value,
                                    }))
                                  }
                                  className="w-20 rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[11px] text-zinc-700 hover:border-zinc-200 focus:border-zinc-300 focus:bg-white dark:text-zinc-300 dark:hover:border-zinc-700 dark:focus:bg-zinc-950"
                                />
                                <span>·</span>
                                <span className="tabular-nums">
                                  {doneCount}/{totalCount}
                                </span>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => resetCycle(project)}
                                title="Réinitialiser la checklist"
                                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateProject(project.id, { releaseBoard: undefined })
                                }
                                title="Retirer du tableau"
                                className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {/* Checklist */}
                          <ul className="space-y-1.5">
                            {board.checklist.map((item) => (
                              <li
                                key={item.id}
                                className="group flex items-start justify-between gap-2 text-[11px]"
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleChecklistItem(project, item.id)}
                                  className="flex flex-1 items-start gap-2 text-left"
                                >
                                  <span
                                    className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                                      item.done
                                        ? 'border-emerald-600 bg-emerald-600 text-white'
                                        : 'border-zinc-300 dark:border-zinc-600'
                                    }`}
                                  >
                                    {item.done && <Check className="h-2.5 w-2.5" />}
                                  </span>
                                  <span
                                    className={
                                      item.done
                                        ? 'text-zinc-400 line-through dark:text-zinc-500'
                                        : 'text-zinc-700 dark:text-zinc-300'
                                    }
                                  >
                                    {item.label}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeChecklistItem(project, item.id)}
                                  className="opacity-0 text-zinc-400 hover:text-rose-600 group-hover:opacity-100"
                                  aria-label="Supprimer l’étape"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </li>
                            ))}
                          </ul>

                          {/* Add custom step */}
                          <div className="flex gap-1">
                            <input
                              type="text"
                              value={newStepByProject[project.id] ?? ''}
                              onChange={(e) =>
                                setNewStepByProject((prev) => ({
                                  ...prev,
                                  [project.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addChecklistItem(project);
                                }
                              }}
                              placeholder="Ajouter une étape…"
                              className="min-w-0 flex-1 rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                            />
                            <button
                              type="button"
                              onClick={() => addChecklistItem(project)}
                              className="rounded border border-zinc-200 px-2 py-1 text-[11px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                              aria-label="Ajouter"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>

                          {/* Stage transition buttons */}
                          <div className="flex items-center justify-between border-t border-zinc-100 pt-2 dark:border-zinc-800">
                            <button
                              type="button"
                              disabled={stageIdx === 0}
                              onClick={() => moveStage(project, -1)}
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 disabled:opacity-30 dark:text-zinc-400 dark:hover:text-zinc-100"
                            >
                              <ArrowLeft className="h-3 w-3" />
                              <span>Reculer</span>
                            </button>
                            <button
                              type="button"
                              disabled={stageIdx === STAGES.length - 1}
                              onClick={() => moveStage(project, 1)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-700 hover:text-zinc-950 disabled:opacity-30 dark:text-zinc-300 dark:hover:text-zinc-100"
                            >
                              <span>Avancer</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
