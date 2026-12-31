import { useState, type FormEvent } from 'react';
import { Github } from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Input } from '@monority/ui/input';
import { Modal } from '@monority/ui/modal';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import type { GitHubConnectionStatus, ItemCategory } from '../types';

const CATEGORY_OPTIONS: Array<{ value: ItemCategory; label: string }> = [
  { value: 'app', label: 'Application' },
  { value: 'site', label: 'Site web' },
  { value: 'library', label: 'Librairie' },
  { value: 'tool', label: 'Outil / CLI' },
  { value: 'mod', label: 'Mod' },
];

interface ProjectAddModalProps {
  open: boolean;
  owner: string;
  addingRepo: boolean;
  scanningAccount: boolean;
  githubStatus?: GitHubConnectionStatus | null;
  onClose: () => void;
  onAddGitHubRepo: (input: string, category: ItemCategory) => Promise<void>;
  onAddManualProject: (payload: {
    name: string;
    category: ItemCategory;
    summary: string;
    installedVersion: string;
    latestVersion: string;
    homepage: string;
    localPath: string;
  }) => void;
  onScanAccount: () => void;
}

export function ProjectAddModal({
  open,
  owner,
  addingRepo,
  scanningAccount,
  githubStatus,
  onClose,
  onAddGitHubRepo,
  onAddManualProject,
  onScanAccount,
}: ProjectAddModalProps) {
  const [addMode, setAddMode] = useState<'github' | 'manual'>('github');
  const [repoInput, setRepoInput] = useState('');
  const [repoCategory, setRepoCategory] = useState<ItemCategory>('app');

  const [manualName, setManualName] = useState('');
  const [manualCategory, setManualCategory] = useState<ItemCategory>('app');
  const [manualSummary, setManualSummary] = useState('');
  const [manualLocalPath, setManualLocalPath] = useState('');
  const [manualVersion, setManualVersion] = useState('');
  const [manualHomepage, setManualHomepage] = useState('');

  const handleSubmitGitHubRepo = async (e: FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim()) return;
    await onAddGitHubRepo(repoInput.trim(), repoCategory);
    setRepoInput('');
    onClose();
  };

  const handleSubmitManual = (e: FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    onAddManualProject({
      name: manualName.trim(),
      category: manualCategory,
      summary: manualSummary.trim() || 'Projet suivi localement.',
      installedVersion: manualVersion.trim(),
      latestVersion: manualVersion.trim() || '—',
      homepage: manualHomepage.trim(),
      localPath: manualLocalPath.trim(),
    });
    setManualName('');
    setManualSummary('');
    setManualLocalPath('');
    setManualVersion('');
    setManualHomepage('');
    onClose();
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onClose={onClose}
      title="Ajouter un projet"
      description="Importe un dépôt GitHub (public ou privé), scanne ton compte ou crée une entrée locale."
    >
      <div className="space-y-5">
        <SegmentedControl
          size="sm"
          value={addMode}
          onValueChange={(v) => setAddMode(v as 'github' | 'manual')}
          options={[
            { value: 'github', label: 'Dépôt GitHub' },
            { value: 'manual', label: 'Projet local' },
          ]}
        />

        {addMode === 'github' ? (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleSubmitGitHubRepo(e)} className="space-y-3.5">
              <Input
                label="Dépôt ou URL GitHub"
                size="sm"
                required
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="monority/mon-depot ou https://github.com/…"
              />
              <Select
                label="Type"
                size="sm"
                value={repoCategory}
                onChange={(e) => setRepoCategory(e.target.value as ItemCategory)}
                options={CATEGORY_OPTIONS}
              />
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" size="sm" variant="outline" onClick={onClose}>
                  Annuler
                </Button>
                <Button type="submit" size="sm" variant="primary" loading={addingRepo}>
                  Importer le dépôt
                </Button>
              </div>
            </form>

            <div className="flex items-center justify-between gap-3 border-t border-[var(--mr-border-subtle)] pt-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--mr-text-primary)]">
                  Importer tous les dépôts de @{owner || 'monority'}
                </p>
                <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                  {githubStatus?.valid
                    ? 'Publics et privés inclus'
                    : 'Dépôts publics · connecte GitHub pour les privés'}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                loading={scanningAccount}
                iconLeading={<Github className="h-3.5 w-3.5" />}
                onClick={() => {
                  onScanAccount();
                  onClose();
                }}
              >
                Scanner le compte
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitManual} className="space-y-3.5">
            <Input
              label="Nom du projet"
              size="sm"
              required
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Ex. Monority Desktop"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Type"
                size="sm"
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value as ItemCategory)}
                options={CATEGORY_OPTIONS}
              />
              <Input
                label="Version locale"
                size="sm"
                value={manualVersion}
                onChange={(e) => setManualVersion(e.target.value)}
                placeholder="v1.0.0"
              />
            </div>
            <Input
              label="Dossier local (optionnel)"
              size="sm"
              value={manualLocalPath}
              onChange={(e) => setManualLocalPath(e.target.value)}
              placeholder="C:\Dev\mon-projet"
            />
            <Input
              label="URL publique (optionnel)"
              size="sm"
              value={manualHomepage}
              onChange={(e) => setManualHomepage(e.target.value)}
              placeholder="https://…"
            />
            <Input
              label="Résumé (optionnel)"
              size="sm"
              value={manualSummary}
              onChange={(e) => setManualSummary(e.target.value)}
              placeholder="Description courte…"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" size="sm" variant="outline" onClick={onClose}>
                Annuler
              </Button>
              <Button type="submit" size="sm" variant="primary">
                Créer le projet
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
