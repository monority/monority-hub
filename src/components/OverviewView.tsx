import {
  ArrowRight,
  CheckCircle2,
  FolderSearch,
  Globe,
  KeyRound,
  Laptop,
  RefreshCw,
  ShieldAlert,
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
import {
  compareProjectLocalVsGitHub,
  computeProjectHealth,
  daysUntil,
  detectPortConflicts,
} from '../lib/audit';
import type {
  ActiveSection,
  EnvVarEntry,
  ProjectDetailTab,
  RepoEntry,
  RunbookCommand,
  ServiceEntry,
  ToolsTab,
  WatchItem,
} from '../types';

interface OverviewViewProps {
  projects: RepoEntry[];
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
  onOpenProject: (projectId: string, tab?: ProjectDetailTab) => void;
  onOpenTools: (tab: ToolsTab) => void;
}

interface ActionItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  source: string;
  title: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
}

export function OverviewView({
  projects,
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
  onOpenProject,
  onOpenTools,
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
  const firstVulnProject = projectHealthList.find((x) => x.health.vulnCount > 0)?.project;

  const missingEnvVars = envVars.filter((e) => e.required && !e.configured);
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

  const actionQueue: ActionItem[] = [];

  for (const { project, health } of projectHealthList) {
    if (health.vulnCount > 0) {
      actionQueue.push({
        id: `cve-${project.id}`,
        severity: 'critical',
        source: 'Sécurité CVE',
        title: `${project.name} — ${health.vulnCount} vulnérabilité${health.vulnCount > 1 ? 's' : ''}`,
        detail: 'Détectée(s) via OSV.dev. Vérifie la version corrigée.',
        actionLabel: 'Voir déps',
        onAction: () => onOpenProject(project.id, 'dependencies'),
      });
    }
  }

  for (const svc of unreachableServices) {
    actionQueue.push({
      id: `svc-down-${svc.id}`,
      severity: 'critical',
      source: 'Service hors ligne',
      title: `${svc.name}${svc.lastProbeCode ? ` (HTTP ${svc.lastProbeCode})` : ''}`,
      detail: svc.url || svc.provider || 'Dernière vérification en échec',
      actionLabel: 'Vérifier',
      onAction: () => onNavigate('services'),
    });
  }

  for (const [port, list] of portConflicts.entries()) {
    actionQueue.push({
      id: `port-${port}`,
      severity: 'critical',
      source: 'Conflit de port',
      title: `Port :${port} partagé par ${list.length} services`,
      detail: list.map((s) => s.name).join(' · '),
      actionLabel: 'Corriger',
      onAction: () => onNavigate('services'),
    });
  }

  if (missingEnvVars.length > 0) {
    const affectedProjectIds = Array.from(new Set(missingEnvVars.map((e) => e.projectId)));
    actionQueue.push({
      id: 'env-missing',
      severity: 'critical',
      source: 'Coffre .env',
      title: `${missingEnvVars.length} variable${missingEnvVars.length > 1 ? 's' : ''} requise${missingEnvVars.length > 1 ? 's' : ''} manquante${missingEnvVars.length > 1 ? 's' : ''}`,
      detail: missingEnvVars
        .slice(0, 3)
        .map((e) => e.key)
        .join(', ')
        .concat(missingEnvVars.length > 3 ? '…' : ''),
      actionLabel: 'Compléter',
      onAction: () =>
        affectedProjectIds.length === 1
          ? onOpenProject(affectedProjectIds[0], 'env')
          : onNavigate('env'),
    });
  }

  for (const { project, pcDiff } of pcDriftProjects) {
    actionQueue.push({
      id: `pcdiff-${project.id}`,
      severity: pcDiff.status === 'pc_behind' ? 'warning' : 'info',
      source: 'PC vs GitHub',
      title: `${project.name} — ${pcDiff.label}`,
      detail: pcDiff.detail,
      actionLabel: 'Ouvrir',
      onAction: () => onOpenProject(project.id, 'overview'),
    });
  }

  for (const svc of expiringSslServices) {
    const d = daysUntil(svc.sslExpiresAt);
    actionQueue.push({
      id: `svc-ssl-${svc.id}`,
      severity: d !== null && d <= 7 ? 'critical' : 'warning',
      source: 'Certificat SSL',
      title: `SSL ${svc.name} expire ${d !== null && d < 0 ? `depuis ${Math.abs(d)} j` : d === 0 ? 'aujourd’hui' : `dans ${d} j`}`,
      detail: [svc.sslIssuer, svc.url].filter(Boolean).join(' · ') || 'Renouvellement TLS requis',
      actionLabel: 'Services',
      onAction: () => onNavigate('services'),
    });
  }

  for (const svc of expiringServices) {
    const d = daysUntil(svc.expiresAt);
    actionQueue.push({
      id: `svc-exp-${svc.id}`,
      severity: d !== null && d <= 7 ? 'critical' : 'warning',
      source: 'Domaine',
      title: `${svc.name} expire ${d !== null && d < 0 ? `depuis ${Math.abs(d)} j` : d === 0 ? 'aujourd’hui' : `dans ${d} j`}`,
      detail: svc.url || svc.registrar || svc.provider || 'Renouvellement requis',
      actionLabel: 'Services',
      onAction: () => onNavigate('services'),
    });
  }

  for (const { project, health } of projectHealthList) {
    const remainingIssues = health.issues.filter((issue) => {
      if (issue.kind === 'cve' || issue.kind === 'missing_env') return false;
      if (issue.kind === 'version_behind' && pcDriftIds.has(project.id)) return false;
      return true;
    });
    if (remainingIssues.length > 0) {
      actionQueue.push({
        id: `proj-${project.id}`,
        severity: remainingIssues.some((i) => i.severity === 'warning') ? 'warning' : 'info',
        source: 'Projet',
        title: project.name,
        detail: remainingIssues.map((i) => i.title).join(' · '),
        actionLabel: 'Ouvrir',
        onAction: () => onOpenProject(project.id, 'overview'),
      });
    }
  }

  for (const item of openWatchItems) {
    const d = daysUntil(item.dueDate);
    if (d !== null && d <= 30) {
      actionQueue.push({
        id: `watch-${item.id}`,
        severity: d <= 7 ? 'critical' : 'warning',
        source: 'Rappel',
        title: item.title,
        detail:
          d < 0
            ? `En retard de ${Math.abs(d)} j`
            : d === 0
              ? 'Échéance aujourd’hui'
              : `Dans ${d} j`,
        actionLabel: 'Voir',
        onAction: () => onOpenTools('watchlist'),
      });
    }
  }

  const criticalCount = actionQueue.filter((a) => a.severity === 'critical').length;
  const pinnedRunbooks = runbooks.filter((r) => r.pinned).slice(0, 4);

  // Show pinned projects first, then most recently synced (max 5)
  const quickProjects = [...projectHealthList]
    .sort((a, b) => {
      if (Boolean(a.project.pinned) !== Boolean(b.project.pinned)) {
        return a.project.pinned ? -1 : 1;
      }
      return String(b.project.lastSyncedAt ?? '').localeCompare(
        String(a.project.lastSyncedAt ?? '')
      );
    })
    .slice(0, 5);

  return (
    <div className="space-y-5">
      <PageHeader size="sm">
        <PageHeaderMain>
          <PageHeaderTitle>Accueil</PageHeaderTitle>
          <PageHeaderDescription>
            {projects.length} projet{projects.length > 1 ? 's' : ''} · {services.length} service
            {services.length > 1 ? 's' : ''} ·{' '}
            {actionQueue.length === 0
              ? 'tout est à jour'
              : `${actionQueue.length} point${actionQueue.length > 1 ? 's' : ''} à vérifier`}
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
            Tout synchroniser
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {/* Clean segmented summary strip */}
      <MetricGrid columns={4} variant="segmented">
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="block w-full text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mr-accent-solid)]"
        >
          <StatCard
            label="Projets"
            value={projects.length}
            description={
              pcDriftProjects.length > 0
                ? `${pcDriftProjects.length} écart(s) PC/GitHub`
                : `${upToDateProjects} à jour`
            }
            tone="neutral"
            icon={<Laptop className="h-4 w-4" />}
          />
        </button>

        <button
          type="button"
          onClick={() =>
            firstVulnProject
              ? onOpenProject(firstVulnProject.id, 'dependencies')
              : onNavigate('projects')
          }
          className="block w-full text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mr-accent-solid)]"
        >
          <StatCard
            label="Dépendances & CVE"
            value={totalVulns > 0 ? `${totalVulns} CVE` : outdatedDepsCount}
            description={
              allDeps.length > 0
                ? `${outdatedDepsCount} MAJ sur ${allDeps.length} paquets`
                : 'Aucun audit lancé'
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
            label="Coffre .env"
            value={missingEnvVars.length}
            description={`manquante${missingEnvVars.length > 1 ? 's' : ''} sur ${envVars.length}`}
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
              unreachableServices.length > 0
                ? `${unreachableServices.length} hors ligne`
                : portConflicts.size > 0
                  ? `${portConflicts.size} conflit(s) de port`
                  : `${openWatchItems.length} rappel(s) actif(s)`
            }
            tone="neutral"
            icon={<Globe className="h-4 w-4" />}
          />
        </button>
      </MetricGrid>

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Action queue */}
        <section className="xl:col-span-8">
          <div className="mb-2.5 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
              À traiter aujourd’hui
            </h2>
            {actionQueue.length > 0 && (
              <span className="font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                {criticalCount > 0
                  ? `${criticalCount} critique${criticalCount > 1 ? 's' : ''} · ${actionQueue.length} au total`
                  : `${actionQueue.length} élément${actionQueue.length > 1 ? 's' : ''}`}
              </span>
            )}
          </div>

          <Card padding="none" className="overflow-hidden">
            {actionQueue.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={<CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />}
                  title="Tout est au vert"
                  description="Aucune CVE, aucune variable .env requise manquante, aucun service hors ligne et aucun écart critique."
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--mr-border-subtle)]">
                {actionQueue.map((item) => {
                  const tone: BadgeTone =
                    item.severity === 'critical'
                      ? 'danger'
                      : item.severity === 'warning'
                        ? 'warning'
                        : 'info';
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-[var(--mr-bg-sunken)]/45 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {item.severity !== 'info' ? (
                            <Badge size="sm" variant="subtle" tone={tone}>
                              {item.source}
                            </Badge>
                          ) : (
                            <span className="text-xs font-medium text-[var(--mr-text-tertiary)]">
                              {item.source}
                            </span>
                          )}
                          <span className="text-sm font-medium text-[var(--mr-text-primary)]">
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
        </section>

        {/* Right: Quick Projects + Pinned Commands */}
        <aside className="space-y-6 xl:col-span-4">
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                Accès rapide projets
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="text-xs text-[var(--mr-text-secondary)] transition-colors hover:text-[var(--mr-text-primary)]"
              >
                Tous voir →
              </button>
            </div>
            <Card padding="none" className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden">
              {quickProjects.length === 0 ? (
                <p className="px-4 py-6 text-xs text-[var(--mr-text-secondary)]">
                  Aucun projet suivi pour le moment.
                </p>
              ) : (
                quickProjects.map(({ project, health, pcDiff }) => (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => onOpenProject(project.id, 'overview')}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--mr-bg-sunken)]/45"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--mr-text-primary)]">
                        {project.name}
                      </p>
                      <p className="truncate font-mono text-xs tabular-nums text-[var(--mr-text-tertiary)]">
                        {pcDiff.localVersion ?? '—'} / {pcDiff.githubVersion ?? '—'}
                      </p>
                    </div>
                    {health.status === 'attention' ? (
                      <Badge size="sm" variant="subtle" tone="warning">
                        À vérifier
                      </Badge>
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
                    )}
                  </button>
                ))
              )}
            </Card>
          </section>

          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                Commandes épinglées
              </h2>
              <button
                type="button"
                onClick={() => onOpenTools('runbooks')}
                className="text-xs text-[var(--mr-text-secondary)] transition-colors hover:text-[var(--mr-text-primary)]"
              >
                Runbooks →
              </button>
            </div>
            <Card padding="none" className="divide-y divide-[var(--mr-border-subtle)] overflow-hidden">
              {pinnedRunbooks.length === 0 ? (
                <p className="px-4 py-6 text-xs text-[var(--mr-text-secondary)]">
                  Épingle une commande dans Outils pour la copier ici en un clic.
                </p>
              ) : (
                pinnedRunbooks.map((rb) => (
                  <div key={rb.id} className="flex items-center justify-between gap-2 px-4 py-3">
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
            </Card>
          </section>
        </aside>
      </div>
    </div>
  );
}
