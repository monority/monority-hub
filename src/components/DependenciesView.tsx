import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileUp,
  FolderSearch,
  Loader2,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  auditDependenciesAgainstNpm,
  auditVulnerabilitiesOsv,
  parsePackageJsonDeps,
  safeExternalUrl,
} from '../lib/audit';
import { parseCargoTomlDeps } from '../lib/localScanner';
import { formatRelativeDate } from '../lib/github';
import type { DependencyCheck, DepUpdateKind, RepoEntry, VulnSeverity } from '../types';

interface DependenciesViewProps {
  projects: RepoEntry[];
  auditingIds: Set<string>;
  auditingAll: boolean;
  onAuditOneProject: (projectId: string) => void;
  onAuditAllProjects: () => void;
  onAuditCveOneProject: (projectId: string) => void;
  onSaveProjectDeps: (projectId: string, deps: DependencyCheck[]) => void;
  onOpenLocalScanner: (projectId?: string) => void;
}

const UPDATE_LABELS: Record<DepUpdateKind, string> = {
  major: 'Majeure',
  minor: 'Mineure',
  patch: 'Patch',
  up_to_date: 'À jour',
  unknown: 'Non vérifié',
};

const SEV_LABELS: Record<VulnSeverity, string> = {
  critical: 'Critique',
  high: 'Haute',
  medium: 'Moyenne',
  low: 'Faible',
  unknown: 'Info',
};

export function DependenciesView({
  projects,
  auditingIds,
  auditingAll,
  onAuditOneProject,
  onAuditAllProjects,
  onAuditCveOneProject,
  onSaveProjectDeps,
  onOpenLocalScanner,
}: DependenciesViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id ?? '__all__');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'cve' | 'outdated' | 'major' | 'ok'>(
    'all'
  );
  const [ecosystemFilter, setEcosystemFilter] = useState<'all' | 'npm' | 'crates.io'>('all');
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteFormat, setPasteFormat] = useState<'package.json' | 'Cargo.toml'>('package.json');
  const [rawManifest, setRawManifest] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [auditingLocal, setAuditingLocal] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const activeProject =
    selectedProjectId === '__all__'
      ? null
      : projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null;

  const allRows = useMemo(() => {
    const targetProjects =
      selectedProjectId === '__all__'
        ? projects
        : activeProject
          ? [activeProject]
          : [];
    return targetProjects.flatMap((p) =>
      (p.dependencies ?? []).map((dep) => ({ project: p, dep }))
    );
  }, [projects, selectedProjectId, activeProject]);

  const stats = useMemo(() => {
    const total = allRows.length;
    const major = allRows.filter((r) => r.dep.updateKind === 'major').length;
    const minorPatch = allRows.filter(
      (r) => r.dep.updateKind === 'minor' || r.dep.updateKind === 'patch'
    ).length;
    const ok = allRows.filter((r) => r.dep.updateKind === 'up_to_date').length;
    const cveDeps = allRows.filter((r) => (r.dep.vulnerabilities?.length ?? 0) > 0).length;
    const totalVulns = allRows.reduce(
      (acc, r) => acc + (r.dep.vulnerabilities?.length ?? 0),
      0
    );
    return { total, major, minorPatch, ok, cveDeps, totalVulns };
  }, [allRows]);

  const filteredRows = useMemo(() => {
    return allRows
      .filter(({ dep }) => {
        const eco = dep.ecosystem ?? 'npm';
        if (ecosystemFilter !== 'all' && eco !== ecosystemFilter) return false;
        if (severityFilter === 'cve') return (dep.vulnerabilities?.length ?? 0) > 0;
        if (severityFilter === 'major') return dep.updateKind === 'major';
        if (severityFilter === 'outdated') {
          return (
            dep.updateKind === 'major' ||
            dep.updateKind === 'minor' ||
            dep.updateKind === 'patch'
          );
        }
        if (severityFilter === 'ok') return dep.updateKind === 'up_to_date';
        return true;
      })
      .sort((a, b) => {
        const vulnDiff =
          (b.dep.vulnerabilities?.length ?? 0) - (a.dep.vulnerabilities?.length ?? 0);
        if (vulnDiff !== 0) return vulnDiff;
        const order: Record<DepUpdateKind, number> = {
          major: 0,
          minor: 1,
          patch: 2,
          unknown: 3,
          up_to_date: 4,
        };
        return order[a.dep.updateKind] - order[b.dep.updateKind];
      });
  }, [allRows, severityFilter, ecosystemFilter]);

  const upgradeCommand = useMemo(() => {
    const outdatedNpm = filteredRows.filter(
      ({ dep }) =>
        (dep.ecosystem ?? 'npm') === 'npm' &&
        (dep.updateKind === 'major' ||
          dep.updateKind === 'minor' ||
          dep.updateKind === 'patch' ||
          (dep.vulnerabilities?.length ?? 0) > 0) &&
        dep.latestVersion
    );
    if (outdatedNpm.length === 0) return '';
    const unique = new Map<string, string>();
    for (const { dep } of outdatedNpm) {
      if (dep.latestVersion) unique.set(dep.name, dep.latestVersion);
    }
    const pkgs = Array.from(unique.entries())
      .slice(0, 12)
      .map(([name, ver]) => `${name}@^${ver}`);
    return `npm install ${pkgs.join(' ')}`;
  }, [filteredRows]);

  const handleCopyCommand = async () => {
    if (!upgradeCommand) return;
    try {
      await navigator.clipboard.writeText(upgradeCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRunPasteAudit = async () => {
    const target = activeProject ?? projects[0];
    if (!target) return;
    setPasteError(null);

    let depsToAudit: DependencyCheck[] = [];
    if (pasteFormat === 'package.json') {
      const parsed = parsePackageJsonDeps(rawManifest);
      if (parsed.error) {
        setPasteError(parsed.error);
        return;
      }
      depsToAudit = parsed.deps;
    } else {
      const parsed = parseCargoTomlDeps(rawManifest);
      depsToAudit = parsed.deps;
    }

    if (depsToAudit.length === 0) {
      setPasteError(`Aucune dépendance trouvée dans ce ${pasteFormat}.`);
      return;
    }

    setAuditingLocal(true);
    setProgress({ done: 0, total: depsToAudit.length });
    const withNpm = await auditDependenciesAgainstNpm(depsToAudit, (done, total) =>
      setProgress({ done, total })
    );
    const osvRes = await auditVulnerabilitiesOsv(withNpm);

    // Merge with existing deps from other ecosystem so Rust + npm coexist on Tauri projects
    const existingOtherEco = (target.dependencies ?? []).filter(
      (d) => (d.ecosystem ?? 'npm') !== (pasteFormat === 'Cargo.toml' ? 'crates.io' : 'npm')
    );
    onSaveProjectDeps(target.id, [...existingOtherEco, ...osvRes.deps]);

    setAuditingLocal(false);
    setProgress(null);
    setRawManifest('');
    setShowPasteModal(false);
  };

  const handleFileUpload = async (file?: File) => {
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.toml')) {
      setPasteFormat('Cargo.toml');
    } else {
      setPasteFormat('package.json');
    }
    const text = await file.text();
    setRawManifest(text);
    setPasteError(null);
  };

  const isBusyActive = activeProject ? auditingIds.has(activeProject.id) : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Dépendances & Sécurité CVE
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Versions npm en direct + détection des failles connues (OSV.dev) pour npm et Rust/Cargo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenLocalScanner(activeProject?.id)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <FolderSearch className="h-3.5 w-3.5" />
            <span>Scanner un dossier</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPasteModal((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Coller package.json / Cargo.toml</span>
          </button>
          <button
            type="button"
            onClick={onAuditAllProjects}
            disabled={auditingAll}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${auditingAll ? 'animate-spin' : ''}`} />
            <span>{auditingAll ? 'Audit en cours…' : 'Auditer tout (npm + OSV)'}</span>
          </button>
        </div>
      </div>

      {/* Paste/Upload Panel */}
      {showPasteModal && (
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Importer un manifeste local ({activeProject?.name ?? projects[0]?.name})
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Utile pour les dépôts privés : colle ou charge package.json ou Cargo.toml.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                {(['package.json', 'Cargo.toml'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setPasteFormat(fmt)}
                    className={`rounded px-2 py-1 font-mono text-[11px] ${
                      pasteFormat === fmt
                        ? 'bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <label className="cursor-pointer rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                Charger un fichier
                <input
                  type="file"
                  accept=".json,.toml"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <textarea
            value={rawManifest}
            onChange={(e) => setRawManifest(e.target.value)}
            rows={6}
            placeholder={
              pasteFormat === 'package.json'
                ? '{\n  "dependencies": { "react": "^19.0.0" }\n}'
                : '[dependencies]\ntauri = "2.2.0"\nserde = { version = "1.0.210" }'
            }
            className="mt-3 w-full rounded-md border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />

          {pasteError && (
            <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{pasteError}</p>
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
              {progress ? `Vérification ${progress.done}/${progress.total}…` : 'Audit npm + OSV.dev inclus'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="rounded-md border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={auditingLocal || !rawManifest.trim()}
                onClick={() => void handleRunPasteAudit()}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {auditingLocal && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Analyser maintenant</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter toolbar */}
      <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="__all__">Tous les projets ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.dependencies?.length ?? 0})
              </option>
            ))}
          </select>

          <select
            value={ecosystemFilter}
            onChange={(e) => setEcosystemFilter(e.target.value as 'all' | 'npm' | 'crates.io')}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">Tous écosystèmes</option>
            <option value="npm">npm (JS/TS)</option>
            <option value="crates.io">crates.io (Rust)</option>
          </select>

          {activeProject && (
            <>
              <button
                type="button"
                disabled={isBusyActive}
                onClick={() => onAuditOneProject(activeProject.id)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isBusyActive ? 'animate-spin' : ''}`} />
                <span>Vérifier GitHub + npm</span>
              </button>
              <button
                type="button"
                disabled={isBusyActive || (activeProject.dependencies?.length ?? 0) === 0}
                onClick={() => onAuditCveOneProject(activeProject.id)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Scan CVE OSV.dev</span>
              </button>
            </>
          )}
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
          {(
            [
              ['all', `Tout (${stats.total})`],
              ['cve', `CVE (${stats.totalVulns})`],
              ['outdated', `Obsolètes (${stats.major + stats.minorPatch})`],
              ['major', `Majeures (${stats.major})`],
              ['ok', `À jour (${stats.ok})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSeverityFilter(id)}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                severityFilter === id
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Upgrade command helper */}
      {upgradeCommand && (
        <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
          <div className="min-w-0">
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Commande de mise à jour npm suggérée
            </p>
            <code className="mt-1 block truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">
              {upgradeCommand}
            </code>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyCommand()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedCmd ? 'Copié' : 'Copier'}</span>
          </button>
        </div>
      )}

      {/* Results table */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        {filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Package className="h-6 w-6 text-zinc-400" />
            <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {allRows.length === 0
                ? 'Aucune dépendance encore auditée'
                : 'Aucune dépendance pour ce filtre'}
            </p>
            <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
              {allRows.length === 0
                ? 'Lance l’audit GitHub pour tes dépôts publics ou scanne un dossier local pour tes projets privés (package.json et Cargo.toml).'
                : 'Essaie un autre filtre d’état ou d’écosystème.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Paquet</th>
                  {selectedProjectId === '__all__' && (
                    <th className="px-4 py-2.5 font-medium">Projet</th>
                  )}
                  <th className="px-4 py-2.5 font-medium">Installée</th>
                  <th className="px-4 py-2.5 font-medium">Dernière</th>
                  <th className="px-4 py-2.5 font-medium">Version</th>
                  <th className="px-4 py-2.5 font-medium">Sécurité (OSV.dev)</th>
                  <th className="px-4 py-2.5 text-right font-medium">Vérifié</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredRows.map(({ project, dep }, idx) => {
                  const vulns = dep.vulnerabilities ?? [];
                  const eco = dep.ecosystem ?? 'npm';
                  return (
                    <tr
                      key={`${project.id}-${eco}-${dep.name}-${idx}`}
                      className="align-top hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                          {dep.name}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {eco} · {dep.section === 'devDependencies' ? 'dev' : 'prod'}
                        </p>
                      </td>
                      {selectedProjectId === '__all__' && (
                        <td className="px-4 py-2.5 text-zinc-700 dark:text-zinc-300">
                          {project.name}
                        </td>
                      )}
                      <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {dep.currentSpec}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {dep.latestVersion ?? '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`font-medium ${
                            dep.updateKind === 'major'
                              ? 'text-rose-600 dark:text-rose-400'
                              : dep.updateKind === 'minor' || dep.updateKind === 'patch'
                                ? 'text-amber-600 dark:text-amber-400'
                                : dep.updateKind === 'up_to_date'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {UPDATE_LABELS[dep.updateKind]}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {vulns.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Aucune CVE</span>
                          </span>
                        ) : (
                          <div className="space-y-1.5">
                            {vulns.map((v) => {
                              const href = safeExternalUrl(v.url);
                              return (
                                <div key={v.id} className="max-w-xs">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`font-medium ${
                                        v.severity === 'critical' || v.severity === 'high'
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                      }`}
                                    >
                                      {SEV_LABELS[v.severity]}
                                    </span>
                                    <span className="text-zinc-300 dark:text-zinc-700">·</span>
                                    {href ? (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-0.5 font-mono text-zinc-900 underline-offset-2 hover:underline dark:text-zinc-100"
                                      >
                                        <span>{v.id}</span>
                                        <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    ) : (
                                      <span className="font-mono text-zinc-900 dark:text-zinc-100">
                                        {v.id}
                                      </span>
                                    )}
                                  </div>
                                  <p className="line-clamp-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {v.summary}
                                    {v.fixedVersion ? ` · Corrigé en ${v.fixedVersion}` : ''}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {formatRelativeDate(dep.checkedAt)}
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
