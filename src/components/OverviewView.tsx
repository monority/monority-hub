import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FolderSearch,
  Globe,
  KeyRound,
  Laptop,
  RefreshCw,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { CopyButton } from '@monority/ui/copy-button';
import { EmptyState } from '@monority/ui/empty-state';
import { MetricGrid } from '@monority/ui/metric-grid';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { StatCard } from '@monority/ui/stat-card';
import { StatusDot } from '@monority/ui/status-dot';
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
  HealthStatus,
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
  scanningWorkspace?: boolean;
  hasWorkspacePath?: boolean;
  onSyncAll: () => void;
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

const HEALTH_BADGE: Record<HealthStatus, { label: string; tone: BadgeTone }> = {
  up_to_date: { label: 'À jour', tone: 'success' },
  update_available: { label: 'MAJ dispo', tone: 'info' },
  attention: { label: 'À vérifier', tone: 'warning' },
  unknown: { label: 'Non vérifié', tone: 'neutral' },
};

export function OverviewView({
  projects,
  mods,
  envVars,
  services,
  runbooks,
  watchlist,
  syncingAll,
  scanningWorkspace,
  hasWorkspacePath,
  onSyncAll,
  onQuickScanWorkspace,
  onOpenLocalScanner,
  onNavigate,
  onSelectProject,
}: OverviewViewProps) {
  const projectHealthList = projects.map((p) => ({
    project: p,
    health: computeProjectHealth(p, envVars),
    pcDiff: compareProjectLocalVsGitHub(p, envVars),
  }));

  const upToDateProjects = projectHealthList.filter((x) => x.health.status === 'up_to_date').length;
  const pcDriftProjects = projectHealthList.filter(
    (x) => x.pcDiff.status === 'pc_behind' || x.pcDiff.status === 'pc_ahead'
  );
  const pcDriftIds = new Set(pcDriftProjects.map((x) => x.project.id));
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
    const remainingIssues = health.issues.filter((issue) => {
      if (issue.kind === 'cve') return false;
      if (issue.kind === 'missing_env') return false;
      if (issue.kind === 'version_behind' && pcDriftIds.has(project.id)) return false;
      return true;
    });
    if (remainingIssues.length > 0) {
      morningQueue.push({
        id: `proj-${project.id}`,
        severity: remainingIssues.some((i) => i.severity === 'warning') ? 'warning' : 'info',
        category: 'Projet',
        title: project.name,
        detail: remainingIssues.map((i) => i.title).join(' · '),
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
      {/* Page Header */}
      <PageHeader>
        <PageHeaderMain>
          <PageHeaderTitle>Tableau de bord</PageHeaderTitle>
          <PageHeaderDescription>
            {projects.length} projet{projects.length > 1 ? 's' : ''} · {services.length} service
            {services.length > 1 ? 's' : ''} ·{' '}
            {morningQueue.length === 0
              ? 'aucun point bloquant'
              : `${morningQueue.length} point${morningQueue.length > 1 ? 's' : ''} à traiter`}
          </PageHeaderDescription>
        </PageHeaderMain>
        <PageHeaderActions>
          <Button
            size="sm"
            variant="outline"
            loading={Boolean(scanningWorkspace)}
            iconLeading={<FolderSearch className="h-3.5 w-3.5" />}
            onClick={
              hasWorkspacePath && onQuickScanWorkspace ? onQuickScanWorkspace : onOpenLocalScanner
            }
          >
            Scanner PC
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
        </PageHeaderActions>
      </PageHeader>

      {/* Unified flat segmented hairline KPI strip (zero floating gradient cards) */}
      <MetricGrid columns={4} variant="segmented">
        <button
          type="button"
          onClick={() => onNavigate('pc-sync')}
          className="block w-full text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mr-accent-solid)]"
        >
          <StatCard
            label="Projets · PC vs GitHub"
            value={projects.length}
            description={
              pcDriftProjects.length > 0
                ? `${pcDriftProjects.length} écart(s) · ${upToDateProjects} à jour`
                : `${upToDateProjects} à jour · ${activeReleaseBoards.length} release(s)`
            }
            tone="neutral"
            icon={<Laptop className="h-4 w-4" />}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('dependencies')}
          className="block w-full text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mr-accent-solid)]"
        >
          <StatCard
            label="Sécurité & dépendances"
            value={totalVulns > 0 ? `${totalVulns} CVE` : outdatedDepsCount}
            description={
              allDeps.length > 0
                ? `${outdatedDepsCount} MAJ sur ${allDeps.length} paquets`
                : 'Aucun manifeste audité'
            }
            tone="neutral"
            icon={<ShieldAlert className="h-4 w-4" />}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('env')}
          className="block w-full text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mr-accent-solid)]"
        >
          <StatCard
            label="Coffre .env (AES)"
            value={missingEnvVars.length}
            description={`manquante${missingEnvVars.length > 1 ? 's' : ''} sur ${envVars.length} variables`}
            tone="neutral"
            icon={<KeyRound className="h-4 w-4" />}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('services')}
          className="block w-full text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mr-accent-solid)]"
        >
          <StatCard
            label="Services & Domaines"
            value={services.length}
            description={
              portConflicts.size > 0
                ? `${portConflicts.size} conflit(s) de port`
                : `${mods.length} mods · ${openWatchItems.length} rappel(s)`
            }
            tone="neutral"
            icon={<Globe className="h-4 w-4" />}
          />
        </button>
      </MetricGrid>

      {/* Asymmetric 12-Column Command Center */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Primary Column (8 cols): Priority Queue + Projects Health Table */}
        <div className="space-y-6 xl:col-span-8">
          {/* Priority Queue */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--mr-border-subtle)] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <StatusDot
                  size="sm"
                  tone={
                    criticalCount > 0 ? 'danger' : morningQueue.length > 0 ? 'warning' : 'success'
                  }
                  label="Statut global"
                />
                <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  À traiter maintenant
                </h2>
                <Badge
                  size="sm"
                  variant="subtle"
                  tone={
                    criticalCount > 0 ? 'danger' : morningQueue.length > 0 ? 'warning' : 'success'
                  }
                  className="font-mono tabular-nums"
                >
                  {morningQueue.length}
                </Badge>
              </div>
              {morningQueue.length > 0 && (
                <span className="text-xs text-[var(--mr-text-tertiary)]">
                  {criticalCount > 0
                    ? `${criticalCount} critique${criticalCount > 1 ? 's' : ''}`
                    : 'Aucune urgence critique'}
                </span>
              )}
            </div>

            {morningQueue.length === 0 ? (
              <div className="p-7">
                <EmptyState
                  icon={<CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />}
                  title="Tout est au vert"
                  description="Aucune CVE détectée, aucune variable .env manquante, aucun conflit de port et aucun écart critique PC/GitHub."
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--mr-border-subtle)]">
                {morningQueue.map((item) => {
                  const badgeTone: BadgeTone =
                    item.severity === 'critical'
                      ? 'danger'
                      : item.severity === 'warning'
                        ? 'warning'
                        : 'info';
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 px-5 py-3 transition-colors hover:bg-[var(--mr-bg-sunken)]/50 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge size="sm" variant="subtle" tone={badgeTone} dot>
                            {item.category}
                          </Badge>
                          <span className="text-[13px] font-medium text-[var(--mr-text-primary)]">
                            {item.title}
                          </span>
                        </div>
                        <p className="truncate text-xs text-[var(--mr-text-secondary)]">
                          {item.detail}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={item.severity === 'critical' ? 'primary' : 'outline'}
                        className="shrink-0 self-start sm:self-center"
                        iconTrailing={<ArrowRight className="h-3 w-3" />}
                        onClick={item.onAction}
                      >
                        {item.actionLabel}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Projects Health Table (Always Visible) */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--mr-border-subtle)] px-5 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  Santé des projets
                </h2>
                <span className="font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                  {upToDateProjects}/{projects.length} à jour
                </span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate('projects')}>
                Gérer →
              </Button>
            </div>
            {projectHealthList.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[var(--mr-text-secondary)]">
                Aucun projet suivi. Lance un scan PC ou importe un dépôt GitHub.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/60 text-[var(--mr-text-secondary)]">
                    <tr>
                      <th className="px-5 py-2 font-medium">Projet</th>
                      <th className="px-4 py-2 font-medium">PC / GitHub</th>
                      <th className="px-4 py-2 font-medium">État</th>
                      <th className="px-5 py-2 text-right font-medium">Sync</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                    {projectHealthList.map(({ project, health, pcDiff }) => {
                      const b = HEALTH_BADGE[health.status];
                      return (
                        <tr
                          key={project.id}
                          onClick={() => onSelectProject(project.id)}
                          className="cursor-pointer transition-colors hover:bg-[var(--mr-bg-sunken)]/55"
                        >
                          <td className="px-5 py-2.5">
                            <p className="font-medium text-[var(--mr-text-primary)]">
                              {project.name}
                            </p>
                            <p className="font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                              {project.repo || project.localPath || 'Local'}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-[var(--mr-text-secondary)]">
                            {pcDiff.localVersion ?? '—'} / {pcDiff.githubVersion ?? '—'}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge size="sm" variant="subtle" tone={b.tone} dot>
                              {b.label}
                            </Badge>
                          </td>
                          <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[var(--mr-text-tertiary)]">
                            {formatRelativeDate(project.lastSyncedAt)}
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

        {/* Right Context Rail (4 cols): Quick Actions + Pinned Runbooks + Deadlines */}
        <div className="space-y-4 xl:col-span-4">
          {/* Quick Actions */}
          <Card padding="none" className="overflow-hidden">
            <div className="border-b border-[var(--mr-border-subtle)] px-4 py-3">
              <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                Actions rapides
              </h2>
            </div>
            <div className="divide-y divide-[var(--mr-border-subtle)]">
              <button
                type="button"
                onClick={onOpenLocalScanner}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/55"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FolderSearch className="h-4 w-4 shrink-0 text-[var(--mr-text-secondary)]" />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--mr-text-primary)]">
                      Scanner un dossier PC
                    </span>
                    <span className="block truncate text-[11px] text-[var(--mr-text-tertiary)]">
                      Détecter projets, versions et .env
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('dependencies')}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/55"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--mr-text-secondary)]" />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--mr-text-primary)]">
                      Auditer dépendances & CVE
                    </span>
                    <span className="block truncate text-[11px] text-[var(--mr-text-tertiary)]">
                      npm, Cargo, Python & OSV.dev
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('env')}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/55"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <KeyRound className="h-4 w-4 shrink-0 text-[var(--mr-text-secondary)]" />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--mr-text-primary)]">
                      Ouvrir le coffre .env
                    </span>
                    <span className="block truncate text-[11px] text-[var(--mr-text-tertiary)]">
                      {envVars.length} variables · AES-256-GCM
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
              </button>
            </div>
          </Card>

          {/* Pinned Runbooks with 1-click CopyButton */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--mr-border-subtle)] px-4 py-3">
              <div className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-[var(--mr-text-tertiary)]" />
                <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  Commandes épinglées
                </h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate('runbooks')}>
                Tout →
              </Button>
            </div>
            <div className="divide-y divide-[var(--mr-border-subtle)]">
              {pinnedRunbooks.length === 0 ? (
                <p className="px-4 py-5 text-xs text-[var(--mr-text-secondary)]">
                  Épingle une commande dans Runbooks pour la copier en un clic ici.
                </p>
              ) : (
                pinnedRunbooks.map((rb) => (
                  <div key={rb.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-[var(--mr-text-primary)]">
                        {rb.title}
                      </p>
                      <code className="mt-0.5 block truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                        {rb.command}
                      </code>
                    </div>
                    <CopyButton value={rb.command} size="sm" variant="ghost" />
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Watchlist & Deadlines */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--mr-border-subtle)] px-4 py-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-3.5 w-3.5 text-[var(--mr-text-tertiary)]" />
                <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                  Prochaines échéances
                </h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate('watchlist')}>
                Veille →
              </Button>
            </div>
            <div className="divide-y divide-[var(--mr-border-subtle)]">
              {openWatchItems.length === 0 ? (
                <p className="px-4 py-5 text-xs text-[var(--mr-text-secondary)]">
                  Aucun rappel ou échéance en cours.
                </p>
              ) : (
                openWatchItems.slice(0, 5).map((w) => {
                  const d = daysUntil(w.dueDate);
                  return (
                    <div
                      key={w.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <p className="truncate text-xs font-medium text-[var(--mr-text-primary)]">
                        {w.title}
                      </p>
                      <Badge
                        size="sm"
                        variant="subtle"
                        tone={
                          d !== null && d <= 7
                            ? 'danger'
                            : d !== null && d <= 30
                              ? 'warning'
                              : 'neutral'
                        }
                        className="shrink-0 font-mono tabular-nums"
                      >
                        {d === null ? 'Sans date' : d < 0 ? `-${Math.abs(d)} j` : `${d} j`}
                      </Badge>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
