import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileCode2,
  FileJson,
  FileText,
  Scale,
  Terminal,
} from 'lucide-react';
import { Badge } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { Checkbox } from '@monority/ui/checkbox';
import { CopyButton } from '@monority/ui/copy-button';
import { Divider } from '@monority/ui/divider';
import { IconButton } from '@monority/ui/icon-button';
import { Input } from '@monority/ui/input';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Tabs } from '@monority/ui/tabs';
import { Textarea } from '@monority/ui/textarea';
import { Tooltip } from '@monority/ui/tooltip';
import { MarkdownView } from './MarkdownView';
import { generateRepositoryFiles } from '../lib/repoGenerator';
import type { GeneratedRepoFile, HubRepoConfig, RepoEntry } from '../types';

interface HubRepoViewProps {
  config: HubRepoConfig;
  entries: RepoEntry[];
  exportingZip: boolean;
  onChangeConfig: (updater: (prev: HubRepoConfig) => HubRepoConfig) => void;
  onEditEntryField: (appId: string, field: 'docMarkdown' | 'licenseText', content: string) => void;
  onDownloadZip: () => void;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'app'
  );
}

export function HubRepoView({
  config,
  entries,
  exportingZip,
  onChangeConfig,
  onEditEntryField,
  onDownloadZip,
}: HubRepoViewProps) {
  const [subTab, setSubTab] = useState<'files' | 'config' | 'publish'>('files');
  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [viewerMode, setViewerMode] = useState<'preview' | 'raw' | 'edit'>('preview');

  const files = useMemo(() => generateRepositoryFiles(config, entries), [config, entries]);

  const activeFile: GeneratedRepoFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0],
    [files, selectedPath]
  );

  useEffect(() => {
    if (activeFile.kind !== 'markdown' && viewerMode === 'preview') {
      setViewerMode('raw');
    }
    if (!activeFile.editableAppId && viewerMode === 'edit') {
      setViewerMode(activeFile.kind === 'markdown' ? 'preview' : 'raw');
    }
  }, [activeFile.path, activeFile.kind, activeFile.editableAppId, viewerMode]);

  const handleDownloadCurrentFile = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'file.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderFileIcon = (file: GeneratedRepoFile) => {
    if (file.path.startsWith('licenses/')) {
      return <Scale className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />;
    }
    if (file.kind === 'json') {
      return <FileJson className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />;
    }
    if (file.kind === 'yaml' || file.kind === 'javascript') {
      return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />;
    }
    return <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />;
  };

  const repoSlug = `${config.owner || 'monority'}/${slugify(config.repoName || 'monority-hub')}`;
  const gitCommands = `git init
git add .
git commit -m "init: dépôt central des applications"
git branch -M main
git remote add origin https://github.com/${repoSlug}.git
git push -u origin main`;

  return (
    <div className="space-y-5">
      <PageHeader>
        <PageHeaderMain>
          <div className="flex flex-wrap items-center gap-2">
            <PageHeaderTitle>Export Hub GitHub</PageHeaderTitle>
            <Badge size="sm" tone="neutral">
              {files.length} fichiers
            </Badge>
            <Badge size="sm" tone="info">
              {entries.length} projets
            </Badge>
          </div>
          <PageHeaderDescription>
            Génère ton dépôt <span className="font-mono text-xs">{repoSlug}</span> prêt à pousser avec documentation, licences et workflow de sync.
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          <Button
            variant="primary"
            size="sm"
            loading={exportingZip}
            iconLeading={<Download className="h-3.5 w-3.5" />}
            onClick={onDownloadZip}
          >
            {exportingZip ? 'Création de l’archive…' : 'Télécharger le dépôt (.zip)'}
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {/* 3 Clear Ergonomic Tabs */}
      <Tabs
        size="sm"
        value={subTab}
        onValueChange={(v) => setSubTab(v as 'files' | 'config' | 'publish')}
        items={[
          { value: 'files', label: `1. Aperçu & Fichiers (${files.length})` },
          { value: 'config', label: '2. Configuration du dépôt' },
          { value: 'publish', label: '3. Publier sur GitHub' },
        ]}
      />

      {subTab === 'files' && (
        <div className="space-y-4">
          {/* Quick Shortcuts */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              size="sm"
              value={
                [
                  'README.md',
                  'RELEASES.md',
                  'apps.json',
                  '.github/workflows/sync-apps.yml',
                  'scripts/sync.mjs',
                ].includes(activeFile.path)
                  ? activeFile.path
                  : ''
              }
              onValueChange={(path) => {
                setSelectedPath(path);
                setViewerMode(path.endsWith('.md') ? 'preview' : 'raw');
              }}
              options={[
                { value: 'README.md', label: 'README' },
                { value: 'RELEASES.md', label: 'Changelog' },
                { value: 'apps.json', label: 'apps.json' },
                { value: '.github/workflows/sync-apps.yml', label: 'GitHub Action' },
                { value: 'scripts/sync.mjs', label: 'Script sync' },
              ]}
            />
          </div>

          <Card padding="none" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs">
                <span className="truncate font-semibold text-[var(--mr-text-primary)]">
                  {repoSlug}
                </span>
                <span className="text-[var(--mr-text-tertiary)]">/</span>
                <span className="truncate text-[var(--mr-accent-solid)]">{activeFile.path}</span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {activeFile.kind === 'markdown' && (
                  <SegmentedControl
                    size="sm"
                    value={viewerMode === 'edit' ? 'raw' : viewerMode}
                    onValueChange={(v) => setViewerMode(v as 'preview' | 'raw')}
                    options={[
                      { value: 'preview', label: 'Rendu' },
                      { value: 'raw', label: 'Source' },
                    ]}
                  />
                )}

                {activeFile.editableAppId && (
                  <Button
                    size="sm"
                    variant={viewerMode === 'edit' ? 'primary' : 'outline'}
                    onClick={() =>
                      setViewerMode((prev) =>
                        prev === 'edit'
                          ? activeFile.kind === 'markdown'
                            ? 'preview'
                            : 'raw'
                          : 'edit'
                      )
                    }
                  >
                    {viewerMode === 'edit' ? 'Terminer' : 'Éditer'}
                  </Button>
                )}

                <CopyButton
                  value={activeFile.content}
                  label="Copier"
                  copiedLabel="Copié"
                  size="sm"
                  variant="outline"
                />

                <Tooltip content="Télécharger ce fichier">
                  <IconButton
                    size="sm"
                    variant="outline"
                    onClick={handleDownloadCurrentFile}
                    label="Télécharger ce fichier"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </IconButton>
                </Tooltip>
              </div>
            </div>

            <div className="grid min-h-[460px] grid-cols-1 md:grid-cols-12">
              <aside className="max-h-[540px] overflow-y-auto border-b border-[var(--mr-border-default)] py-2 md:col-span-4 md:border-r md:border-b-0">
                {files.map((file) => {
                  const isSelected = file.path === activeFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => {
                        setSelectedPath(file.path);
                        setViewerMode(file.kind === 'markdown' ? 'preview' : 'raw');
                      }}
                      className={`flex w-full items-center gap-2 px-3.5 py-2 text-left font-mono text-xs transition-colors ${
                        isSelected
                          ? 'bg-[var(--mr-bg-sunken)] font-medium text-[var(--mr-text-primary)]'
                          : 'text-[var(--mr-text-secondary)] hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]'
                      }`}
                    >
                      {renderFileIcon(file)}
                      <span className="truncate">{file.path}</span>
                    </button>
                  );
                })}
              </aside>

              <div className="max-h-[540px] overflow-auto p-5 md:col-span-8">
                {viewerMode === 'edit' && activeFile.editableAppId && activeFile.editableField ? (
                  <Textarea
                    value={activeFile.content}
                    onChange={(e) =>
                      onEditEntryField(
                        activeFile.editableAppId!,
                        activeFile.editableField!,
                        e.target.value
                      )
                    }
                    rows={18}
                    className="font-mono text-xs"
                  />
                ) : viewerMode === 'preview' && activeFile.kind === 'markdown' ? (
                  <MarkdownView
                    content={activeFile.content}
                    onSelectPath={(relPath) => {
                      const target = files.find((f) => f.path === relPath);
                      if (target) {
                        setSelectedPath(target.path);
                        setViewerMode(target.kind === 'markdown' ? 'preview' : 'raw');
                      }
                    }}
                  />
                ) : (
                  <pre className="break-words whitespace-pre-wrap font-mono text-xs leading-relaxed text-[var(--mr-text-primary)]">
                    <code>{activeFile.content}</code>
                  </pre>
                )}
              </div>
            </div>
          </Card>
        </div>
      )}

      {subTab === 'config' && (
        <Card padding="lg" className="max-w-2xl space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--mr-text-primary)]">
              Paramètres du dépôt exporté
            </h2>
            <p className="mt-1 text-xs text-[var(--mr-text-secondary)]">
              Toute modification met à jour les {files.length} fichiers générés en temps réel.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Pseudo GitHub"
              size="sm"
              value={config.owner}
              onChange={(e) => onChangeConfig((p) => ({ ...p, owner: e.target.value }))}
            />
            <Input
              label="Nom du dépôt"
              size="sm"
              value={config.repoName}
              onChange={(e) => onChangeConfig((p) => ({ ...p, repoName: e.target.value }))}
            />
            <Input
              label="Titre du README"
              size="sm"
              value={config.title}
              onChange={(e) => onChangeConfig((p) => ({ ...p, title: e.target.value }))}
            />
            <Input
              label="Description courte"
              size="sm"
              value={config.description}
              onChange={(e) => onChangeConfig((p) => ({ ...p, description: e.target.value }))}
            />
          </div>

          <Divider />

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--mr-text-primary)]">
              Automatisation GitHub Actions
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Checkbox
                size="sm"
                checked={config.enableDailyCron}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, enableDailyCron: e.target.checked }))
                }
                label="Cron quotidien (06h UTC)"
              />
              <Checkbox
                size="sm"
                checked={config.syncDocs}
                onChange={(e) => onChangeConfig((p) => ({ ...p, syncDocs: e.target.checked }))}
                label="Synchroniser docs/"
              />
              <Checkbox
                size="sm"
                checked={config.syncLicenses}
                onChange={(e) => onChangeConfig((p) => ({ ...p, syncLicenses: e.target.checked }))}
                label="Synchroniser licenses/"
              />
              <Checkbox
                size="sm"
                checked={config.generateReleasesLog}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, generateReleasesLog: e.target.checked }))
                }
                label="Générer RELEASES.md"
              />
            </div>
          </div>
        </Card>
      )}

      {subTab === 'publish' && (
        <div className="max-w-3xl space-y-4">
          <Callout
            size="sm"
            tone="info"
            title="Publication en 2 étapes"
            description="Télécharge d’abord l’archive .zip ci-dessus, décompresse-la dans un dossier vide, puis exécute les commandes Git ci-dessous pour pousser sur GitHub."
            actionLabel="Télécharger .zip"
            onAction={onDownloadZip}
          />

          <Card padding="lg" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[var(--mr-text-secondary)]" />
                <h2 className="font-display text-sm font-semibold text-[var(--mr-text-primary)]">
                  Commandes Git pour {repoSlug}
                </h2>
              </div>
              <CopyButton
                value={gitCommands}
                label="Copier les commandes"
                copiedLabel="Copié"
                size="sm"
                variant="outline"
              />
            </div>

            <pre className="overflow-x-auto rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-4 font-mono text-xs leading-relaxed text-[var(--mr-text-primary)]">
              <code>{gitCommands}</code>
            </pre>
          </Card>
        </div>
      )}
    </div>
  );
}
