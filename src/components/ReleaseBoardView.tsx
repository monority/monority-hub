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
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { EmptyState } from '@monority/ui/empty-state';
import { Input } from '@monority/ui/input';
import { Select } from '@monority/ui/select';
import {
  createChecklistFromTemplate,
  RELEASE_CHECKLIST_TEMPLATES,
} from '../data/seedRepos';
import { createUniqueId } from '../lib/id';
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
        { id: createUniqueId('chk'), label, done: false },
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
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
          Kanban & Checklists de Releases
        </h1>
        <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
          Suis chaque cycle de version étape par étape avec des checklists réutilisables par type de projet.
        </p>
      </div>

      {/* Start or reset a release cycle */}
      <Card padding="md">
        <form onSubmit={handleStartCycle} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
          <div className="sm:col-span-2">
            <Select
              size="sm"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              options={projects.map((p) => ({
                value: p.id,
                label: `${p.name}${p.releaseBoard ? ` (${p.releaseBoard.targetVersion})` : ''}`,
              }))}
            />
          </div>
          <div className="sm:col-span-1">
            <Input
              size="sm"
              value={targetVersion}
              onChange={(e) => setTargetVersion(e.target.value)}
              placeholder="v1.0.1"
              inputClassName="font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <Select
              size="sm"
              value={templateKey}
              onChange={(e) =>
                setTemplateKey(e.target.value as keyof typeof RELEASE_CHECKLIST_TEMPLATES)
              }
              options={(
                Object.keys(RELEASE_CHECKLIST_TEMPLATES) as Array<
                  keyof typeof RELEASE_CHECKLIST_TEMPLATES
                >
              ).map((k) => ({
                value: k,
                label: `Modèle : ${RELEASE_CHECKLIST_TEMPLATES[k].label}`,
              }))}
            />
          </div>
          <div>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              fullWidth
              iconLeading={<Plus className="h-3.5 w-3.5" />}
            >
              Lancer cycle
            </Button>
          </div>
        </form>
      </Card>

      {/* 4-column Kanban board */}
      {boardProjects.length === 0 ? (
        <Card padding="lg">
          <EmptyState
            icon={<Kanban className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
            title="Aucun cycle de release actif"
            description="Sélectionne un projet ci-dessus pour démarrer sa checklist de publication."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
          {STAGES.map((stage, stageIdx) => {
            const columnProjects = boardProjects.filter(
              (p) => p.releaseBoard?.stage === stage.id
            );
            return (
              <Card key={stage.id} padding="none" className="flex flex-col overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] px-3.5 py-2.5">
                  <div>
                    <h2 className="text-xs font-semibold text-[var(--mr-text-primary)]">
                      {stage.label}
                    </h2>
                    <p className="text-[11px] text-[var(--mr-text-secondary)]">
                      {stage.subtitle}
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
                    {columnProjects.length}
                  </span>
                </div>

                <div className="flex-1 divide-y divide-[var(--mr-border-subtle)]">
                  {columnProjects.length === 0 ? (
                    <p className="px-3.5 py-6 text-center text-[11px] text-[var(--mr-text-tertiary)]">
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
                                className="truncate text-left text-xs font-semibold text-[var(--mr-text-primary)] hover:underline"
                              >
                                {project.name}
                              </button>
                              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-[var(--mr-text-secondary)]">
                                <input
                                  type="text"
                                  value={board.targetVersion}
                                  onChange={(e) =>
                                    updateBoard(project, (b) => ({
                                      ...b,
                                      targetVersion: e.target.value,
                                    }))
                                  }
                                  className="w-20 rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[11px] text-[var(--mr-text-primary)] hover:border-[var(--mr-border-default)] focus:border-[var(--mr-accent-solid)] focus:bg-[var(--mr-bg-sunken)]"
                                />
                                <span>·</span>
                                <span className="tabular-nums">
                                  {doneCount}/{totalCount}
                                </span>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-0.5">
                              <Button
                                size="sm"
                                variant="ghost"
                                iconOnly
                                onClick={() => resetCycle(project)}
                                title="Réinitialiser la checklist"
                                aria-label="Réinitialiser"
                                iconLeading={<RotateCcw className="h-3 w-3" />}
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                tone="danger"
                                iconOnly
                                onClick={() =>
                                  onUpdateProject(project.id, { releaseBoard: undefined })
                                }
                                title="Retirer du tableau"
                                aria-label="Retirer"
                                iconLeading={<Trash2 className="h-3 w-3" />}
                              />
                            </div>
                          </div>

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
                                        : 'border-[var(--mr-border-control)]'
                                    }`}
                                  >
                                    {item.done && <Check className="h-2.5 w-2.5" />}
                                  </span>
                                  <span
                                    className={
                                      item.done
                                        ? 'text-[var(--mr-text-tertiary)] line-through'
                                        : 'text-[var(--mr-text-primary)]'
                                    }
                                  >
                                    {item.label}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeChecklistItem(project, item.id)}
                                  className="text-[var(--mr-text-tertiary)] opacity-0 hover:text-rose-600 group-hover:opacity-100"
                                  aria-label="Supprimer l’étape"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </li>
                            ))}
                          </ul>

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
                              className="min-w-0 flex-1 rounded border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] px-2 py-1 text-[11px] text-[var(--mr-text-primary)]"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              iconOnly
                              onClick={() => addChecklistItem(project)}
                              aria-label="Ajouter"
                              iconLeading={<Plus className="h-3 w-3" />}
                            />
                          </div>

                          <div className="flex items-center justify-between border-t border-[var(--mr-border-subtle)] pt-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={stageIdx === 0}
                              onClick={() => moveStage(project, -1)}
                              iconLeading={<ArrowLeft className="h-3 w-3" />}
                            >
                              Reculer
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={stageIdx === STAGES.length - 1}
                              onClick={() => moveStage(project, 1)}
                              iconTrailing={<ArrowRight className="h-3 w-3" />}
                            >
                              Avancer
                            </Button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
