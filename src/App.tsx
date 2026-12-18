import { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileJson,
  FileText,
  FolderGit2,
  GitBranch,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Scale,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import { MarkdownView } from './components/MarkdownView';
import { DEFAULT_HUB_CONFIG, SEED_REPOS } from './data/seedRepos';
import {
  fetchGitHubRepoBundle,
  fetchUserPublicRepos,
  parseGitHubRepo,
  pullGitHubUpdates,
} from './lib/github';
import { getLicenseDefinition } from './lib/licenses';
import { generateRepositoryFiles } from './lib/repoGenerator';
import type { GeneratedRepoFile, HubRepoConfig, RepoEntry } from './types';

const STORAGE_CONFIG_KEY = 'depothub_repo_cfg_v4';
const STORAGE_REPOS_KEY = 'depothub_repo_list_v4';
const STORAGE_THEME_KEY = 'depothub_theme_v1';

function loadConfig(): HubRepoConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return DEFAULT_HUB_CONFIG;
    return { ...DEFAULT_HUB_CONFIG, ...(JSON.parse(raw) as Partial<HubRepoConfig>) };
  } catch {
    return DEFAULT_HUB_CONFIG;
  }
}

function loadRepos(): RepoEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_REPOS_KEY);
    if (!raw) return SEED_REPOS;
    const parsed = JSON.parse(raw) as RepoEntry[];
    return Array.isArray(parsed) ? parsed : SEED_REPOS;
  } catch {
    return SEED_REPOS;
  }
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'app'
  );
}

export default function App() {
  const [config, setConfig] = useState<HubRepoConfig>(loadConfig);
  const [entries, setEntries] = useState<RepoEntry[]>(loadRepos);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [repoInput, setRepoInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [scanningAccount, setScanningAccount] = useState(false);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set());
  const [exportingZip, setExportingZip] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'neutral' | 'ok' | 'warn'; text: string } | null>(
    null
  );

  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [viewerMode, setViewerMode] = useState<'preview' | 'raw' | 'edit'>('preview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Storage unavailable
    }
  }, [config]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_REPOS_KEY, JSON.stringify(entries));
    } catch {
      // Storage unavailable
    }
  }, [entries]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore
    }
  }, [darkMode]);

  const files = useMemo(() => generateRepositoryFiles(config, entries), [config, entries]);

  const activeFile: GeneratedRepoFile = useMemo(() => {
    return files.find((f) => f.path === selectedPath) ?? files[0];
  }, [files, selectedPath]);

  useEffect(() => {
    if (activeFile.kind !== 'markdown' && viewerMode === 'preview') {
      setViewerMode('raw');
    }
    if (!activeFile.editableAppId && viewerMode === 'edit') {
      setViewerMode(activeFile.kind === 'markdown' ? 'preview' : 'raw');
    }
  }, [activeFile.path, activeFile.kind, activeFile.editableAppId, viewerMode]);

  const hasExamples = useMemo(() => entries.some((e) => e.isExample), [entries]);

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoInput.trim();
    if (!trimmed) return;

    const normalized = parseGitHubRepo(trimmed);
    if (!normalized) {
      setFeedback({
        tone: 'warn',
        text: 'Format attendu : utilisateur/depot ou URL GitHub (ex. https://github.com/toi/mon-app).',
      });
      return;
    }

    if (entries.some((item) => item.repo.toLowerCase() === normalized.toLowerCase())) {
      setFeedback({ tone: 'warn', text: `${normalized} est déjà dans la liste.` });
      return;
    }

    setAdding(true);
    setFeedback(null);
    const res = await fetchGitHubRepoBundle(normalized);
    setAdding(false);

    const repoShortName = normalized.split('/')[1] || normalized;
    const baseSlug = slugify(repoShortName);

    if (res.data) {
      const d = res.data;
      const latestRel = d.releases.find((r) => !r.prerelease) ?? d.releases[0];
      const spdx = d.licenseSpdx || 'MIT';
      const fallbackLicense =
        getLicenseDefinition(spdx)?.buildText(new Date().getFullYear(), config.owner || 'Auteur') ||
        `Licence : ${spdx}`;

      const next: RepoEntry = {
        id: `repo-${Date.now()}`,
        slug: baseSlug,
        name: d.name,
        repo: d.repoSlug,
        summary: d.description,
        homepage: d.homepage,
        latestVersion: d.latestVersion,
        releaseUrl: latestRel?.htmlUrl || `https://github.com/${d.repoSlug}/releases`,
        publishedAt: latestRel?.publishedAt,
        licenseSpdx: spdx,
        licenseText: d.licenseText || fallbackLicense,
        docPath: 'README.md',
        docMarkdown: d.readmeMarkdown || `# ${d.name}\n\n${d.description}\n`,
        releases: d.releases,
        lastSyncedAt: new Date().toISOString(),
        isExample: false,
      };
      setEntries((prev) => [...prev, next]);
      setRepoInput('');
      setFeedback({
        tone: 'ok',
        text: `${d.repoSlug} ajouté (${d.latestVersion}, ${spdx}). Les fichiers du dépôt sont à jour.`,
      });
    } else {
      // Allow adding private or not-yet-public repos as a ready entry for apps.json
      const fallbackLicense = getLicenseDefinition('MIT')!.buildText(
        new Date().getFullYear(),
        config.owner || 'Auteur'
      );
      const next: RepoEntry = {
        id: `repo-${Date.now()}`,
        slug: baseSlug,
        name: repoShortName,
        repo: normalized,
        summary: `Présentation de ${repoShortName} (sera synchronisé automatiquement par la GitHub Action).`,
        latestVersion: 'v0.1.0',
        releaseUrl: `https://github.com/${normalized}/releases`,
        licenseSpdx: 'MIT',
        licenseText: fallbackLicense,
        docPath: 'README.md',
        docMarkdown: `# ${repoShortName}\n\nPrésentation et documentation de ${normalized}.\n`,
        releases: [],
        syncError: res.error,
        isExample: false,
      };
      setEntries((prev) => [...prev, next]);
      setRepoInput('');
      setFeedback({
        tone: 'neutral',
        text: `${normalized} ajouté à apps.json (${res.error || 'dépôt privé'}). La GitHub Action le synchronisera avec ton token.`,
      });
    }
  };

  const handleSyncOne = async (entryId: string) => {
    const target = entries.find((e) => e.id === entryId);
    if (!target) return;

    setSyncingIds((prev) => new Set(prev).add(entryId));
    const res = await pullGitHubUpdates(target.repo, { includeDocsAndLicense: true });
    setSyncingIds((prev) => {
      const next = new Set(prev);
      next.delete(entryId);
      return next;
    });

    if (res.error || !res.data) {
      setEntries((prev) =>
        prev.map((item) =>
          item.id === entryId ? { ...item, syncError: res.error || 'Erreur GitHub' } : item
        )
      );
      setFeedback({ tone: 'warn', text: `${target.repo} : ${res.error || 'Échec du pull.'}` });
      return;
    }

    const d = res.data;
    const latestRel = d.releases.find((r) => !r.prerelease) ?? d.releases[0];
    setEntries((prev) =>
      prev.map((item) =>
        item.id === entryId
          ? {
              ...item,
              latestVersion: d.latestVersion || item.latestVersion,
              releaseUrl: latestRel?.htmlUrl || item.releaseUrl,
              publishedAt: latestRel?.publishedAt || item.publishedAt,
              releases: d.releases.length > 0 ? d.releases : item.releases,
              docMarkdown: d.readmeMarkdown || item.docMarkdown,
              licenseSpdx: d.licenseSpdx || item.licenseSpdx,
              licenseText: d.licenseText || item.licenseText,
              lastSyncedAt: d.syncedAt,
              syncError: undefined,
            }
          : item
      )
    );
    setFeedback({
      tone: 'ok',
      text: `${target.repo} synchronisé (${d.latestVersion || target.latestVersion}).`,
    });
  };

  const handleSyncAll = async () => {
    if (entries.length === 0) return;
    setSyncingIds(new Set(entries.map((e) => e.id)));
    let okCount = 0;

    const results = await Promise.all(
      entries.map(async (entry) => ({
        entry,
        res: await pullGitHubUpdates(entry.repo, { includeDocsAndLicense: true }),
      }))
    );

    setEntries((prev) =>
      prev.map((item) => {
        const match = results.find((r) => r.entry.id === item.id);
        if (!match) return item;
        if (match.res.error || !match.res.data) {
          return { ...item, syncError: match.res.error };
        }
        okCount += 1;
        const d = match.res.data;
        const latestRel = d.releases.find((r) => !r.prerelease) ?? d.releases[0];
        return {
          ...item,
          latestVersion: d.latestVersion || item.latestVersion,
          releaseUrl: latestRel?.htmlUrl || item.releaseUrl,
          publishedAt: latestRel?.publishedAt || item.publishedAt,
          releases: d.releases.length > 0 ? d.releases : item.releases,
          docMarkdown: d.readmeMarkdown || item.docMarkdown,
          licenseSpdx: d.licenseSpdx || item.licenseSpdx,
          licenseText: d.licenseText || item.licenseText,
          lastSyncedAt: d.syncedAt,
          syncError: undefined,
        };
      })
    );

    setSyncingIds(new Set());
    setFeedback({
      tone: okCount > 0 ? 'ok' : 'warn',
      text: `${okCount}/${entries.length} dépôt${entries.length > 1 ? 's' : ''} synchronisé${
        entries.length > 1 ? 's' : ''
      }. README, docs et licences régénérés.`,
    });
  };

  const handleScanAccount = async () => {
    const owner = config.owner.trim() || 'monority';
    setScanningAccount(true);
    setFeedback(null);
    const res = await fetchUserPublicRepos(owner);
    setScanningAccount(false);

    if (res.error || !res.repos) {
      setFeedback({ tone: 'warn', text: res.error || `Impossible de scanner @${owner}.` });
      return;
    }

    const existingSlugs = new Set(entries.map((e) => e.repo.toLowerCase()));
    const added: RepoEntry[] = [];
    for (const r of res.repos) {
      if (existingSlugs.has(r.fullName.toLowerCase())) continue;
      if (r.name.toLowerCase() === slugify(config.repoName || 'monority-hub')) continue;
      const fallbackLicense =
        getLicenseDefinition(r.licenseSpdx)?.buildText(
          new Date().getFullYear(),
          config.owner || 'Monority'
        ) || `Licence : ${r.licenseSpdx}`;

      added.push({
        id: `scan-${r.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slug: slugify(r.name),
        name: r.name,
        repo: r.fullName,
        summary: r.description,
        homepage: r.homepage,
        latestVersion: 'latest',
        releaseUrl: `https://github.com/${r.fullName}/releases`,
        publishedAt: r.pushedAt,
        licenseSpdx: r.licenseSpdx,
        licenseText: fallbackLicense,
        docPath: 'README.md',
        docMarkdown: `# ${r.name}\n\n${r.description}\n`,
        releases: [],
      });
    }

    if (added.length === 0) {
      setFeedback({
        tone: 'neutral',
        text: `${res.repos.length} dépôts publics trouvés sur @${owner} — tous sont déjà dans ta liste.`,
      });
      return;
    }

    setEntries((prev) => [...prev, ...added]);
    setFeedback({
      tone: 'ok',
      text: `${added.length} dépôt${added.length > 1 ? 's' : ''} public${
        added.length > 1 ? 's' : ''
      } de @${owner} importé${added.length > 1 ? 's' : ''}. Clique sur « Pull tout » pour récupérer leurs releases et README.`,
    });
  };

  const handleDownloadZip = async () => {
    setExportingZip(true);
    try {
      const zip = new JSZip();
      for (const file of files) {
        zip.file(file.path, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugify(config.repoName || 'mes-apps')}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        tone: 'ok',
        text: `Archive ${slugify(config.repoName || 'mes-apps')}.zip prête à être décompressée et poussée sur GitHub.`,
      });
    } finally {
      setExportingZip(false);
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

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleEditActiveFileContent = (nextContent: string) => {
    if (!activeFile.editableAppId || !activeFile.editableField) return;
    const appId = activeFile.editableAppId;
    const field = activeFile.editableField;
    setEntries((prev) =>
      prev.map((item) => (item.id === appId ? { ...item, [field]: nextContent } : item))
    );
  };

  const gitCommands = `git init
git add .
git commit -m "init: dépôt central des applications"
git branch -M main
git remote add origin https://github.com/${config.owner || 'ton-pseudo'}/${slugify(config.repoName || 'mes-apps')}.git
git push -u origin main`;

  const renderFileIcon = (file: GeneratedRepoFile) => {
    if (file.path.startsWith('licenses/')) return <Scale className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
    if (file.kind === 'json') return <FileJson className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
    if (file.kind === 'yaml' || file.kind === 'javascript') {
      return <FileCode2 className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
    }
    return <FileText className="w-3.5 h-3.5 shrink-0 text-zinc-400" />;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] dark:bg-[#0B0D12] text-[#09090B] dark:text-zinc-100">
      {/* Top Bar: 3 clean zones separated by gap-8 */}
      <header className="h-14 sticky top-0 z-20 px-4 sm:px-6 lg:px-8 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#11141B]/95 backdrop-blur-sm">
        <div className="max-w-[1400px] mx-auto h-full flex items-center justify-between gap-8">
          <div className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap shrink-0">
            <FolderGit2 className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>DepotHub</span>
          </div>

          <nav
            aria-label="Fichiers clés du dépôt"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600 dark:text-zinc-400"
          >
            {[
              ['README.md', 'README'],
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
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeFile.path === path
                    ? 'text-zinc-950 dark:text-zinc-50 underline underline-offset-8 decoration-blue-600'
                    : 'hover:text-zinc-950 dark:hover:text-zinc-100'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Passer en thème clair' : 'Passer en thème sombre'}
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              disabled={exportingZip}
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingZip ? 'Création...' : 'Télécharger le dépôt (.zip)'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 2-column workspace */}
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 text-balance">
              Générateur de dépôt GitHub centralisé
            </h1>
            <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              Pas besoin de site web : liste tes dépôts ci-dessous pour générer un repo GitHub prêt à pousser avec son{' '}
              <code className="font-mono text-xs">README.md</code>, les docs de présentation, les licences et la GitHub Action qui pull automatiquement les nouvelles releases.
            </p>
          </div>
          <p className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
            {entries.length} app{entries.length > 1 ? 's' : ''} · {files.length} fichiers générés
          </p>
        </div>

        {feedback && (
          <div
            role="status"
            className={`px-4 py-2.5 rounded-lg border text-xs ${
              feedback.tone === 'ok'
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                : feedback.tone === 'warn'
                  ? 'border-amber-200 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Repo settings & compact apps list */}
          <div className="lg:col-span-4 space-y-6">
            {/* Add app repo */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-zinc-50">
                  Applications listées
                </h2>
                <div className="flex items-center gap-3 text-xs">
                  {hasExamples && (
                    <button
                      type="button"
                      onClick={() => setEntries((prev) => prev.filter((e) => !e.isExample))}
                      className="text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-100 underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >
                      Vider exemples
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={scanningAccount}
                    onClick={handleScanAccount}
                    className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    {scanningAccount && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Scanner @{config.owner || 'monority'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={syncingIds.size > 0 || entries.length === 0}
                    onClick={handleSyncAll}
                    className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingIds.size > 0 ? 'animate-spin' : ''}`} />
                    <span>Pull tout</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleAddRepo} className="flex gap-2">
                <input
                  type="text"
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="utilisateur/mon-app"
                  aria-label="Dépôt GitHub à ajouter"
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
                />
                <button
                  type="submit"
                  disabled={adding || !repoInput.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>Ajouter</span>
                </button>
              </form>

              {entries.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center">
                  Ajoute un premier dépôt GitHub (public ou privé) pour remplir le README et la GitHub Action.
                </p>
              ) : (
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80 -mx-5 border-t border-zinc-100 dark:border-zinc-800/80">
                  {entries.map((entry) => {
                    const isSyncing = syncingIds.has(entry.id);
                    return (
                      <li key={entry.id} className="px-5 py-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                              {entry.name}
                            </p>
                            <div className="flex items-center gap-1.5 text-xs font-mono text-zinc-500 dark:text-zinc-400 mt-0.5">
                              <GitBranch className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <input
                                type="text"
                                value={entry.repo}
                                onChange={(e) =>
                                  setEntries((prev) =>
                                    prev.map((item) =>
                                      item.id === entry.id ? { ...item, repo: e.target.value } : item
                                    )
                                  )
                                }
                                aria-label={`Dépôt GitHub de ${entry.name}`}
                                className="min-w-0 flex-1 bg-transparent border-b border-transparent hover:border-zinc-300 dark:hover:border-zinc-700 focus:border-blue-600 focus:outline-none text-zinc-600 dark:text-zinc-300"
                              />
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0">
                                {entry.latestVersion}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={isSyncing}
                              onClick={() => handleSyncOne(entry.id)}
                              aria-label={`Synchroniser ${entry.repo}`}
                              className="p-1.5 rounded-md text-zinc-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEntries((prev) => prev.filter((item) => item.id !== entry.id))
                              }
                              aria-label={`Retirer ${entry.name}`}
                              className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          value={entry.summary}
                          onChange={(e) =>
                            setEntries((prev) =>
                              prev.map((item) =>
                                item.id === entry.id ? { ...item, summary: e.target.value } : item
                              )
                            )
                          }
                          aria-label={`Présentation courte de ${entry.name}`}
                          placeholder="Courte phrase de présentation pour le README..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/70 text-zinc-700 dark:text-zinc-300"
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Repo metadata & sync options */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 space-y-4">
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-zinc-50">
                Options du dépôt central
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Ton pseudo GitHub
                  </label>
                  <input
                    type="text"
                    value={config.owner}
                    onChange={(e) => setConfig((prev) => ({ ...prev, owner: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#11141B] text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Nom du dépôt
                  </label>
                  <input
                    type="text"
                    value={config.repoName}
                    onChange={(e) => setConfig((prev) => ({ ...prev, repoName: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#11141B] text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Titre du README.md
                </label>
                <input
                  type="text"
                  value={config.title}
                  onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#11141B] text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Introduction
                </label>
                <textarea
                  rows={2}
                  value={config.description}
                  onChange={(e) => setConfig((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#11141B] text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enableDailyCron}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, enableDailyCron: e.target.checked }))
                    }
                  />
                  <span>Pull automatique chaque jour (cron GitHub Action)</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.syncDocs}
                    onChange={(e) => setConfig((prev) => ({ ...prev, syncDocs: e.target.checked }))}
                  />
                  <span>Copier les docs de présentation dans docs/</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.syncLicenses}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, syncLicenses: e.target.checked }))
                    }
                  />
                  <span>Copier les licences dans licenses/</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.generateReleasesLog}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, generateReleasesLog: e.target.checked }))
                    }
                  />
                  <span>Générer RELEASES.md (journal des versions)</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enableWebhookDispatch}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, enableWebhookDispatch: e.target.checked }))
                    }
                  />
                  <span>Activer repository_dispatch (sync instantanée à chaque release)</span>
                </label>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: GitHub Repository File Browser & Preview */}
          <div className="lg:col-span-8 space-y-6">
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] overflow-hidden">
              {/* Repo browser header */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {config.owner || 'mon-pseudo'}/{slugify(config.repoName || 'mes-apps')}
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                    /
                  </span>
                  <span className="font-mono text-xs text-blue-600 dark:text-blue-400 truncate">
                    {activeFile.path}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {activeFile.kind === 'markdown' && (
                    <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-800">
                      <button
                        type="button"
                        onClick={() => setViewerMode('preview')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          viewerMode === 'preview'
                            ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        <span>Rendu</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewerMode('raw')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          viewerMode === 'raw'
                            ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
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
                          prev === 'edit'
                            ? activeFile.kind === 'markdown'
                              ? 'preview'
                              : 'raw'
                            : 'edit'
                        )
                      }
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewerMode === 'edit'
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {viewerMode === 'edit' ? 'Terminer' : 'Éditer'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopy('file', activeFile.content)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'file' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'file' ? 'Copié' : 'Copier'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadCurrentFile}
                    aria-label="Télécharger ce fichier"
                    className="p-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Split file tree + file content */}
              <div className="grid grid-cols-1 md:grid-cols-12 min-h-[520px]">
                {/* File Tree */}
                <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-zinc-800 py-2 overflow-y-auto max-h-[620px]">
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

                {/* File Content Viewer */}
                <div className="md:col-span-8 p-5 overflow-auto max-h-[620px]">
                  {viewerMode === 'edit' && activeFile.editableAppId ? (
                    <textarea
                      value={activeFile.content}
                      onChange={(e) => handleEditActiveFileContent(e.target.value)}
                      rows={22}
                      className="w-full h-full min-h-[460px] p-3.5 text-xs font-mono leading-relaxed rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                    />
                  ) : viewerMode === 'preview' && activeFile.kind === 'markdown' ? (
                    <MarkdownView content={activeFile.content} />
                  ) : (
                    <pre className="text-xs font-mono leading-relaxed text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words">
                      <code>{activeFile.content}</code>
                    </pre>
                  )}
                </div>
              </div>
            </section>

            {/* Quick-start git push snippet */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-zinc-500" aria-hidden="true" />
                  <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Déployer sur ton dépôt GitHub en 30 secondes
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('git', gitCommands)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === 'git' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'git' ? 'Copié' : 'Copier les commandes'}</span>
                </button>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Télécharge le <code className="font-mono">.zip</code>, décompresse-le dans un dossier local, puis pousse-le sur un nouveau dépôt GitHub vide. La GitHub Action tournera ensuite toute seule.
              </p>
              <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-xs font-mono leading-relaxed overflow-x-auto">
                <code>{gitCommands}</code>
              </pre>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
