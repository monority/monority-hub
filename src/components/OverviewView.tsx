import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderSearch,
  KeyRound,
  Laptop,
  Package,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { EmptyState } from '@monority/ui/empty-state';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { StatCard } from '@monority/ui/stat-card';
import {
  compareProjectLocalVsGitHub,
  computeModStatus,
  computeProjectHealth,
  daysUntil,
  detectPortConflicts,
} from '../lib/audit';
import { formatRelativeDate } from '../lib/github';
import type {
  ActiveSection,
  EnvVarEntry,
  ModItem,
  RepoEntry,
  RunbookCommand,
  ServiceEntry,
  WatchItem,
} from '../types';

interface OverviewViewProps {
  projects: RepoEntry[];
  mods: ModItem[];
  envVars: EnvVarEntry[];
  services: ServiceEntry[];
  runbooks: RunbookCommand[];
  watchlist: WatchItem[];
  syncingAll: boolean;
  auditingAllDeps: boolean;
  scanningWorkspace?: boolean;
  hasWorkspacePath?: boolean;
  onSyncAll: () => void;
  onAuditAllDeps: () => void;
  onQuickScanWorkspace?: () => void;
  onOpenLocalScanner: () => void;
  onNavigate: (section: ActiveSection) => void;
  onSelectProject: (projectId: string) => void;
}

interface MorningAction {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
}

export function OverviewView({
  projects,
  mods,
  envVars,
  services,
  runbooks,
  watchlist,
  syncingAll,
  auditingAllDeps,
  scanningWorkspace,
  hasWorkspacePath,
  onSyncAll,
  onAuditAllDeps,
  onQuickScanWorkspace,
  onOpenLocalScanner,
  onNavigate,
  onSelectProject,
}: OverviewViewProps) {
  const [viewMode, setViewMode] = useState<'checkup' | 'complete'>('checkup');

  const projectHealthList = projects.map((p) => ({
    project: p,
    health: computeProjectHealth(p, envVars),
    pcDiff: compareProjectLocalVsGitHub(p, envVars),
  }));

  const upToDateProjects = projectHealthList.filter((x) => x.health.status === 'up_to_date').length;
  const pcDriftProjects = projectHealthList.filter(
    (x) => x.pcDiff.status === 'pc_behind' || x.pcDiff.status === 'pc_ahead'
  );
  const allDeps = projects.flatMap((p) => p.dependencies ?? []);
  const totalVulns = allDeps.reduce((acc, d) => acc + (d.vulnerabilities?.length ?? 0), 0);
  const outdatedDepsCount = allDeps.filter(
    (d) => d.updateKind === 'major' || d.updateKind === 'minor' || d.updateKind === 'patch'
  ).length;
  const missingEnvVars = envVars.filter((e) => e.required && !e.configured);
  const modsNeedingUpdate = mods.filter((m) => computeModStatus(m) === 'update_available');
  const portConflicts = detectPortConflicts(services);
  const unreachableServices = services.filter((s) => s.lastProbeStatus === 'unreachable');
  const expiringSslServices = services.filter((s) => {
    const d = daysUntil(s.sslExpiresAt);
    return d !== null && d <= 15;
  });
  const expiringServices = services.filter((s) => {
    const d = daysUntil(s.expiresAt);
    return d !== null && d <= 30;
  });
  const openWatchItems = watchlist.filter((w) => !w.done);
  const activeReleaseBoards = projects.filter(
    (p) => p.releaseBoard && p.releaseBoard.stage !== 'synced'
  );

  const morningQueue: MorningAction[] = [];

  for (const { project, health } of projectHealthList) {
    if (health.vulnCount > 0) {
      morningQueue.push({
        id: `cve-${project.id}`,
        severity: 'critical',
        category: 'Sécurité CVE',
        title: `${project.name} — ${health.vulnCount} vulnérabilité${health.vulnCount > 1 ? 's' : ''} détectée${health.vulnCount > 1 ? 's' : ''}`,
        detail: 'Identifiée(s) via OSV.dev. Vérifie la version corrigée recommandée.',
        actionLabel: 'Auditer',
        onAction: () => onNavigate('dependencies'),
      });
    }
  }

  for (const svc of unreachableServices) {
    morningQueue.push({
      id: `svc-down-${svc.id}`,
      severity: 'critical',
      category: 'Uptime',
      title: `${svc.name} injoignable${svc.lastProbeCode ? ` (HTTP ${svc.lastProbeCode})` : ''}`,
      detail: svc.url || svc.provider || 'Dernière sonde serveur en échec',
      actionLabel: 'Services',
      onAction: () => onNavigate('services'),
    });
  }

  for (const [port, list] of portConflicts.entries()) {
    morningQueue.push({
      id: `port-${port}`,
      severity: 'critical',
      category: 'Conflit port',
      title: `Port local :${port} partagé entre ${list.length} services`,
      detail: list.map((s) => s.name).join(' · '),
      actionLabel: 'Services',
      onAction: () => onNavigate('services'),
    });
  }

  if (missingEnvVars.length > 0) {
    const affectedProjectIds = new Set(missingEnvVars.map((e) => e.projectId));
    morningQueue.push({
      id: 'env-missing',
      severity: 'critical',
      category: 'Coffre .env',
      title: `${missingEnvVars.length} variable${missingEnvVars.length > 1 ? 's' : ''} requise${missingEnvVars.length > 1 ? 's' : ''} non renseignée${missingEnvVars.length > 1 ? 's' : ''}`,
      detail: `${affectedProjectIds.size} projet${affectedProjectIds.size > 1 ? 's' : ''} concerné${affectedProjectIds.size > 1 ? 's' : ''} (${missingEnvVars
        .slice(0, 3)
        .map((e) => e.key)
        .join(', ')}${missingEnvVars.length > 3 ? '…' : ''})`,
      actionLabel: 'Compléter',
      onAction: () => onNavigate('env'),
    });
  }

  for (const { project, pcDiff } of pcDriftProjects) {
    morningQueue.push({
      id: `pcdiff-${project.id}`,
      severity: pcDiff.status === 'pc_behind' ? 'warning' : 'info',
      category: 'PC vs GitHub',
      title: `${project.name} — ${pcDiff.label}`,
      detail: pcDiff.detail,
      actionLabel: 'Comparer',
      onAction: () => onNavigate('pc-sync'),
    });
  }

  for (const svc of expiringSslServices) {
    const d = daysUntil(svc.sslExpiresAt);
    morningQueue.push({
      id: `svc-ssl-${svc.id}`,
      severity: d !== null && d <= 7 ? 'critical' : 'warning',
      category: 'Certificat SSL',
      title: `SSL ${svc.name} expire ${d !== null && d < 0 ? `depuis ${Math.abs(d)} j` : d === 0 ? 'aujourd’hui' : `dans ${d} j`}`,
      detail: [svc.sslIssuer, svc.url].filter(Boolean).join(' · ') || 'Renouvellement TLS requis',
      actionLabel: 'Scanner',
      onAction: () => onNavigate('services'),
    });
  }

  for (const svc of expiringServices) {
    const d = daysUntil(svc.expiresAt);
    morningQueue.push({
      id: `svc-exp-${svc.id}`,
      severity: d !== null && d <= 7 ? 'critical' : 'warning',
      category: 'Domaine',
      title: `${svc.name} expire ${d !== null && d < 0 ? `depuis ${Math.abs(d)} j` : d === 0 ? 'aujourd’hui' : `dans ${d} j`}`,
      detail: svc.url || svc.registrar || svc.provider || 'Renouvellement requis',
      actionLabel: 'Vérifier',
      onAction: () => onNavigate('services'),
    });
  }

  for (const { project, health } of projectHealthList) {
    if (
      health.status === 'update_available' ||
      (health.status === 'attention' && health.vulnCount === 0)
    ) {
      morningQueue.push({
        id: `proj-${project.id}`,
        severity: health.majorDeps > 0 ? 'warning' : 'info',
        category: 'Projet',
        title: project.name,
        detail: health.reasons.join(' · ') || 'Mise à jour disponible',
        actionLabel: 'Ouvrir',
        onAction: () => onSelectProject(project.id),
      });
    }
  }

  if (modsNeedingUpdate.length > 0) {
    morningQueue.push({
      id: 'mods-update',
      severity: 'warning',
      category: 'Mods',
      title: `${modsNeedingUpdate.length} mod${modsNeedingUpdate.length > 1 ? 's' : ''} à mettre à jour`,
      detail: modsNeedingUpdate
        .slice(0, 3)
        .map((m) => `${m.name} (${m.installedVersion} → ${m.latestVersion})`)
        .join(' · '),
      actionLabel: 'Voir mods',
      onAction: () => onNavigate('mods'),
    });
  }

  for (const item of openWatchItems) {
    const d = daysUntil(item.dueDate);
    if (d !== null && d <= 30) {
      morningQueue.push({
        id: `watch-${item.id}`,
        severity: d <= 7 ? 'critical' : 'warning',
        category: 'Échéance',
        title: item.title,
        detail:
          d < 0
            ? `En retard de ${Math.abs(d)} j`
            : d === 0
              ? 'Échéance aujourd’hui'
              : `Dans ${d} j`,
        actionLabel: 'Veille',
        onAction: () => onNavigate('watchlist'),
      });
    }
  }

  for (const project of activeReleaseBoards) {
    const board = project.releaseBoard!;
    const done = board.checklist.filter((c) => c.done).length;
    morningQueue.push({
      id: `rel-${project.id}`,
      severity: 'info',
      category: 'Release',
      title: `${project.name} ${board.targetVersion}`,
      detail: `Checklist : ${done}/${board.checklist.length} étapes validées`,
      actionLabel: 'Kanban',
      onAction: () => onNavigate('releases'),
    });
  }

  const criticalCount = morningQueue.filter((a) => a.severity === 'critical').length;
  const pinnedRunbooks = runbooks.filter((r) => r.pinned).slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
            {viewMode === 'checkup' ? 'Check-up du matin' : 'Vue d’ensemble'}
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            {viewMode === 'checkup'
              ? 'Uniquement ce qui demande ton attention : écarts PC/GitHub, CVE, .env manquants, conflits et MAJ.'
              : 'Synthèse complète de tes projets, dépendances, services, mods et rappels.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            value={viewMode}
            onValueChange={(v) => setViewMode(v as 'checkup' | 'complete')}
            options={[
              { value: 'checkup', label: `Check-up (${morningQueue.length})` },
              { value: 'complete', label: 'Vue complète' },
            ]}
          />

          <Button
            size="sm"
            variant="outline"
            iconLeading={<Laptop className="h-3.5 w-3.5" />}
            onClick={() => onNavigate('pc-sync')}
          >
            PC vs GitHub
          </Button>

          <Button
            size="sm"
            variant="outline"
            loading={Boolean(scanningWorkspace)}
            iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
            onClick={
              hasWorkspacePath && onQuickScanWorkspace
                ? onQuickScanWorkspace
                : onOpenLocalScanner
            }
          >
            {hasWorkspacePath ? 'Tout scanner (PC)' : 'Scanner PC'}
          </Button>

          <Button
            size="sm"
            variant="outline"
            loading={auditingAllDeps}
            iconLeading={<Package className="h-3.5 w-3.5" />}
            onClick={onAuditAllDeps}
          >
            Audit CVE
          </Button>

          <Button
            size="sm"
            variant="primary"
            loading={syncingAll}
            iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onSyncAll}
          >
            Tout sync
          </Button>
        </div>
      </div>

      {/* 4 KPI StatCards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('pc-sync')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onNavigate('pc-sync');
          }}
          className="cursor-pointer text-left"
        >
          <StatCard
            label="Projets · PC vs GitHub"
            value={projects.length}
            description={
              pcDriftProjects.length > 0
                ? `${pcDriftProjects.length} écart(s) PC/GitHub · ${upToDateProjects} à jour`
                : `${upToDateProjects} à jour · ${activeReleaseBoards.length} release(s)`
            }
            tone={pcDriftProjects.length > 0 ? 'warning' : 'neutral'}
            icon={<Laptop className="h-4 w-4" />}
          />
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('dependencies')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onNavigate('dependencies');
          }}
          className="cursor-pointer text-left"
        >
          <StatCard
            label="Sécurité & dépendances"
            value={totalVulns > 0 ? `${totalVulns} CVE` : outdatedDepsCount}
            description={
              allDeps.length > 0
                ? `${outdatedDepsCount} MAJ sur ${allDeps.length} paquets`
                : 'Aucun manifeste audité'
            }
            tone={totalVulns > 0 ? 'danger' : outdatedDepsCount > 0 ? 'warning' : 'neutral'}
            icon={<ShieldAlert className="h-4 w-4" />}
          />
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('env')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onNavigate('env');
          }}
          className="cursor-pointer text-left"
        >
          <StatCard
            label="Coffre .env (AES)"
            value={missingEnvVars.length}
            description={`manquante${missingEnvVars.length > 1 ? 's' : ''} sur ${envVars.length} variables`}
            tone={missingEnvVars.length > 0 ? 'warning' : 'success'}
            icon={<KeyRound className="h-4 w-4" />}
          />
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('services')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onNavigate('services');
          }}
          className="cursor-pointer text-left"
        >
          <StatCard
            label="Services & Mods"
            value={services.length}
            description={
              portConflicts.size > 0
                ? `${portConflicts.size} conflit(s) de port`
                : `${mods.length} mods · ${openWatchItems.length} rappel(s)`
            }
            tone={portConflicts.size > 0 || unreachableServices.length > 0 ? 'danger' : 'neutral'}
          />
        </div>
      </div>

      {/* Morning Check-up Queue */}
      <Card padding="none" className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--mr-border-default)] px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
              File d’actions prioritaires
            </h2>
            <span className="font-mono text-xs tabular-nums text-[var(--mr-text-secondary)]">
              · {morningQueue.length} élément{morningQueue.length > 1 ? 's' : ''}
              {criticalCount > 0
                ? ` (${criticalCount} critique${criticalCount > 1 ? 's' : ''})`
                : ''}
            </span>
          </div>
          {viewMode === 'checkup' && (
            <Button size="sm" variant="ghost" onClick={() => setViewMode('complete')}>
              Tout l’inventaire →
            </Button>
          )}
        </div>

        {morningQueue.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />}
              title="Tout est au vert ce matin"
              description="Aucune CVE détectée, aucune variable .env manquante, aucun conflit de port et aucun écart critique PC/GitHub."
            />
          </div>
        ) : (
          <div className="divide-y divide-[var(--mr-border-subtle)]">
            {morningQueue.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-medium ${
                        item.severity === 'critical'
                          ? 'text-rose-600 dark:text-rose-400'
                          : item.severity === 'warning'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[var(--mr-text-secondary)]'
                      }`}
                    >
                      {item.severity === 'critical' && (
                        <AlertTriangle className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
                      )}
                      {item.category}
                    </span>
                    <span className="text-[var(--mr-text-tertiary)]">/</span>
                    <span className="font-medium text-[var(--mr-text-primary)]">{item.title}</span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--mr-text-secondary)]">
                    {item.detail}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  iconTrailing={<ArrowRight className="h-3 w-3" />}
                  onClick={item.onAction}
                >
                  {item.actionLabel}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Complete view panels */}
      {viewMode === 'complete' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card padding="none" className="overflow-hidden lg:col-span-2">
            <div className="flex items-center justify-between border-b border-[var(--mr-border-default)] px-4 py-3">
              <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                Santé des projets (PC vs GitHub)
              </h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate('projects')}>
                Gérer →
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Projet</th>
                    <th className="px-4 py-2.5 font-medium">PC / GitHub</th>
                    <th className="px-4 py-2.5 font-medium">État</th>
                    <th className="px-4 py-2.5 text-right font-medium">Dernière sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                  {projectHealthList.map(({ project, health, pcDiff }) => (
                    <tr
                      key={project.id}
                      onClick={() => onSelectProject(project.id)}
                      className="cursor-pointer transition-colors hover:bg-[var(--mr-bg-sunken)]"
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-[var(--mr-text-primary)]">{project.name}</p>
                        <p className="font-mono text-[11px] text-[var(--mr-text-secondary)]">
                          {project.repo || project.localPath || 'Local'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[var(--mr-text-secondary)]">
                        {pcDiff.localVersion ?? '—'} / {pcDiff.githubVersion ?? '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`font-medium ${
                            health.status === 'attention'
                              ? 'text-rose-600 dark:text-rose-400'
                              : health.status === 'update_available'
                                ? 'text-amber-600 dark:text-amber-400'
                                : health.status === 'up_to_date'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-[var(--mr-text-secondary)]'
                          }`}
                        >
                          {health.status === 'attention'
                            ? 'À vérifier'
                            : health.status === 'update_available'
                              ? 'MAJ dispo'
                              : health.status === 'up_to_date'
                                ? 'À jour'
                                : 'Non vérifié'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--mr-text-secondary)]">
                        {formatRelativeDate(project.lastSyncedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="space-y-4">
            <Card padding="none" className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--mr-border-default)] px-4 py-3">
                <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  Commandes épinglées
                </h2>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('runbooks')}>
                  Runbooks →
                </Button>
              </div>
              <div className="divide-y divide-[var(--mr-border-subtle)]">
                {pinnedRunbooks.length === 0 ? (
                  <p className="px-4 py-5 text-xs text-[var(--mr-text-secondary)]">
                    Aucune commande épinglée.
                  </p>
                ) : (
                  pinnedRunbooks.map((rb) => (
                    <div key={rb.id} className="px-4 py-2.5">
                      <p className="text-xs font-medium text-[var(--mr-text-primary)]">{rb.title}</p>
                      <code className="mt-1 block truncate font-mono text-[11px] text-[var(--mr-text-secondary)]">
                        {rb.command}
                      </code>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card padding="none" className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--mr-border-default)] px-4 py-3">
                <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  Veille & échéances
                </h2>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('watchlist')}>
                  Tout voir →
                </Button>
              </div>
              <div className="divide-y divide-[var(--mr-border-subtle)]">
                {openWatchItems.slice(0, 4).map((w) => {
                  const d = daysUntil(w.dueDate);
                  return (
                    <div key={w.id} className="px-4 py-2.5">
                      <p className="text-xs font-medium text-[var(--mr-text-primary)]">{w.title}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--mr-text-secondary)]">
                        {d === null
                          ? 'Sans échéance'
                          : d < 0
                            ? `En retard de ${Math.abs(d)} j`
                            : `Dans ${d} j (${w.dueDate})`}
                      </p>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
