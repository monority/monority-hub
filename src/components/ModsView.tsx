import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Gamepad2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { computeModStatus, safeExternalUrl } from '../lib/audit';
import { formatRelativeDate, parseGitHubRepo, pullGitHubUpdates } from '../lib/github';
import {
  extractModrinthSlug,
  fetchModrinthLatestVersion,
  searchModrinthProjects,
  type ModrinthSearchHit,
} from '../lib/modrinth';
import type { ModItem, Modpack } from '../types';

interface ModsViewProps {
  mods: ModItem[];
  modpacks: Modpack[];
  onAddMod: (mod: Omit<ModItem, 'id'>) => void;
  onUpdateMod: (id: string, patch: Partial<ModItem>) => void;
  onDeleteMod: (id: string) => void;
  onAddModpack: (pack: Omit<Modpack, 'id'>) => void;
  onDeleteModpack: (id: string) => void;
}

const PLATFORMS: ModItem['platform'][] = [
  'Modrinth',
  'GitHub',
  'CurseForge',
  'Nexus',
  'Steam Workshop',
  'Local',
];

export function ModsView({
  mods,
  modpacks,
  onAddMod,
  onUpdateMod,
  onDeleteMod,
  onAddModpack,
  onDeleteModpack,
}: ModsViewProps) {
  const [search, setSearch] = useState('');
  const [packFilter, setPackFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'update' | 'ok'>('all');
  const [showAddMod, setShowAddMod] = useState(false);
  const [showAddPack, setShowAddPack] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Add mod state
  const [name, setName] = useState('');
  const [gameOrHost, setGameOrHost] = useState('Minecraft');
  const [platform, setPlatform] = useState<ModItem['platform']>('Modrinth');
  const [modpackId, setModpackId] = useState<string>('');
  const [modrinthSlug, setModrinthSlug] = useState('');
  const [installedVersion, setInstalledVersion] = useState('1.0.0');
  const [latestVersion, setLatestVersion] = useState('1.0.0');
  const [sourceUrl, setSourceUrl] = useState('');
  const [notes, setNotes] = useState('');

  // Modrinth live search helper
  const [mrQuery, setMrQuery] = useState('');
  const [mrSearching, setMrSearching] = useState(false);
  const [mrHits, setMrHits] = useState<ModrinthSearchHit[]>([]);

  // Add modpack state
  const [packName, setPackName] = useState('');
  const [packGame, setPackGame] = useState('Minecraft');
  const [packGameVersion, setPackGameVersion] = useState('1.21.4');
  const [packLoader, setPackLoader] = useState('fabric');

  const packMap = useMemo(() => new Map(modpacks.map((p) => [p.id, p])), [modpacks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mods.filter((m) => {
      if (packFilter === '__none__' && m.modpackId) return false;
      if (packFilter !== 'all' && packFilter !== '__none__' && m.modpackId !== packFilter) {
        return false;
      }
      const st = computeModStatus(m);
      if (statusFilter === 'update' && st !== 'update_available') return false;
      if (statusFilter === 'ok' && st !== 'up_to_date') return false;
      if (q) {
        return (
          m.name.toLowerCase().includes(q) ||
          m.gameOrHost.toLowerCase().includes(q) ||
          (m.modrinthSlug ?? '').toLowerCase().includes(q) ||
          (m.notes ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [mods, packFilter, statusFilter, search]);

  const handleSearchModrinth = async () => {
    if (mrQuery.trim().length < 2) return;
    setMrSearching(true);
    const res = await searchModrinthProjects(mrQuery);
    setMrHits(res.hits);
    setMrSearching(false);
  };

  const handlePickModrinthHit = async (hit: ModrinthSearchHit) => {
    setName(hit.title);
    setPlatform('Modrinth');
    setModrinthSlug(hit.slug);
    setSourceUrl(`https://modrinth.com/mod/${hit.slug}`);
    setMrHits([]);

    const pack = modpackId ? packMap.get(modpackId) : undefined;
    const latestRes = await fetchModrinthLatestVersion(hit.slug, {
      gameVersion: pack?.gameVersion,
      loader: pack?.loader,
    });
    if (latestRes.data) {
      setLatestVersion(latestRes.data.versionNumber);
      setInstalledVersion(latestRes.data.versionNumber);
    }
  };

  const checkOneMod = async (mod: ModItem): Promise<string | null> => {
    setCheckingId(mod.id);
    const pack = mod.modpackId ? packMap.get(mod.modpackId) : undefined;

    if (mod.platform === 'Modrinth' || extractModrinthSlug(mod.modrinthSlug || mod.sourceUrl)) {
      const slug = mod.modrinthSlug || extractModrinthSlug(mod.sourceUrl) || '';
      if (slug) {
        const res = await fetchModrinthLatestVersion(slug, {
          gameVersion: pack?.gameVersion,
          loader: pack?.loader,
        });
        setCheckingId(null);
        if (res.data) {
          onUpdateMod(mod.id, {
            modrinthSlug: slug,
            latestVersion: res.data.versionNumber,
            supportedGameVersions: res.data.gameVersions,
            sourceUrl: mod.sourceUrl || res.data.projectUrl,
            lastCheckedAt: new Date().toISOString(),
          });
          return `${mod.name} : Modrinth ${res.data.versionNumber}`;
        }
        return res.error || 'Échec Modrinth';
      }
    }

    const ghSlug = mod.sourceUrl ? parseGitHubRepo(mod.sourceUrl) : null;
    if (ghSlug) {
      const res = await pullGitHubUpdates(ghSlug);
      setCheckingId(null);
      if (res.data?.latestVersion) {
        onUpdateMod(mod.id, {
          latestVersion: res.data.latestVersion,
          lastCheckedAt: new Date().toISOString(),
        });
        return `${mod.name} : GitHub ${res.data.latestVersion}`;
      }
      return res.error || 'Aucune release GitHub';
    }

    setCheckingId(null);
    return `${mod.name} : renseigne un slug Modrinth ou un lien GitHub pour l’auto-check.`;
  };

  const handleCheckOne = async (mod: ModItem) => {
    setNotice(null);
    const msg = await checkOneMod(mod);
    if (msg) setNotice(msg);
  };

  const handleCheckAll = async () => {
    setCheckingAll(true);
    setNotice(null);
    let checked = 0;
    for (const mod of filtered) {
      const canAuto =
        mod.platform === 'Modrinth' ||
        Boolean(mod.modrinthSlug) ||
        Boolean(mod.sourceUrl && parseGitHubRepo(mod.sourceUrl));
      if (!canAuto) continue;
      await checkOneMod(mod);
      checked += 1;
    }
    setCheckingAll(false);
    setNotice(
      checked > 0
        ? `${checked} mod(s) vérifié(s) via Modrinth / GitHub.`
        : 'Aucun mod Modrinth ou GitHub dans la vue actuelle.'
    );
  };

  const handleAddModSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const pack = modpackId ? packMap.get(modpackId) : undefined;
    onAddMod({
      name: name.trim(),
      gameOrHost: (pack?.game || gameOrHost).trim() || 'Autre',
      platform,
      modpackId: modpackId || undefined,
      modrinthSlug: modrinthSlug.trim() || extractModrinthSlug(sourceUrl) || undefined,
      installedVersion: installedVersion.trim() || '1.0.0',
      latestVersion: latestVersion.trim() || installedVersion.trim() || '1.0.0',
      sourceUrl: sourceUrl.trim() || undefined,
      notes: notes.trim() || undefined,
      enabled: true,
    });
    setName('');
    setModrinthSlug('');
    setSourceUrl('');
    setNotes('');
    setShowAddMod(false);
  };

  const handleAddPackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!packName.trim()) return;
    onAddModpack({
      name: packName.trim(),
      game: packGame.trim() || 'Minecraft',
      gameVersion: packGameVersion.trim() || '1.21.4',
      loader: packLoader.trim() || 'fabric',
    });
    setPackName('');
    setShowAddPack(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Mods, Extensions & Modpacks
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Regroupe tes mods par jeu/modpack et vérifie les nouvelles versions automatiquement via Modrinth v2 et GitHub.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checkingAll || mods.length === 0}
            onClick={() => void handleCheckAll()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
            <span>{checkingAll ? 'Vérification…' : 'Tout vérifier'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddPack((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Nouveau modpack</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddMod((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter un mod</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-md border border-zinc-200 bg-white px-3.5 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          {notice}
        </div>
      )}

      {/* Modpacks strip */}
      {(modpacks.length > 0 || showAddPack) && (
        <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Modpacks & profils ({modpacks.length})
            </h2>
          </div>

          {showAddPack && (
            <form
              onSubmit={handleAddPackSubmit}
              className="grid grid-cols-1 gap-2.5 border-b border-zinc-200 pb-4 sm:grid-cols-5 dark:border-zinc-800"
            >
              <input
                type="text"
                value={packName}
                onChange={(e) => setPackName(e.target.value)}
                placeholder="Nom du modpack (ex. Survival Perf)"
                required
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              <input
                type="text"
                value={packGame}
                onChange={(e) => setPackGame(e.target.value)}
                placeholder="Jeu (Minecraft)"
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              <input
                type="text"
                value={packGameVersion}
                onChange={(e) => setPackGameVersion(e.target.value)}
                placeholder="Version (1.21.4)"
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              <div className="flex gap-2">
                <select
                  value={packLoader}
                  onChange={(e) => setPackLoader(e.target.value)}
                  className="w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value="fabric">fabric</option>
                  <option value="neoforge">neoforge</option>
                  <option value="forge">forge</option>
                  <option value="quilt">quilt</option>
                  <option value="">autre</option>
                </select>
                <button
                  type="submit"
                  className="shrink-0 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  Créer
                </button>
              </div>
            </form>
          )}

          {modpacks.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {modpacks.map((pack) => {
                const count = mods.filter((m) => m.modpackId === pack.id).length;
                const active = packFilter === pack.id;
                return (
                  <div
                    key={pack.id}
                    className={`flex items-center justify-between rounded-md border px-3 py-2.5 text-xs transition-colors ${
                      active
                        ? 'border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-800/70'
                        : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPackFilter(active ? 'all' : pack.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                        {pack.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {pack.game} {pack.gameVersion} · {pack.loader || 'standard'} · {count} mod
                        {count > 1 ? 's' : ''}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (packFilter === pack.id) setPackFilter('all');
                        onDeleteModpack(pack.id);
                      }}
                      className="ml-2 rounded p-1 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400"
                      title="Supprimer ce modpack"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Add mod panel (with live Modrinth search) */}
      {showAddMod && (
        <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          {/* Quick Modrinth lookup */}
          <div className="flex flex-col gap-2 border-b border-zinc-200 pb-3 sm:flex-row sm:items-center dark:border-zinc-800">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={mrQuery}
                onChange={(e) => setMrQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearchModrinth();
                  }
                }}
                placeholder="Rechercher directement sur Modrinth (ex. sodium, lithium, iris)…"
                className="w-full rounded-md border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-8 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
            <button
              type="button"
              disabled={mrSearching}
              onClick={() => void handleSearchModrinth()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {mrSearching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Chercher sur Modrinth</span>
            </button>
          </div>

          {mrHits.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {mrHits.map((hit) => (
                <button
                  key={hit.slug}
                  type="button"
                  onClick={() => void handlePickModrinthHit(hit)}
                  className="rounded-md border border-zinc-200 px-3 py-2 text-left transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/60"
                >
                  <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {hit.title}{' '}
                    <span className="font-mono text-[11px] text-zinc-400">({hit.slug})</span>
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {hit.description}
                  </p>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleAddModSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nom du mod ou extension"
              required
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <input
              type="text"
              value={gameOrHost}
              onChange={(e) => setGameOrHost(e.target.value)}
              placeholder="Jeu / hôte (Minecraft, VS Code…)"
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-1 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as ModItem['platform'])}
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={modpackId}
              onChange={(e) => setModpackId(e.target.value)}
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">Sans modpack</option>
              {modpacks.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.gameVersion} · {p.loader})
                </option>
              ))}
            </select>

            <input
              type="text"
              value={modrinthSlug}
              onChange={(e) => setModrinthSlug(e.target.value)}
              placeholder="Slug Modrinth (optionnel)"
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <input
              type="text"
              value={installedVersion}
              onChange={(e) => setInstalledVersion(e.target.value)}
              placeholder="Version installée"
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <input
              type="text"
              value={latestVersion}
              onChange={(e) => setLatestVersion(e.target.value)}
              placeholder="Dernière version"
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="URL Modrinth / GitHub / Nexus"
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (dépendances, config…)"
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-5 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <button
              type="submit"
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Enregistrer
            </button>
          </form>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrer les mods…"
              className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>
          <select
            value={packFilter}
            onChange={(e) => setPackFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">Tous les modpacks</option>
            {modpacks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.gameVersion})
              </option>
            ))}
            <option value="__none__">Hors modpack</option>
          </select>
        </div>

        <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
          {(
            [
              ['all', `Tout (${mods.length})`],
              ['update', 'MAJ dispo'],
              ['ok', 'À jour'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                statusFilter === id
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Mods table */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Gamepad2 className="h-6 w-6 text-zinc-400" />
            <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {mods.length === 0 ? 'Aucun mod suivi pour le moment' : 'Aucun mod pour ce filtre'}
            </p>
            <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
              Crée un modpack ou ajoute un mod Modrinth / GitHub pour activer la vérification automatique de version et de compatibilité.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Mod & Modpack</th>
                  <th className="px-4 py-2.5 font-medium">Installée</th>
                  <th className="px-4 py-2.5 font-medium">Dernière</th>
                  <th className="px-4 py-2.5 font-medium">État & Compatibilité</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filtered.map((mod) => {
                  const status = computeModStatus(mod);
                  const pack = mod.modpackId ? packMap.get(mod.modpackId) : undefined;
                  const incompatible =
                    Boolean(pack?.gameVersion) &&
                    Boolean(mod.supportedGameVersions?.length) &&
                    !mod.supportedGameVersions!.includes(pack!.gameVersion);
                  const safeHref = safeExternalUrl(mod.sourceUrl);
                  const checking = checkingId === mod.id;

                  return (
                    <tr key={mod.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {mod.name}
                          </span>
                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noreferrer"
                              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {mod.gameOrHost} · {mod.platform}
                          {pack ? ` · ${pack.name} (${pack.gameVersion})` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={mod.installedVersion}
                          onChange={(e) =>
                            onUpdateMod(mod.id, { installedVersion: e.target.value })
                          }
                          className="w-28 rounded border border-zinc-200 bg-transparent px-2 py-1 font-mono text-xs tabular-nums text-zinc-900 dark:border-zinc-700 dark:text-zinc-100"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={mod.latestVersion}
                          onChange={(e) => onUpdateMod(mod.id, { latestVersion: e.target.value })}
                          className="w-28 rounded border border-zinc-200 bg-transparent px-2 py-1 font-mono text-xs tabular-nums text-zinc-900 dark:border-zinc-700 dark:text-zinc-100"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <p
                          className={`font-medium ${
                            status === 'update_available'
                              ? 'text-amber-600 dark:text-amber-400'
                              : status === 'up_to_date'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {status === 'update_available'
                            ? 'MAJ disponible'
                            : status === 'up_to_date'
                              ? 'À jour'
                              : 'Non vérifié'}
                        </p>
                        {incompatible && (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400">
                            <AlertTriangle className="h-3 w-3" />
                            <span>Pas encore en {pack?.gameVersion}</span>
                          </p>
                        )}
                        {mod.lastCheckedAt && (
                          <p className="text-[11px] text-zinc-400">
                            Vérifié {formatRelativeDate(mod.lastCheckedAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {status === 'update_available' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateMod(mod.id, { installedVersion: mod.latestVersion })
                              }
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              <Check className="h-3 w-3" />
                              <span>MAJ faite</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={checking}
                            onClick={() => void handleCheckOne(mod)}
                            className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                            title="Vérifier sur Modrinth / GitHub"
                          >
                            {checking ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMod(mod.id)}
                            className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            title="Supprimer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
