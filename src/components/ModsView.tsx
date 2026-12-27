import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Gamepad2,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Badge } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { EmptyState } from '@monority/ui/empty-state';
import { IconButton } from '@monority/ui/icon-button';
import { Input } from '@monority/ui/input';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { SearchField } from '@monority/ui/search-field';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Tooltip } from '@monority/ui/tooltip';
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

const PLATFORM_OPTIONS = PLATFORMS.map((p) => ({ value: p, label: p }));

const LOADER_OPTIONS = [
  { value: 'fabric', label: 'fabric' },
  { value: 'neoforge', label: 'neoforge' },
  { value: 'forge', label: 'forge' },
  { value: 'quilt', label: 'quilt' },
  { value: '', label: 'autre' },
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

  const modpackSelectOptions = useMemo(
    () => [
      { value: '', label: 'Sans modpack' },
      ...modpacks.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.gameVersion} · ${p.loader})`,
      })),
    ],
    [modpacks]
  );

  const packFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'Tous les modpacks' },
      ...modpacks.map((p) => ({ value: p.id, label: `${p.name} (${p.gameVersion})` })),
      { value: '__none__', label: 'Hors modpack' },
    ],
    [modpacks]
  );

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
      <PageHeader>
        <PageHeaderMain>
          <PageHeaderTitle>Mods, Extensions &amp; Modpacks</PageHeaderTitle>
          <PageHeaderDescription>
            Regroupe tes mods par jeu ou modpack et vérifie les nouvelles versions automatiquement via Modrinth v2 et GitHub.
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          <Button
            variant="outline"
            size="sm"
            loading={checkingAll}
            disabled={mods.length === 0}
            iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void handleCheckAll()}
          >
            {checkingAll ? 'Vérification…' : 'Tout vérifier'}
          </Button>
          <Button
            variant={showAddPack ? 'secondary' : 'outline'}
            size="sm"
            iconLeading={<Layers className="h-3.5 w-3.5" />}
            onClick={() => setShowAddPack((v) => !v)}
          >
            Nouveau modpack
          </Button>
          <Button
            variant="primary"
            size="sm"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setShowAddMod((v) => !v)}
          >
            Ajouter un mod
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {notice && <Callout size="sm" tone="info" description={notice} />}

      {/* Modpacks strip */}
      {(modpacks.length > 0 || showAddPack) && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
              Modpacks &amp; profils ({modpacks.length})
            </h2>
          </div>

          {showAddPack && (
            <form
              onSubmit={handleAddPackSubmit}
              className="grid grid-cols-1 gap-2.5 border-b border-[var(--mr-border-subtle)] pb-4 sm:grid-cols-5"
            >
              <div className="sm:col-span-2">
                <Input
                  size="sm"
                  label="Nom du modpack"
                  value={packName}
                  onChange={(e) => setPackName(e.target.value)}
                  placeholder="Ex. Survival Perf"
                  required
                />
              </div>
              <Input
                size="sm"
                label="Jeu"
                value={packGame}
                onChange={(e) => setPackGame(e.target.value)}
                placeholder="Minecraft"
              />
              <Input
                size="sm"
                label="Version"
                value={packGameVersion}
                onChange={(e) => setPackGameVersion(e.target.value)}
                placeholder="1.21.4"
                className="font-mono"
              />
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Select
                    size="sm"
                    label="Loader"
                    value={packLoader}
                    onChange={(e) => setPackLoader(e.target.value)}
                    options={LOADER_OPTIONS}
                  />
                </div>
                <Button type="submit" variant="primary" size="sm">
                  Créer
                </Button>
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
                    className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-xs transition-colors ${
                      active
                        ? 'border-[var(--mr-accent-solid)] bg-[var(--mr-bg-sunken)]'
                        : 'border-[var(--mr-border-subtle)] hover:border-[var(--mr-border-default)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPackFilter(active ? 'all' : pack.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-medium text-[var(--mr-text-primary)]">
                        {pack.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Badge size="sm" variant="outline" tone="neutral">
                          {pack.game} {pack.gameVersion}
                        </Badge>
                        {pack.loader && (
                          <Badge size="sm" tone="info">
                            {pack.loader}
                          </Badge>
                        )}
                        <Badge size="sm" tone="neutral">
                          {count} mod{count > 1 ? 's' : ''}
                        </Badge>
                      </div>
                    </button>
                    <Tooltip content="Supprimer ce modpack">
                      <IconButton
                        variant="ghost"
                        tone="danger"
                        size="sm"
                        label="Supprimer ce modpack"
                        onClick={() => {
                          if (packFilter === pack.id) setPackFilter('all');
                          onDeleteModpack(pack.id);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </Tooltip>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* Add mod panel (with live Modrinth search) */}
      {showAddMod && (
        <Card padding="md" className="space-y-3">
          <div className="flex flex-col gap-2 border-b border-[var(--mr-border-subtle)] pb-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <SearchField
                size="sm"
                value={mrQuery}
                onChange={(e) => setMrQuery(e.target.value)}
                onClear={() => {
                  setMrQuery('');
                  setMrHits([]);
                }}
                clearable
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearchModrinth();
                  }
                }}
                placeholder="Rechercher directement sur Modrinth (ex. sodium, lithium, iris)…"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              loading={mrSearching}
              onClick={() => void handleSearchModrinth()}
            >
              Chercher sur Modrinth
            </Button>
          </div>

          {mrHits.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {mrHits.map((hit) => (
                <button
                  key={hit.slug}
                  type="button"
                  onClick={() => void handlePickModrinthHit(hit)}
                  className="rounded-md border border-[var(--mr-border-subtle)] px-3 py-2 text-left transition-colors hover:bg-[var(--mr-bg-sunken)]"
                >
                  <p className="text-xs font-medium text-[var(--mr-text-primary)]">
                    {hit.title}{' '}
                    <span className="font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                      ({hit.slug})
                    </span>
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--mr-text-secondary)]">
                    {hit.description}
                  </p>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleAddModSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <Input
                size="sm"
                label="Nom"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nom du mod ou extension"
                required
              />
            </div>
            <Input
              size="sm"
              label="Jeu / hôte"
              value={gameOrHost}
              onChange={(e) => setGameOrHost(e.target.value)}
              placeholder="Minecraft, VS Code…"
            />
            <Select
              size="sm"
              label="Plateforme"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as ModItem['platform'])}
              options={PLATFORM_OPTIONS}
            />
            <div className="sm:col-span-2">
              <Select
                size="sm"
                label="Modpack"
                value={modpackId}
                onChange={(e) => setModpackId(e.target.value)}
                options={modpackSelectOptions}
              />
            </div>

            <div className="sm:col-span-2">
              <Input
                size="sm"
                label="Slug Modrinth"
                value={modrinthSlug}
                onChange={(e) => setModrinthSlug(e.target.value)}
                placeholder="Optionnel (ex. sodium)"
                className="font-mono"
              />
            </div>
            <Input
              size="sm"
              label="Installée"
              value={installedVersion}
              onChange={(e) => setInstalledVersion(e.target.value)}
              placeholder="1.0.0"
              className="font-mono"
            />
            <Input
              size="sm"
              label="Dernière"
              value={latestVersion}
              onChange={(e) => setLatestVersion(e.target.value)}
              placeholder="1.0.0"
              className="font-mono"
            />
            <div className="sm:col-span-2">
              <Input
                size="sm"
                type="url"
                label="URL source"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://modrinth.com/mod/..."
                className="font-mono"
              />
            </div>

            <div className="sm:col-span-5">
              <Input
                size="sm"
                label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Dépendances, config…"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" variant="primary" size="sm" fullWidth>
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
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
                clearable
                placeholder="Filtrer les mods…"
              />
            </div>
            <div className="w-48">
              <Select
                size="sm"
                value={packFilter}
                onChange={(e) => setPackFilter(e.target.value)}
                options={packFilterOptions}
              />
            </div>
          </div>

          <SegmentedControl
            size="sm"
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as 'all' | 'update' | 'ok')}
            options={[
              { value: 'all', label: `Tout (${mods.length})` },
              { value: 'update', label: 'MAJ dispo' },
              { value: 'ok', label: 'À jour' },
            ]}
          />
        </div>
      </Card>

      {/* Mods table */}
      <Card padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Gamepad2 className="h-5 w-5" />}
              title={
                mods.length === 0 ? 'Aucun mod suivi pour le moment' : 'Aucun mod pour ce filtre'
              }
              description="Crée un modpack ou ajoute un mod Modrinth / GitHub pour activer la vérification automatique de version et de compatibilité."
              action={
                mods.length === 0 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    iconLeading={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setShowAddMod(true)}
                  >
                    Ajouter un mod
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-tertiary)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Mod &amp; Modpack</th>
                  <th className="px-4 py-2.5 font-medium">Installée</th>
                  <th className="px-4 py-2.5 font-medium">Dernière</th>
                  <th className="px-4 py-2.5 font-medium">État &amp; Compatibilité</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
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
                    <tr key={mod.id} className="hover:bg-[var(--mr-bg-sunken)]/60">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[var(--mr-text-primary)]">
                            {mod.name}
                          </span>
                          <Badge size="sm" variant="outline" tone="neutral">
                            {mod.platform}
                          </Badge>
                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--mr-text-tertiary)] hover:text-[var(--mr-text-primary)]"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--mr-text-tertiary)]">
                          {mod.gameOrHost}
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
                          className="w-28 rounded border border-[var(--mr-border-control)] bg-transparent px-2 py-1 font-mono text-xs tabular-nums text-[var(--mr-text-primary)] focus:bg-[var(--mr-bg-surface)] focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={mod.latestVersion}
                          onChange={(e) => onUpdateMod(mod.id, { latestVersion: e.target.value })}
                          className="w-28 rounded border border-[var(--mr-border-control)] bg-transparent px-2 py-1 font-mono text-xs tabular-nums text-[var(--mr-text-primary)] focus:bg-[var(--mr-bg-surface)] focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            size="sm"
                            dot
                            tone={
                              status === 'update_available'
                                ? 'warning'
                                : status === 'up_to_date'
                                  ? 'success'
                                  : 'neutral'
                            }
                          >
                            {status === 'update_available'
                              ? 'MAJ disponible'
                              : status === 'up_to_date'
                                ? 'À jour'
                                : 'Non vérifié'}
                          </Badge>
                          {incompatible && (
                            <Badge
                              size="sm"
                              tone="danger"
                              iconLeading={<AlertTriangle className="h-3 w-3" />}
                            >
                              Incompatible {pack?.gameVersion}
                            </Badge>
                          )}
                        </div>
                        {mod.lastCheckedAt && (
                          <p className="mt-1 text-[11px] text-[var(--mr-text-tertiary)]">
                            Vérifié {formatRelativeDate(mod.lastCheckedAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {status === 'update_available' && (
                            <Button
                              variant="outline"
                              tone="success"
                              size="sm"
                              iconLeading={<Check className="h-3 w-3" />}
                              onClick={() =>
                                onUpdateMod(mod.id, { installedVersion: mod.latestVersion })
                              }
                            >
                              MAJ faite
                            </Button>
                          )}
                          <Tooltip content="Vérifier sur Modrinth / GitHub">
                            <IconButton
                              variant="ghost"
                              size="sm"
                              loading={checking}
                              label="Vérifier sur Modrinth / GitHub"
                              onClick={() => void handleCheckOne(mod)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip content="Supprimer ce mod">
                            <IconButton
                              variant="ghost"
                              tone="danger"
                              size="sm"
                              label="Supprimer"
                              onClick={() => onDeleteMod(mod.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </IconButton>
                          </Tooltip>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
