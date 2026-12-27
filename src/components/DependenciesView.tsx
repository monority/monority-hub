import { useMemo, useState } from 'react';
import {
  ExternalLink,
  FileUp,
  FolderSearch,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { CopyButton } from '@monority/ui/copy-button';
import { EmptyState } from '@monority/ui/empty-state';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Textarea } from '@monority/ui/textarea';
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

const ECOSYSTEM_OPTIONS = [
  { value: 'all', label: 'Tous écosystèmes' },
  { value: 'npm', label: 'npm (JS/TS)' },
  { value: 'crates.io', label: 'crates.io (Rust)' },
];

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

  const projectOptions = useMemo(
    () => [
      { value: '__all__', label: `Tous les projets (${projects.length})` },
      ...projects.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.dependencies?.length ?? 0})`,
      })),
    ],
    [projects]
  );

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
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--mr-text-primary)]">
            Dépendances & Sécurité CVE
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            Versions npm en direct + détection des failles connues (OSV.dev) pour npm et Rust/Cargo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
            onClick={() => onOpenLocalScanner(activeProject?.id)}
          >
            Scanner un dossier
          </Button>
          <Button
            variant={showPasteModal ? 'secondary' : 'outline'}
            size="sm"
            iconLeading={<FileUp className="h-3.5 w-3.5" />}
            onClick={() => setShowPasteModal((v) => !v)}
          >
            Coller manifeste
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={auditingAll}
            iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onAuditAllProjects}
          >
            {auditingAll ? 'Audit en cours…' : 'Auditer tout (npm + OSV)'}
          </Button>
        </div>
      </div>

      {/* Paste/Upload Panel */}
      {showPasteModal && (
        <Card padding="md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                Importer un manifeste local ({activeProject?.name ?? projects[0]?.name})
              </h2>
              <p className="text-xs text-[var(--mr-text-secondary)]">
                Utile pour les dépôts privés : colle ou charge package.json ou Cargo.toml.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <SegmentedControl
                size="sm"
                value={pasteFormat}
                onValueChange={(v) => setPasteFormat(v as 'package.json' | 'Cargo.toml')}
                options={[
                  { value: 'package.json', label: 'package.json' },
                  { value: 'Cargo.toml', label: 'Cargo.toml' },
                ]}
              />
              <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--mr-border-control)] bg-[var(--mr-bg-surface)] px-3 text-xs font-medium text-[var(--mr-text-primary)] transition-colors hover:bg-[var(--mr-bg-sunken)]">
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

          <Textarea
            size="sm"
            rows={6}
            value={rawManifest}
            onChange={(e) => setRawManifest(e.target.value)}
            placeholder={
              pasteFormat === 'package.json'
                ? '{\n  "dependencies": { "react": "^19.0.0" }\n}'
                : '[dependencies]\ntauri = "2.2.0"\nserde = { version = "1.0.210" }'
            }
            className="font-mono"
          />

          {pasteError && <Callout size="sm" tone="danger" description={pasteError} />}

          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-[var(--mr-text-tertiary)]">
              {progress ? `Vérification ${progress.done}/${progress.total}…` : 'Audit npm + OSV.dev inclus'}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setShowPasteModal(false)}>
                Annuler
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={auditingLocal}
                disabled={!rawManifest.trim()}
                onClick={() => void handleRunPasteAudit()}
              >
                Analyser maintenant
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Filter toolbar */}
      <Card padding="sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-52">
              <Select
                size="sm"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                options={projectOptions}
              />
            </div>

            <div className="w-44">
              <Select
                size="sm"
                value={ecosystemFilter}
                onChange={(e) => setEcosystemFilter(e.target.value as 'all' | 'npm' | 'crates.io')}
                options={ECOSYSTEM_OPTIONS}
              />
            </div>

            {activeProject && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  loading={isBusyActive}
                  iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={() => onAuditOneProject(activeProject.id)}
                >
                  Vérifier GitHub + npm
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusyActive || (activeProject.dependencies?.length ?? 0) === 0}
                  iconLeading={<ShieldAlert className="h-3.5 w-3.5" />}
                  onClick={() => onAuditCveOneProject(activeProject.id)}
                >
                  Scan CVE OSV.dev
                </Button>
              </>
            )}
          </div>

          <SegmentedControl
            size="sm"
            value={severityFilter}
            onValueChange={(v) =>
              setSeverityFilter(v as 'all' | 'cve' | 'outdated' | 'major' | 'ok')
            }
            options={[
              { value: 'all', label: `Tout (${stats.total})` },
              { value: 'cve', label: `CVE (${stats.totalVulns})` },
              { value: 'outdated', label: `Obsolètes (${stats.major + stats.minorPatch})` },
              { value: 'major', label: `Majeures (${stats.major})` },
              { value: 'ok', label: `À jour (${stats.ok})` },
            ]}
          />
        </div>
      </Card>

      {/* Upgrade command helper */}
      {upgradeCommand && (
        <Card padding="sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--mr-text-primary)]">
                Commande de mise à jour npm suggérée
              </p>
              <code className="mt-1 block truncate font-mono text-xs text-[var(--mr-text-secondary)]">
                {upgradeCommand}
              </code>
            </div>
            <CopyButton
              value={upgradeCommand}
              label="Copier"
              copiedLabel="Copié"
              size="sm"
              variant="outline"
            />
          </div>
        </Card>
      )}

      {/* Results table */}
      <Card padding="none" className="overflow-hidden">
        {filteredRows.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={
              allRows.length === 0
                ? 'Aucune dépendance encore auditée'
                : 'Aucune dépendance pour ce filtre'
            }
            description={
              allRows.length === 0
                ? 'Lance l’audit GitHub pour tes dépôts publics ou scanne un dossier local pour tes projets privés (package.json et Cargo.toml).'
                : 'Essaie un autre filtre d’état ou d’écosystème.'
            }
            action={
              allRows.length === 0 ? (
                <Button
                  variant="outline"
                  size="sm"
                  iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
                  onClick={() => onOpenLocalScanner(activeProject?.id)}
                >
                  Scanner un dossier PC
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-tertiary)]">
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
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                {filteredRows.map(({ project, dep }, idx) => {
                  const vulns = dep.vulnerabilities ?? [];
                  const eco = dep.ecosystem ?? 'npm';
                  return (
                    <tr
                      key={`${project.id}-${eco}-${dep.name}-${idx}`}
                      className="align-top hover:bg-[var(--mr-bg-sunken)]"
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-medium text-[var(--mr-text-primary)]">
                          {dep.name}
                        </p>
                        <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                          {eco} · {dep.section === 'devDependencies' ? 'dev' : 'prod'}
                        </p>
                      </td>
                      {selectedProjectId === '__all__' && (
                        <td className="px-4 py-2.5 text-[var(--mr-text-secondary)]">
                          {project.name}
                        </td>
                      )}
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[var(--mr-text-secondary)]">
                        {dep.currentSpec}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[var(--mr-text-primary)]">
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
                                  : 'text-[var(--mr-text-tertiary)]'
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
                                    <span className="text-[var(--mr-text-tertiary)]">·</span>
                                    {href ? (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-0.5 font-mono text-[var(--mr-text-primary)] underline-offset-2 hover:underline"
                                      >
                                        <span>{v.id}</span>
                                        <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    ) : (
                                      <span className="font-mono text-[var(--mr-text-primary)]">
                                        {v.id}
                                      </span>
                                    )}
                                  </div>
                                  <p className="line-clamp-2 text-[11px] text-[var(--mr-text-tertiary)]">
                                    {v.summary}
                                    {v.fixedVersion ? ` · Corrigé en ${v.fixedVersion}` : ''}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--mr-text-tertiary)]">
                        {formatRelativeDate(dep.checkedAt)}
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
