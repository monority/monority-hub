import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderSearch,
  KeyRound,
  Package,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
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
  onSyncAll: () => void;
  onAuditAllDeps: () => void;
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
  onSyncAll,
  onAuditAllDeps,
  onOpenLocalScanner,
  onNavigate,
  onSelectProject,
}: OverviewViewProps) {
  const [viewMode, setViewMode] = useState<'checkup' | 'complete'>('checkup');

  const projectHealthList = projects.map((p) => ({
    project: p,
    health: computeProjectHealth(p, envVars),
  }));

  const upToDateProjects = projectHealthList.filter((x) => x.health.status === 'up_to_date').length;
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

  // 1. Security CVEs (highest priority)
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

  // 2. Unreachable services (server uptime check failed)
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

  // 3. Port conflicts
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

  // 4. Missing required .env vars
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

  // 5. Expiring SSL certificates (<= 15 days)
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

  // 6. Expiring domains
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

  // 5. Outdated / Attention projects
  for (const { project, health } of projectHealthList) {
    if (health.status === 'update_available' || (health.status === 'attention' && health.vulnCount === 0)) {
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

  // 6. Mods needing update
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

  // 7. Urgent watchlist items
  for (const item of openWatchItems) {
    const d = daysUntil(item.dueDate);
    if (d !== null && d <= 30) {
      morningQueue.push({
        id: `watch-${item.id}`,
        severity: d <= 7 ? 'critical' : 'warning',
        category: 'Échéance',
        title: item.title,
        detail: d < 0 ? `En retard de ${Math.abs(d)} j` : d === 0 ? 'Échéance aujourd’hui' : `Dans ${d} j`,
        actionLabel: 'Veille',
        onAction: () => onNavigate('watchlist'),
      });
    }
  }

  // 8. Active releases in progress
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
      {/* Header & mode switch */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            {viewMode === 'checkup' ? 'Check-up du matin' : 'Vue d’ensemble'}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {viewMode === 'checkup'
              ? 'Uniquement ce qui requiert ton attention : CVE, .env manquants, conflits de ports, MAJ et releases en cours.'
              : 'Synthèse complète de tes projets, dépendances, services, mods et rappels.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setViewMode('checkup')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'checkup'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Check-up ({morningQueue.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('complete')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'complete'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Vue complète
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenLocalScanner}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <FolderSearch className="h-3.5 w-3.5" />
            <span>Scanner un dossier</span>
          </button>

          <button
            type="button"
            onClick={onAuditAllDeps}
            disabled={auditingAllDeps}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <Package className={`h-3.5 w-3.5 ${auditingAllDeps ? 'animate-spin' : ''}`} />
            <span>{auditingAllDeps ? 'Audit…' : 'Auditer npm + CVE'}</span>
          </button>

          <button
            type="button"
            onClick={onSyncAll}
            disabled={syncingAll}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>{syncingAll ? 'Sync…' : 'Tout synchroniser'}</span>
          </button>
        </div>
      </div>

      {/* 4 flat KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="rounded-lg border border-zinc-200 bg-white p-4 text-left transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
        >
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Projets & dépôts</span>
            <span>{upToDateProjects} à jour</span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {projects.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {activeReleaseBoards.length} release{activeReleaseBoards.length > 1 ? 's' : ''} en cours
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('dependencies')}
          className="rounded-lg border border-zinc-200 bg-white p-4 text-left transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
        >
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Sécurité & dépendances</span>
            <ShieldAlert
              className={`h-3.5 w-3.5 ${
                totalVulns > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-400'
              }`}
            />
          </div>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              totalVulns > 0
                ? 'text-rose-600 dark:text-rose-400'
                : outdatedDepsCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {totalVulns > 0 ? `${totalVulns} CVE` : outdatedDepsCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {allDeps.length > 0
              ? `${outdatedDepsCount} MAJ sur ${allDeps.length} paquets`
              : 'Aucun package.json / Cargo.toml audité'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('env')}
          className="rounded-lg border border-zinc-200 bg-white p-4 text-left transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
        >
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Coffre .env</span>
            <KeyRound
              className={`h-3.5 w-3.5 ${
                missingEnvVars.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-400'
              }`}
            />
          </div>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              missingEnvVars.length > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {missingEnvVars.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            manquante{missingEnvVars.length > 1 ? 's' : ''} sur {envVars.length} variables
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('services')}
          className="rounded-lg border border-zinc-200 bg-white p-4 text-left transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
        >
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Services & Mods</span>
            <span>{mods.length} mods</span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {services.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {portConflicts.size > 0
              ? `${portConflicts.size} conflit(s) de port`
              : `${modsNeedingUpdate.length} mod(s) à MAJ · ${openWatchItems.length} rappel(s)`}
          </p>
        </button>
      </div>

      {/* Morning Check-up Queue */}
      <section className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              File d’actions prioritaires
            </h2>
            <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              · {morningQueue.length} élément{morningQueue.length > 1 ? 's' : ''}
              {criticalCount > 0 ? ` (${criticalCount} critique${criticalCount > 1 ? 's' : ''})` : ''}
            </span>
          </div>
          {viewMode === 'checkup' && (
            <button
              type="button"
              onClick={() => setViewMode('complete')}
              className="text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Afficher tout l’inventaire →
            </button>
          )}
        </div>

        {morningQueue.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
            <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Tout est au vert ce matin
            </p>
            <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
              Aucune CVE détectée, aucune variable .env requise manquante, aucun conflit de port et aucun mod en attente.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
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
                            : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {item.severity === 'critical' && (
                        <AlertTriangle className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
                      )}
                      {item.category}
                    </span>
                    <span className="text-zinc-300 dark:text-zinc-700">/</span>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {item.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                    {item.detail}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={item.onAction}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Complete view panels */}
      {viewMode === 'complete' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Project Health Table */}
          <section className="rounded-lg border border-zinc-200 bg-white lg:col-span-2 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Santé des projets
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                Gérer →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Projet</th>
                    <th className="px-4 py-2.5 font-medium">Version</th>
                    <th className="px-4 py-2.5 font-medium">État</th>
                    <th className="px-4 py-2.5 text-right font-medium">Dernière sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {projectHealthList.map(({ project, health }) => (
                    <tr
                      key={project.id}
                      onClick={() => onSelectProject(project.id)}
                      className="cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100">
                          {project.name}
                        </p>
                        <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {project.repo || project.localPath || 'Local'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {project.latestVersion || '—'}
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
                                  : 'text-zinc-500 dark:text-zinc-400'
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
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {formatRelativeDate(project.lastSyncedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Pinned Runbooks + Open Watchlist */}
          <div className="space-y-4">
            <section className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Commandes épinglées
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('runbooks')}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  Runbooks →
                </button>
              </div>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {pinnedRunbooks.length === 0 ? (
                  <p className="px-4 py-5 text-xs text-zinc-500 dark:text-zinc-400">
                    Aucune commande épinglée.
                  </p>
                ) : (
                  pinnedRunbooks.map((rb) => (
                    <div key={rb.id} className="px-4 py-2.5">
                      <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                        {rb.title}
                      </p>
                      <code className="mt-1 block truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {rb.command}
                      </code>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Veille & échéances
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('watchlist')}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  Tout voir →
                </button>
              </div>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {openWatchItems.slice(0, 4).map((w) => {
                  const d = daysUntil(w.dueDate);
                  return (
                    <div key={w.id} className="px-4 py-2.5">
                      <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                        {w.title}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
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
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
