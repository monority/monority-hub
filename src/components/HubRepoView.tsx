import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileJson,
  FileText,
  Scale,
  Terminal,
} from 'lucide-react';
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
  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [viewerMode, setViewerMode] = useState<'preview' | 'raw' | 'edit'>('preview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore
    }
  };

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
    if (file.path.startsWith('licenses/')) return <Scale className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
    if (file.kind === 'json') return <FileJson className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
    if (file.kind === 'yaml' || file.kind === 'javascript') {
      return <FileCode2 className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
    }
    return <FileText className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
  };

  const gitCommands = `git init
git add .
git commit -m "init: dépôt central des applications"
git branch -M main
git remote add origin https://github.com/${config.owner || 'monority'}/${slugify(config.repoName || 'monority-hub')}.git
git push -u origin main`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Dépôt GitHub Hub & Workflows
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Génère et exporte ton dépôt <code className="font-mono text-xs">monority-hub</code> complet : <code className="font-mono text-xs">README.md</code>, <code className="font-mono text-xs">RELEASES.md</code>, <code className="font-mono text-xs">apps.json</code>, GitHub Actions et scripts locaux.
          </p>
        </div>

        <button
          type="button"
          disabled={exportingZip}
          onClick={onDownloadZip}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exportingZip ? 'Création...' : 'Télécharger le dépôt (.zip)'}</span>
        </button>
      </div>

      {/* Quick Key Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 w-fit">
        {[
          ['README.md', 'README'],
          ['RELEASES.md', 'Changelog'],
          ['apps.json', 'apps.json'],
          ['.github/workflows/sync-apps.yml', 'GitHub Action'],
          ['scripts/sync.mjs', 'Script sync'],
        ].map(([path, label]) => (
          <button
            key={path}
            type="button"
            onClick={() => {
              setSelectedPath(path);
              setViewerMode(path.endsWith('.md') ? 'preview' : 'raw');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeFile.path === path
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* File Browser */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40">
          <div className="flex items-center gap-2 min-w-0 font-mono text-xs">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {config.owner || 'monority'}/{slugify(config.repoName || 'monority-hub')}
            </span>
            <span className="text-zinc-400">/</span>
            <span className="text-blue-600 dark:text-blue-400 truncate">{activeFile.path}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeFile.kind === 'markdown' && (
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => setViewerMode('preview')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                    viewerMode === 'preview'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>Rendu</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewerMode('raw')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                    viewerMode === 'raw'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  <span>Source</span>
                </button>
              </div>
            )}

            {activeFile.editableAppId && (
              <button
                type="button"
                onClick={() =>
                  setViewerMode((prev) =>
                    prev === 'edit' ? (activeFile.kind === 'markdown' ? 'preview' : 'raw') : 'edit'
                  )
                }
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {viewerMode === 'edit' ? 'Terminer' : 'Éditer'}
              </button>
            )}

            <button
              type="button"
              onClick={() => handleCopy('file', activeFile.content)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              {copiedKey === 'file' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'file' ? 'Copié' : 'Copier'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCurrentFile}
              aria-label="Télécharger ce fichier"
              className="p-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[480px]">
          <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-zinc-800 py-2 overflow-y-auto max-h-[560px]">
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
                  className={`w-full flex items-center gap-2 px-3.5 py-2 text-left text-xs font-mono transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/35 text-blue-700 dark:text-blue-300 font-medium'
                      : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                  }`}
                >
                  {renderFileIcon(file)}
                  <span className="truncate">{file.path}</span>
                </button>
              );
            })}
          </aside>

          <div className="md:col-span-8 p-5 overflow-auto max-h-[560px]">
            {viewerMode === 'edit' && activeFile.editableAppId && activeFile.editableField ? (
              <textarea
                value={activeFile.content}
                onChange={(e) =>
                  onEditEntryField(activeFile.editableAppId!, activeFile.editableField!, e.target.value)
                }
                rows={20}
                className="w-full min-h-[420px] p-3.5 text-xs font-mono leading-relaxed rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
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
              <pre className="text-xs font-mono leading-relaxed text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words">
                <code>{activeFile.content}</code>
              </pre>
            )}
          </div>
        </div>
      </section>

      {/* Options & Git Push */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 space-y-3 text-xs">
          <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Options du dépôt
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Pseudo GitHub</label>
              <input
                type="text"
                value={config.owner}
                onChange={(e) => onChangeConfig((p) => ({ ...p, owner: e.target.value }))}
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-zinc-500 dark:text-zinc-400 mb-1">Nom du dépôt</label>
              <input
                type="text"
                value={config.repoName}
                onChange={(e) => onChangeConfig((p) => ({ ...p, repoName: e.target.value }))}
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
          <div className="pt-2 space-y-2 text-zinc-700 dark:text-zinc-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.enableDailyCron}
                onChange={(e) => onChangeConfig((p) => ({ ...p, enableDailyCron: e.target.checked }))}
              />
              <span>Cron quotidien (06h UTC)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.syncDocs}
                onChange={(e) => onChangeConfig((p) => ({ ...p, syncDocs: e.target.checked }))}
              />
              <span>Synchroniser docs/</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.syncLicenses}
                onChange={(e) => onChangeConfig((p) => ({ ...p, syncLicenses: e.target.checked }))}
              />
              <span>Synchroniser licenses/</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.generateReleasesLog}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, generateReleasesLog: e.target.checked }))
                }
              />
              <span>Générer RELEASES.md</span>
            </label>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-zinc-500" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Pousser sur GitHub
              </h2>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('git', gitCommands)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {copiedKey === 'git' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'git' ? 'Copié' : 'Copier'}</span>
            </button>
          </div>
          <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-xs font-mono leading-relaxed overflow-x-auto">
            <code>{gitCommands}</code>
          </pre>
        </section>
      </div>
    </div>
  );
}
