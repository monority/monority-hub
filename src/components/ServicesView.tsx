import { useMemo, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  ExternalLink,
  Globe,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Badge } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { DataList, type DataListItem } from '@monority/ui/data-list';
import { EmptyState } from '@monority/ui/empty-state';
import { IconButton } from '@monority/ui/icon-button';
import { Input } from '@monority/ui/input';
import { Modal } from '@monority/ui/modal';
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderDescription,
  PageHeaderMain,
  PageHeaderTitle,
} from '@monority/ui/page-header';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Sparkline } from '@monority/ui/sparkline';
import { StatusDot } from '@monority/ui/status-dot';
import { Tooltip } from '@monority/ui/tooltip';
import { probeUptimeServer, scanDomainServer } from '../lib/apiClient';
import { daysUntil, detectPortConflicts, safeExternalUrl } from '../lib/audit';
import type { LogInput } from '../hooks/useHubConsole';
import type {
  DomainScanReport,
  RepoEntry,
  ServiceEntry,
  ServiceKind,
  UptimeSample,
} from '../types';

interface ServicesViewProps {
  services: ServiceEntry[];
  projects: RepoEntry[];
  domainScans: Record<string, DomainScanReport>;
  onAddService: (service: Omit<ServiceEntry, 'id'>) => void;
  onUpdateService: (id: string, patch: Partial<ServiceEntry>) => void;
  onDeleteService: (id: string) => void;
  onSaveDomainScan: (report: DomainScanReport) => void;
  onLog?: (input: LogInput) => void;
  onOpenConsole?: () => void;
}

type FilterGroup = 'all' | 'domains' | 'apps' | 'infra';

const KIND_LABELS: Record<ServiceKind, string> = {
  domain: 'Domaine',
  web_app: 'App Web',
  api: 'API',
  local_port: 'Port local',
  docker: 'Docker',
  database: 'Base de données',
};

function isLocalhostUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const h = new URL(raw).hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local');
  } catch {
    return false;
  }
}

function extractHost(raw?: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (isLocalhostUrl(raw)) return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function ServicesView({
  services,
  projects,
  domainScans,
  onAddService,
  onUpdateService,
  onDeleteService,
  onSaveDomainScan,
  onLog,
  onOpenConsole,
}: ServicesViewProps) {
  const [filterGroup, setFilterGroup] = useState<FilterGroup>('all');
  const [probingIds, setProbingIds] = useState<Set<string>>(new Set());
  const [probingAll, setProbingAll] = useState(false);

  // Add / Edit service modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ServiceKind>('domain');
  const [projectId, setProjectId] = useState('');
  const [url, setUrl] = useState('');
  const [port, setPort] = useState('');
  const [dockerImage, setDockerImage] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [provider, setProvider] = useState('');
  const [notes, setNotes] = useState('');

  // Domain scan modal
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanInput, setScanInput] = useState('monority.dev');
  const [scanningDomain, setScanningDomain] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [activeScanDomain, setActiveScanDomain] = useState<string | null>(() => {
    const keys = Object.keys(domainScans);
    return keys[0] ?? null;
  });

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const portConflicts = useMemo(() => detectPortConflicts(services), [services]);

  const trackedHosts = useMemo(() => {
    const set = new Set<string>();
    for (const svc of services) {
      const host = extractHost(svc.url);
      if (host) set.add(host);
    }
    return set;
  }, [services]);

  const importableProjectUrls = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ project: RepoEntry; url: string; host: string }> = [];
    for (const p of projects) {
      const safe = safeExternalUrl(p.homepage);
      if (!safe) continue;
      const host = extractHost(safe);
      if (!host || host === 'github.com' || host.endsWith('.github.com')) continue;
      if (trackedHosts.has(host) || seen.has(host)) continue;
      seen.add(host);
      list.push({ project: p, url: safe, host });
    }
    return list;
  }, [projects, trackedHosts]);

  const filtered = useMemo(() => {
    return services.filter((s) => {
      if (filterGroup === 'all') return true;
      if (filterGroup === 'domains') return s.kind === 'domain';
      if (filterGroup === 'apps') return s.kind === 'web_app' || s.kind === 'api';
      return s.kind === 'local_port' || s.kind === 'docker' || s.kind === 'database';
    });
  }, [services, filterGroup]);

  const unreachableCount = services.filter((s) => s.lastProbeStatus === 'unreachable').length;
  const activeReport = activeScanDomain ? domainScans[activeScanDomain] ?? null : null;
  const activeReportTracked = activeReport
    ? trackedHosts.has(activeReport.domain.toLowerCase())
    : false;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setKind('domain');
    setProjectId('');
    setUrl('');
    setPort('');
    setDockerImage('');
    setExpiresAt('');
    setProvider('');
    setNotes('');
  };

  const openCreateModal = () => {
    resetForm();
    setFormModalOpen(true);
  };

  const openEditModal = (svc: ServiceEntry) => {
    setEditingId(svc.id);
    setName(svc.name);
    setKind(svc.kind);
    setProjectId(svc.projectId ?? '');
    setUrl(svc.url ?? '');
    setPort(svc.port ? String(svc.port) : '');
    setDockerImage(svc.dockerImage ?? '');
    setExpiresAt(svc.expiresAt ?? '');
    setProvider(svc.provider ?? svc.registrar ?? '');
    setNotes(svc.notes ?? '');
    setFormModalOpen(true);
  };

  const probeOne = async (service: ServiceEntry): Promise<{ ok: boolean; statusCode: number; latencyMs: number }> => {
    if (!service.url || isLocalhostUrl(service.url)) {
      return { ok: false, statusCode: 0, latencyMs: 0 };
    }
    setProbingIds((prev) => new Set(prev).add(service.id));
    const res = await probeUptimeServer(service.url);
    let result = { ok: false, statusCode: 0, latencyMs: 0 };
    if (res.data) {
      const sample: UptimeSample = {
        checkedAt: res.data.checkedAt,
        ok: res.data.ok,
        statusCode: res.data.statusCode,
        latencyMs: res.data.latencyMs,
        error: res.data.error,
      };
      result = { ok: sample.ok, statusCode: sample.statusCode, latencyMs: sample.latencyMs };
      onUpdateService(service.id, {
        lastProbeStatus: sample.ok ? 'reachable' : 'unreachable',
        lastProbeCode: sample.statusCode,
        lastProbeMs: sample.latencyMs,
        lastProbedAt: sample.checkedAt,
        uptimeHistory: [...(service.uptimeHistory ?? []), sample].slice(-40),
      });
      onLog?.({
        source: 'services',
        level: sample.ok ? 'success' : 'error',
        title: `${service.name} — ${sample.ok ? `HTTP ${sample.statusCode}` : sample.error || `Hors ligne (${sample.statusCode})`}`,
        output: service.url,
        durationMs: sample.latencyMs,
      });
    } else if (res.error) {
      onLog?.({
        source: 'services',
        level: 'error',
        title: `${service.name} — erreur de sonde`,
        output: res.error,
      });
    }
    setProbingIds((prev) => {
      const next = new Set(prev);
      next.delete(service.id);
      return next;
    });
    return result;
  };

  const handleProbeAll = async () => {
    const probeable = services.filter((s) => Boolean(extractHost(s.url)));
    if (probeable.length === 0) return;

    onOpenConsole?.();
    setProbingAll(true);
    const started = Date.now();
    onLog?.({
      source: 'services',
      level: 'info',
      title: `Vérification globale des services (${probeable.length} URL${probeable.length > 1 ? 's' : ''})`,
    });

    let okCount = 0;
    let downCount = 0;
    for (const svc of probeable) {
      const r = await probeOne(svc);
      if (r.ok) okCount += 1;
      else downCount += 1;
    }

    onLog?.({
      source: 'services',
      level: downCount > 0 ? 'warning' : 'success',
      title: `Sondes terminées : ${okCount} en ligne${downCount > 0 ? `, ${downCount} hors ligne` : ''}`,
      durationMs: Date.now() - started,
    });
    setProbingAll(false);
  };

  const runDomainScan = async (domainTarget: string, linkedService?: ServiceEntry) => {
    const cleaned = domainTarget.trim();
    if (!cleaned) return;
    setScanModalOpen(true);
    setScanningDomain(true);
    setScanError(null);
    setScanInput(cleaned);

    const res = await scanDomainServer(cleaned);
    setScanningDomain(false);

    if (res.error || !res.data) {
      setScanError(res.error || 'Échec du scan de domaine.');
      return;
    }

    const report = res.data;
    onSaveDomainScan(report);
    setActiveScanDomain(report.domain);

    const targetSvc =
      linkedService ??
      services.find((s) => {
        const host = extractHost(s.url);
        return host === report.domain;
      });

    if (targetSvc) {
      const sample: UptimeSample = {
        checkedAt: report.scannedAt,
        ok: report.http.ok,
        statusCode: report.http.statusCode,
        latencyMs: report.http.latencyMs,
        error: report.http.error,
      };
      onUpdateService(targetSvc.id, {
        expiresAt: report.rdap.expiresAt || targetSvc.expiresAt,
        sslExpiresAt: report.tls.validTo ? report.tls.validTo.slice(0, 10) : targetSvc.sslExpiresAt,
        sslIssuer: report.tls.issuer || targetSvc.sslIssuer,
        registrar: report.rdap.registrar || targetSvc.registrar,
        lastProbeStatus: report.http.ok ? 'reachable' : 'unreachable',
        lastProbeCode: report.http.statusCode,
        lastProbeMs: report.http.latencyMs,
        lastProbedAt: report.scannedAt,
        uptimeHistory: [...(targetSvc.uptimeHistory ?? []), sample].slice(-40),
      });
    }
  };

  const handleTrackActiveScan = () => {
    if (!activeReport) return;
    const sample: UptimeSample = {
      checkedAt: activeReport.scannedAt,
      ok: activeReport.http.ok,
      statusCode: activeReport.http.statusCode,
      latencyMs: activeReport.http.latencyMs,
      error: activeReport.http.error,
    };
    onAddService({
      name: activeReport.domain,
      kind: 'domain',
      url: activeReport.http.finalUrl || `https://${activeReport.domain}`,
      expiresAt: activeReport.rdap.expiresAt,
      sslExpiresAt: activeReport.tls.validTo ? activeReport.tls.validTo.slice(0, 10) : undefined,
      sslIssuer: activeReport.tls.issuer,
      registrar: activeReport.rdap.registrar,
      lastProbeStatus: activeReport.http.ok ? 'reachable' : 'unreachable',
      lastProbeCode: activeReport.http.statusCode,
      lastProbeMs: activeReport.http.latencyMs,
      lastProbedAt: activeReport.scannedAt,
      uptimeHistory: [sample],
    });
  };

  const handleImportProjectUrls = () => {
    for (const item of importableProjectUrls) {
      onAddService({
        name: item.host,
        kind: 'web_app',
        projectId: item.project.id,
        url: item.url,
        notes: `Importé depuis ${item.project.name}`,
      });
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const parsedPort = port.trim() ? Number.parseInt(port.trim(), 10) : undefined;
    const normalizedUrl = url.trim()
      ? /^https?:\/\//i.test(url.trim())
        ? url.trim()
        : `https://${url.trim()}`
      : undefined;

    const payload: Omit<ServiceEntry, 'id'> = {
      name: name.trim(),
      kind,
      projectId: projectId || undefined,
      url: normalizedUrl,
      port: parsedPort && Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : undefined,
      dockerImage: kind === 'docker' ? dockerImage.trim() || undefined : undefined,
      expiresAt: kind === 'domain' ? expiresAt || undefined : undefined,
      provider: provider.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    if (editingId) {
      onUpdateService(editingId, payload);
    } else {
      onAddService(payload);
    }

    resetForm();
    setFormModalOpen(false);
  };

  const scanReportItems: DataListItem[] = activeReport
    ? [
        {
          label: 'HTTP',
          value: (
            <span className="font-mono tabular-nums">
              {activeReport.http.ok ? `HTTP ${activeReport.http.statusCode}` : 'Échec'} ·{' '}
              {activeReport.http.latencyMs} ms · Sécurité {activeReport.http.securityScore}/5
            </span>
          ),
        },
        {
          label: 'Certificat SSL',
          value: activeReport.tls.valid ? (
            <span>
              Valide ({activeReport.tls.daysRemaining ?? '?'} j restants) ·{' '}
              {activeReport.tls.issuer || 'CA'}
            </span>
          ) : (
            <span className="text-red-600 dark:text-red-400">
              {activeReport.tls.error || 'Invalide'}
            </span>
          ),
        },
        {
          label: 'DNS (A / MX)',
          value: (
            <span className="font-mono text-xs">
              {activeReport.dns.a.slice(0, 2).join(', ') || 'Aucun A'} · SPF{' '}
              {activeReport.dns.hasSpf ? 'OK' : '—'} · DMARC {activeReport.dns.hasDmarc ? 'OK' : '—'}
            </span>
          ),
        },
        {
          label: 'Registrar / Expiration',
          value: activeReport.rdap.expiresAt
            ? `${activeReport.rdap.registrar || 'RDAP'} · expire le ${activeReport.rdap.expiresAt}`
            : activeReport.rdap.error || 'Non disponible via RDAP',
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <PageHeader size="sm">
        <PageHeaderMain>
          <PageHeaderTitle>Services &amp; Domaines</PageHeaderTitle>
          <PageHeaderDescription>
            {services.length} service{services.length > 1 ? 's' : ''}
            {unreachableCount > 0 ? ` · ${unreachableCount} hors ligne` : ''}
            {portConflicts.size > 0 ? ` · ${portConflicts.size} conflit(s) de port` : ''}
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          <Button
            size="sm"
            variant="outline"
            iconLeading={<Radar className="h-3.5 w-3.5" />}
            onClick={() => setScanModalOpen(true)}
          >
            Scanner DNS/SSL
          </Button>
          <Button
            size="sm"
            variant="outline"
            loading={probingAll}
            iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void handleProbeAll()}
          >
            Vérifier tout
          </Button>
          <Button
            size="sm"
            variant="primary"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={openCreateModal}
          >
            Ajouter
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {portConflicts.size > 0 && (
        <Callout
          size="sm"
          tone="danger"
          title="Conflit de ports locaux détecté"
          description={Array.from(portConflicts.entries())
            .map(([p, list]) => `:${p} (${list.map((s) => s.name).join(', ')})`)
            .join(' · ')}
        />
      )}

      {importableProjectUrls.length > 0 && (
        <Callout
          size="sm"
          tone="info"
          title={`${importableProjectUrls.length} URL${importableProjectUrls.length > 1 ? 's' : ''} détectée${importableProjectUrls.length > 1 ? 's' : ''} dans tes projets`}
          description={importableProjectUrls.map((i) => i.host).join(', ')}
          actionLabel="Suivre ces URLs"
          onAction={handleImportProjectUrls}
        />
      )}

      {/* Simple filter bar */}
      <div className="flex items-center justify-between gap-3">
        <SegmentedControl
          size="sm"
          value={filterGroup}
          onValueChange={(v) => setFilterGroup(v as FilterGroup)}
          options={[
            { value: 'all', label: `Tout (${services.length})` },
            {
              value: 'domains',
              label: `Domaines (${services.filter((s) => s.kind === 'domain').length})`,
            },
            {
              value: 'apps',
              label: `Apps & API (${services.filter((s) => s.kind === 'web_app' || s.kind === 'api').length})`,
            },
            {
              value: 'infra',
              label: `Ports & Docker (${services.filter((s) => s.kind === 'local_port' || s.kind === 'docker' || s.kind === 'database').length})`,
            },
          ]}
        />
      </div>

      {/* Airy Services Table */}
      <Card padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10">
            <EmptyState
              icon={<Globe className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
              title="Aucun service suivi"
              description="Ajoute un domaine, une URL de production ou un port local pour surveiller disponibilité, SSL et conflits."
              action={
                <Button
                  size="sm"
                  variant="primary"
                  iconLeading={<Plus className="h-3.5 w-3.5" />}
                  onClick={openCreateModal}
                >
                  Ajouter un service
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)]/45 text-[var(--mr-text-secondary)]">
                <tr>
                  <th className="px-5 py-3 font-medium">Service</th>
                  <th className="px-4 py-3 font-medium">Disponibilité</th>
                  <th className="px-4 py-3 font-medium">SSL / Expiration / Port</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                {filtered.map((svc) => {
                  const host = extractHost(svc.url);
                  const safeUrl = safeExternalUrl(svc.url);
                  const sslDays = daysUntil(svc.sslExpiresAt);
                  const expDays = daysUntil(svc.expiresAt);
                  const hasPortConflict = Boolean(svc.port && portConflicts.has(svc.port));
                  const latencies = (svc.uptimeHistory ?? [])
                    .filter((s) => s.ok && s.latencyMs > 0)
                    .map((s) => s.latencyMs);
                  const projName = svc.projectId ? projectMap.get(svc.projectId) : undefined;
                  const metaLine = [
                    KIND_LABELS[svc.kind],
                    projName,
                    svc.provider || svc.registrar,
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <tr
                      key={svc.id}
                      className="transition-colors hover:bg-[var(--mr-bg-sunken)]/45"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[var(--mr-text-primary)]">
                            {svc.name}
                          </span>
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[var(--mr-text-tertiary)] hover:text-[var(--mr-text-primary)]"
                              aria-label={`Ouvrir ${svc.name}`}
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--mr-text-tertiary)]">
                          {metaLine}
                          {svc.url ? ` · ${svc.url.replace(/^https?:\/\//, '')}` : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        {svc.lastProbeStatus === 'unreachable' ? (
                          <Badge size="sm" variant="subtle" tone="danger">
                            Hors ligne{svc.lastProbeCode ? ` (${svc.lastProbeCode})` : ''}
                          </Badge>
                        ) : svc.lastProbeStatus === 'reachable' ? (
                          <div className="flex items-center gap-2.5">
                            <StatusDot size="sm" tone="success" label="En ligne" />
                            <span className="font-mono tabular-nums text-[var(--mr-text-primary)]">
                              {svc.lastProbeCode ?? 200}
                              {typeof svc.lastProbeMs === 'number' ? ` · ${svc.lastProbeMs} ms` : ''}
                            </span>
                            {latencies.length >= 2 && (
                              <div className="hidden w-16 sm:block">
                                <Sparkline data={latencies} className="h-4 w-16" />
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[var(--mr-text-tertiary)]">
                            {host ? 'Non vérifié' : 'Local'}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                          {svc.port &&
                            (hasPortConflict ? (
                              <Badge size="sm" variant="subtle" tone="danger">
                                Conflit :{svc.port}
                              </Badge>
                            ) : (
                              <span className="text-[var(--mr-text-secondary)]">:{svc.port}</span>
                            ))}
                          {sslDays !== null &&
                            (sslDays <= 15 ? (
                              <Badge size="sm" variant="subtle" tone="warning">
                                SSL {sslDays} j
                              </Badge>
                            ) : (
                              <span className="text-[var(--mr-text-secondary)]">
                                SSL {sslDays} j
                              </span>
                            ))}
                          {expDays !== null &&
                            (expDays <= 30 ? (
                              <Badge size="sm" variant="subtle" tone="warning">
                                Expire {expDays} j
                              </Badge>
                            ) : (
                              <span className="text-[var(--mr-text-tertiary)]">
                                Exp. {expDays} j
                              </span>
                            ))}
                          {!svc.port && sslDays === null && expDays === null && (
                            <span className="text-[var(--mr-text-tertiary)]">—</span>
                          )}
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          {host && (
                            <>
                              <Tooltip content="Tester la disponibilité HTTP">
                                <IconButton
                                  label="Tester HTTP"
                                  size="sm"
                                  variant="ghost"
                                  loading={probingIds.has(svc.id)}
                                  onClick={() => void probeOne(svc)}
                                >
                                  <Activity className="h-3.5 w-3.5" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip content="Inspecter DNS, SSL et RDAP">
                                <IconButton
                                  label="Scanner DNS et SSL"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => void runDomainScan(host, svc)}
                                >
                                  <Radar className="h-3.5 w-3.5" />
                                </IconButton>
                              </Tooltip>
                            </>
                          )}
                          <Tooltip content="Modifier">
                            <IconButton
                              label="Modifier le service"
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditModal(svc)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip content="Supprimer">
                            <IconButton
                              label="Supprimer le service"
                              size="sm"
                              variant="ghost"
                              tone="danger"
                              onClick={() => onDeleteService(svc.id)}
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

      {/* Add / Edit Service Modal */}
      <Modal
        open={formModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setFormModalOpen(false);
            resetForm();
          }
        }}
        onClose={() => {
          setFormModalOpen(false);
          resetForm();
        }}
        title={editingId ? 'Modifier le service' : 'Ajouter un service ou domaine'}
        description="Surveille une URL, un nom de domaine, un conteneur Docker ou un port local."
      >
        <form onSubmit={handleSubmitForm} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Nom"
              size="sm"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex. ui.monority.dev"
            />
            <Select
              label="Type"
              size="sm"
              value={kind}
              onChange={(e) => setKind(e.target.value as ServiceKind)}
              options={(Object.keys(KIND_LABELS) as ServiceKind[]).map((k) => ({
                value: k,
                label: KIND_LABELS[k],
              }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="URL (optionnel)"
              size="sm"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://monority.dev"
            />
            {kind === 'domain' ? (
              <Input
                label="Expiration du domaine"
                size="sm"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            ) : (
              <Input
                label="Port local (optionnel)"
                size="sm"
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="3000"
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Projet lié"
              size="sm"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              options={[
                { value: '', label: 'Aucun projet' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            <Input
              label="Hébergeur / Registrar"
              size="sm"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="Cloudflare, Vercel, OVH…"
            />
          </div>

          {kind === 'docker' && (
            <Input
              label="Image Docker"
              size="sm"
              value={dockerImage}
              onChange={(e) => setDockerImage(e.target.value)}
              placeholder="postgres:16-alpine"
            />
          )}

          <Input
            label="Notes (optionnel)"
            size="sm"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Détails de renouvellement ou configuration…"
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setFormModalOpen(false);
                resetForm();
              }}
            >
              Annuler
            </Button>
            <Button type="submit" size="sm" variant="primary">
              {editingId ? 'Mettre à jour' : 'Ajouter'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Domain DNS / SSL / RDAP Scanner Modal */}
      <Modal
        open={scanModalOpen}
        onOpenChange={(next) => {
          if (!next) setScanModalOpen(false);
        }}
        onClose={() => setScanModalOpen(false)}
        title="Inspecteur DNS, SSL &amp; RDAP"
        description="Vérifie en direct les enregistrements DNS, la validité du certificat TLS, les en-têtes HTTP et la date d’expiration."
      >
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runDomainScan(scanInput);
            }}
            className="flex gap-2"
          >
            <div className="flex-1">
              <Input
                size="sm"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="monority.dev ou https://ui.monority.dev"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={scanningDomain}
              iconLeading={<Radar className="h-3.5 w-3.5" />}
            >
              Scanner
            </Button>
          </form>

          {scanError && <Callout size="sm" tone="danger" description={scanError} />}

          {activeReport && (
            <div className="space-y-3 border-t border-[var(--mr-border-subtle)] pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-sm font-semibold text-[var(--mr-text-primary)]">
                  {activeReport.domain}
                </p>
                {!activeReportTracked && (
                  <Button
                    size="sm"
                    variant="outline"
                    iconLeading={<BookmarkPlus className="h-3.5 w-3.5" />}
                    onClick={handleTrackActiveScan}
                  >
                    Suivre ce domaine
                  </Button>
                )}
              </div>
              <DataList items={scanReportItems} />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
