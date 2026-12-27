import { useMemo, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Download,
  ExternalLink,
  Globe,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@monority/ui/badge';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { Divider } from '@monority/ui/divider';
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
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Sparkline } from '@monority/ui/sparkline';
import { StatusDot } from '@monority/ui/status-dot';
import { Tooltip } from '@monority/ui/tooltip';
import { probeUptimeServer, scanDomainServer } from '../lib/apiClient';
import { daysUntil, detectPortConflicts, safeExternalUrl } from '../lib/audit';
import { formatRelativeDate } from '../lib/github';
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
}

const KIND_LABELS: Record<ServiceKind, string> = {
  domain: 'Domaine',
  web_app: 'App Web',
  api: 'API / Endpoint',
  local_port: 'Port local',
  docker: 'Docker',
  database: 'Base de données',
};

const KIND_TONES: Record<ServiceKind, BadgeTone> = {
  domain: 'info',
  web_app: 'accent',
  api: 'info',
  local_port: 'neutral',
  docker: 'neutral',
  database: 'warning',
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
}: ServicesViewProps) {
  const [kindFilter, setKindFilter] = useState<'all' | ServiceKind>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [probingIds, setProbingIds] = useState<Set<string>>(new Set());
  const [probingAll, setProbingAll] = useState(false);

  const [scanInput, setScanInput] = useState('monority.dev');
  const [scanningDomain, setScanningDomain] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [activeScanDomain, setActiveScanDomain] = useState<string | null>(() => {
    const keys = Object.keys(domainScans);
    return keys[0] ?? null;
  });

  const [name, setName] = useState('');
  const [kind, setKind] = useState<ServiceKind>('domain');
  const [projectId, setProjectId] = useState('');
  const [url, setUrl] = useState('');
  const [port, setPort] = useState('');
  const [dockerImage, setDockerImage] = useState('');
  const [containerName, setContainerName] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [provider, setProvider] = useState('');
  const [notes, setNotes] = useState('');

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
    return services.filter((s) => (kindFilter === 'all' ? true : s.kind === kindFilter));
  }, [services, kindFilter]);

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
    setContainerName('');
    setExpiresAt('');
    setProvider('');
    setNotes('');
  };

  const openCreateForm = () => {
    if (showForm && !editingId) {
      setShowForm(false);
      return;
    }
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (svc: ServiceEntry) => {
    setEditingId(svc.id);
    setName(svc.name);
    setKind(svc.kind);
    setProjectId(svc.projectId ?? '');
    setUrl(svc.url ?? '');
    setPort(svc.port ? String(svc.port) : '');
    setDockerImage(svc.dockerImage ?? '');
    setContainerName(svc.containerName ?? '');
    setExpiresAt(svc.expiresAt ?? '');
    setProvider(svc.provider ?? svc.registrar ?? '');
    setNotes(svc.notes ?? '');
    setShowForm(true);
  };

  const probeOne = async (service: ServiceEntry) => {
    if (!service.url || isLocalhostUrl(service.url)) return;
    setProbingIds((prev) => new Set(prev).add(service.id));
    const res = await probeUptimeServer(service.url);
    if (res.data) {
      const sample: UptimeSample = {
        checkedAt: res.data.checkedAt,
        ok: res.data.ok,
        statusCode: res.data.statusCode,
        latencyMs: res.data.latencyMs,
        error: res.data.error,
      };
      const nextHistory = [...(service.uptimeHistory ?? []), sample].slice(-40);
      onUpdateService(service.id, {
        lastProbeStatus: sample.ok ? 'reachable' : 'unreachable',
        lastProbeCode: sample.statusCode,
        lastProbeMs: sample.latencyMs,
        lastProbedAt: sample.checkedAt,
        uptimeHistory: nextHistory,
      });
    }
    setProbingIds((prev) => {
      const next = new Set(prev);
      next.delete(service.id);
      return next;
    });
  };

  const handleProbeAll = async () => {
    setProbingAll(true);
    const probeable = services.filter((s) => Boolean(extractHost(s.url)));
    for (const svc of probeable) {
      await probeOne(svc);
    }
    setProbingAll(false);
  };

  const runDomainScan = async (domainTarget: string, linkedService?: ServiceEntry) => {
    const cleaned = domainTarget.trim();
    if (!cleaned) return;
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
        notes: `Importé depuis le projet ${item.project.name}`,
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
      containerName: kind === 'docker' ? containerName.trim() || undefined : undefined,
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
    setShowForm(false);
  };

  const cachedDomainKeys = Object.keys(domainScans);
  const showPortField = kind !== 'domain';
  const showDockerFields = kind === 'docker';
  const showExpiryField = kind === 'domain';

  return (
    <div className="space-y-6">
      <PageHeader>
        <PageHeaderMain>
          <PageHeaderTitle>Services, Domaines &amp; Uptime</PageHeaderTitle>
          <PageHeaderDescription>
            Surveille tes domaines, sites web, APIs, ports locaux, conteneurs Docker et bases de données — chaque entrée est modifiable ou supprimable.
          </PageHeaderDescription>
        </PageHeaderMain>

        <PageHeaderActions>
          {importableProjectUrls.length > 0 && (
            <Tooltip content={importableProjectUrls.map((x) => x.host).join(', ')}>
              <Button
                size="sm"
                variant="outline"
                iconLeading={<Download className="h-3.5 w-3.5" />}
                onClick={handleImportProjectUrls}
              >
                Importer depuis projets ({importableProjectUrls.length})
              </Button>
            </Tooltip>
          )}
          <Button
            size="sm"
            variant="outline"
            loading={probingAll}
            iconLeading={<Activity className="h-3.5 w-3.5" />}
            onClick={() => void handleProbeAll()}
          >
            {probingAll ? 'Sonde…' : 'Tout sonder'}
          </Button>
          <Button
            size="sm"
            variant="primary"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={openCreateForm}
          >
            Ajouter
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {/* Real Server-Side Domain Scanner */}
      <Card padding="md" className="space-y-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--mr-text-primary)]">
              <Radar className="h-4 w-4 text-[var(--mr-text-secondary)]" />
              <span>Scanner un domaine (DNS · SSL · HTTP · RDAP)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--mr-text-secondary)]">
              Teste n’importe quel domaine public et ajoute-le en 1 clic à ton suivi.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runDomainScan(scanInput);
            }}
            className="flex w-full gap-2 sm:w-auto"
          >
            <div className="min-w-0 flex-1 sm:w-64">
              <Input
                size="sm"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="ex: mon-site.fr ou api.exemple.com"
                inputClassName="font-mono"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={scanningDomain}
              disabled={scanningDomain || !scanInput.trim()}
              iconLeading={<Radar className="h-3.5 w-3.5" />}
            >
              {scanningDomain ? 'Scan…' : 'Scanner'}
            </Button>
          </form>
        </div>

        {cachedDomainKeys.length > 0 && (
          <>
            <Divider />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[var(--mr-text-tertiary)]">Derniers scans :</span>
                {cachedDomainKeys.map((dom) => (
                  <Button
                    key={dom}
                    size="sm"
                    variant={activeScanDomain === dom ? 'secondary' : 'ghost'}
                    onClick={() => {
                      setActiveScanDomain(dom);
                      setScanInput(dom);
                    }}
                  >
                    {dom}
                  </Button>
                ))}
              </div>

              {activeReport && !activeReportTracked && (
                <Button
                  size="sm"
                  variant="outline"
                  iconLeading={<BookmarkPlus className="h-3.5 w-3.5" />}
                  onClick={handleTrackActiveScan}
                >
                  Suivre {activeReport.domain}
                </Button>
              )}
            </div>
          </>
        )}

        {scanError && <Callout size="sm" tone="danger" description={scanError} />}

        {activeReport && (
          <div className="grid grid-cols-1 gap-4 border-t border-[var(--mr-border-default)] pt-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-[var(--mr-text-primary)]">Certificat SSL / TLS</p>
              {activeReport.tls.error ? (
                <Badge size="sm" tone="danger">
                  {activeReport.tls.error}
                </Badge>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      size="sm"
                      dot
                      tone={
                        !activeReport.tls.valid || (activeReport.tls.daysRemaining ?? 0) <= 14
                          ? 'danger'
                          : (activeReport.tls.daysRemaining ?? 999) <= 30
                            ? 'warning'
                            : 'success'
                      }
                    >
                      {activeReport.tls.valid ? 'Valide' : 'Expiré'} ·{' '}
                      {activeReport.tls.daysRemaining ?? '—'} j
                    </Badge>
                  </div>
                  <p className="text-[var(--mr-text-secondary)]">
                    Émetteur : {activeReport.tls.issuer || '—'}
                  </p>
                  <p className="font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                    {activeReport.tls.protocol || 'TLS'} · Expire{' '}
                    {activeReport.tls.validTo ? activeReport.tls.validTo.slice(0, 10) : '—'}
                  </p>
                </>
              )}
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-[var(--mr-text-primary)]">
                HTTP &amp; En-têtes sécurité
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge size="sm" dot tone={activeReport.http.ok ? 'success' : 'danger'}>
                  HTTP {activeReport.http.statusCode || 'ERR'} · {activeReport.http.latencyMs} ms
                </Badge>
                <Badge
                  size="sm"
                  tone={
                    activeReport.http.securityScore >= 4
                      ? 'success'
                      : activeReport.http.securityScore >= 2
                        ? 'warning'
                        : 'danger'
                  }
                >
                  Score {activeReport.http.securityScore}/5
                </Badge>
              </div>
              {activeReport.http.serverHeader && (
                <p className="text-[11px] text-[var(--mr-text-secondary)]">
                  Serveur : {activeReport.http.serverHeader}
                </p>
              )}
              <div className="flex flex-wrap gap-1 pt-0.5">
                {(
                  [
                    ['HSTS', activeReport.http.securityHeaders.hsts],
                    ['CSP', activeReport.http.securityHeaders.csp],
                    ['NoSniff', activeReport.http.securityHeaders.xContentTypeOptions],
                    ['X-Frame', activeReport.http.securityHeaders.xFrameOptions],
                  ] as const
                ).map(([lbl, ok]) => (
                  <Badge key={lbl} size="sm" variant="outline" tone={ok ? 'success' : 'neutral'}>
                    {ok ? '✓' : '×'} {lbl}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-[var(--mr-text-primary)]">Enregistrements DNS</p>
              <p className="truncate font-mono text-[11px] text-[var(--mr-text-primary)]">
                A : {activeReport.dns.a.join(', ') || '—'}
              </p>
              {activeReport.dns.cname.length > 0 && (
                <p className="truncate font-mono text-[11px] text-[var(--mr-text-secondary)]">
                  CNAME : {activeReport.dns.cname.join(', ')}
                </p>
              )}
              <p className="truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                NS : {activeReport.dns.ns.slice(0, 2).join(', ') || '—'}
              </p>
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <Badge size="sm" variant="outline" tone="neutral">
                  {activeReport.dns.mx.length} MX
                </Badge>
                <Badge
                  size="sm"
                  variant="outline"
                  tone={activeReport.dns.hasSpf ? 'success' : 'neutral'}
                >
                  {activeReport.dns.hasSpf ? '✓ SPF' : '× SPF'}
                </Badge>
                <Badge
                  size="sm"
                  variant="outline"
                  tone={activeReport.dns.hasDmarc ? 'success' : 'neutral'}
                >
                  {activeReport.dns.hasDmarc ? '✓ DMARC' : '× DMARC'}
                </Badge>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-[var(--mr-text-primary)]">
                Registrar &amp; Expiration (RDAP)
              </p>
              {activeReport.rdap.error ? (
                <p className="text-[var(--mr-text-secondary)]">{activeReport.rdap.error}</p>
              ) : (
                <>
                  <p className="font-medium text-[var(--mr-text-primary)]">
                    {activeReport.rdap.registrar || 'Registrar non publié'}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-[var(--mr-text-secondary)]">
                    Expire : {activeReport.rdap.expiresAt || '—'}
                    {typeof activeReport.rdap.daysUntilExpiry === 'number'
                      ? ` (${activeReport.rdap.daysUntilExpiry} j)`
                      : ''}
                  </p>
                  <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                    Scanné {formatRelativeDate(activeReport.scannedAt)}
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Port conflict alert */}
      {portConflicts.size > 0 && (
        <Callout
          size="sm"
          tone="danger"
          title="Conflit de port local détecté"
          description={Array.from(portConflicts.entries())
            .map(([p, list]) => `Port :${p} partagé par ${list.map((s) => s.name).join(' et ')}`)
            .join(' · ')}
        />
      )}

      {/* Adaptive Add / Edit Form */}
      {showForm && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
              {editingId ? 'Modifier le service' : 'Ajouter un domaine ou service'}
            </h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
            >
              Fermer
            </Button>
          </div>

          <form onSubmit={handleSubmitForm} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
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
            <div className="sm:col-span-2">
              <Input
                label="Nom"
                size="sm"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  kind === 'domain'
                    ? 'ex. mon-domaine.dev'
                    : kind === 'api'
                      ? 'ex. API Stripe / Backend'
                      : kind === 'database'
                        ? 'ex. Postgres Prod'
                        : kind === 'docker'
                          ? 'ex. Redis Cache'
                          : 'ex. Mon app web'
                }
                required
              />
            </div>
            <div className="sm:col-span-2">
              <Select
                label="Projet lié (optionnel)"
                size="sm"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={[
                  { value: '', label: 'Aucun projet lié' },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </div>

            <div className={showPortField ? 'sm:col-span-3' : 'sm:col-span-4'}>
              <Input
                label={kind === 'database' ? 'Hôte / URL de connexion (sans mot de passe)' : 'URL'}
                size="sm"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={
                  kind === 'local_port'
                    ? 'http://localhost:4173'
                    : kind === 'api'
                      ? 'https://api.exemple.com/health'
                      : 'https://exemple.com'
                }
                inputClassName="font-mono"
              />
            </div>

            {showPortField && (
              <div className="sm:col-span-1">
                <Input
                  label="Port"
                  size="sm"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="4173"
                  inputClassName="font-mono"
                />
              </div>
            )}

            {showExpiryField && (
              <div className="sm:col-span-2">
                <Input
                  label="Expiration domaine (optionnel)"
                  size="sm"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <Input
                label="Hébergeur / Registrar"
                size="sm"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="Cloudflare, OVH, Vercel, Local…"
              />
            </div>

            {showDockerFields && (
              <>
                <div className="sm:col-span-2">
                  <Input
                    label="Image Docker"
                    size="sm"
                    value={dockerImage}
                    onChange={(e) => setDockerImage(e.target.value)}
                    placeholder="ghcr.io/owner/app:latest"
                    inputClassName="font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Nom du conteneur"
                    size="sm"
                    value={containerName}
                    onChange={(e) => setContainerName(e.target.value)}
                    placeholder="mon-conteneur"
                    inputClassName="font-mono"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-4">
              <Input
                label="Notes"
                size="sm"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reverse proxy, volumes, renouvellement, endpoint de santé…"
              />
            </div>

            <div className="flex items-end sm:col-span-2">
              <Button type="submit" size="sm" variant="primary" fullWidth>
                {editingId ? 'Enregistrer' : 'Ajouter au suivi'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Kind filter segmented bar */}
      <SegmentedControl
        size="sm"
        value={kindFilter}
        onValueChange={(v) => setKindFilter(v as 'all' | ServiceKind)}
        options={[
          { value: 'all', label: `Tout (${services.length})` },
          { value: 'domain', label: 'Domaines' },
          { value: 'web_app', label: 'Apps Web' },
          { value: 'api', label: 'APIs' },
          { value: 'local_port', label: 'Ports' },
          { value: 'docker', label: 'Docker' },
          { value: 'database', label: 'Bases' },
        ]}
      />

      {/* Services & Uptime table */}
      <Card padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Server className="h-6 w-6 text-[var(--mr-text-tertiary)]" />}
              title="Aucun service dans cette catégorie"
              description="Ajoute un domaine, une API, un port local, un conteneur Docker ou une base de données à surveiller."
              action={
                <Button size="sm" variant="outline" onClick={openCreateForm}>
                  Ajouter un service
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] text-[var(--mr-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Service</th>
                  <th className="px-4 py-2.5 font-medium">Cible / Docker</th>
                  <th className="px-4 py-2.5 font-medium">Port</th>
                  <th className="px-4 py-2.5 font-medium">Uptime &amp; Latence</th>
                  <th className="px-4 py-2.5 font-medium">SSL &amp; Domaine</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mr-border-subtle)]">
                {filtered.map((svc) => {
                  const safeHref = safeExternalUrl(svc.url);
                  const publicHost = extractHost(svc.url);
                  const conflict = svc.port ? portConflicts.has(svc.port) : false;
                  const expDays = daysUntil(svc.expiresAt);
                  const sslDays = daysUntil(svc.sslExpiresAt);
                  const probing = probingIds.has(svc.id);
                  const history = svc.uptimeHistory ?? [];
                  const okCount = history.filter((h) => h.ok).length;
                  const uptimePct =
                    history.length > 0 ? Math.round((okCount / history.length) * 100) : null;
                  const avgMs =
                    history.length > 0
                      ? Math.round(
                          history.reduce((acc, h) => acc + h.latencyMs, 0) / history.length
                        )
                      : null;
                  const latencySeries = history.slice(-20).map((h) => h.latencyMs);

                  return (
                    <tr
                      key={svc.id}
                      className="transition-colors hover:bg-[var(--mr-bg-sunken)]/60"
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[var(--mr-text-primary)]">
                            {svc.name}
                          </span>
                          <Badge size="sm" tone={KIND_TONES[svc.kind]}>
                            {KIND_LABELS[svc.kind]}
                          </Badge>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--mr-text-secondary)]">
                          {svc.projectId && projectMap.get(svc.projectId)
                            ? projectMap.get(svc.projectId)
                            : 'Indépendant'}
                          {svc.registrar || svc.provider
                            ? ` · ${svc.registrar || svc.provider}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        {safeHref ? (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[var(--mr-text-primary)] underline-offset-2 hover:underline"
                          >
                            <Globe className="h-3 w-3 shrink-0 text-[var(--mr-text-tertiary)]" />
                            <span className="max-w-[200px] truncate">{svc.url}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-[var(--mr-text-tertiary)]">—</span>
                        )}
                        {svc.dockerImage && (
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--mr-text-secondary)]">
                            {svc.dockerImage}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {svc.port ? (
                          conflict ? (
                            <Badge size="sm" tone="danger">
                              :{svc.port} · Conflit
                            </Badge>
                          ) : (
                            <Badge size="sm" variant="outline" tone="neutral">
                              :{svc.port}
                            </Badge>
                          )
                        ) : (
                          <span className="text-[var(--mr-text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!publicHost ? (
                          <Badge size="sm" variant="outline" tone="neutral">
                            Local
                          </Badge>
                        ) : history.length === 0 ? (
                          <Badge size="sm" tone="neutral">
                            Non sondé
                          </Badge>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                              <StatusDot
                                size="sm"
                                tone={svc.lastProbeStatus === 'reachable' ? 'success' : 'danger'}
                                label={
                                  svc.lastProbeStatus === 'reachable' ? 'En ligne' : 'Injoignable'
                                }
                              />
                              <Badge
                                size="sm"
                                tone={svc.lastProbeStatus === 'reachable' ? 'success' : 'danger'}
                              >
                                {svc.lastProbeCode ? `HTTP ${svc.lastProbeCode}` : 'ERR'}
                              </Badge>
                              <span className="text-[var(--mr-text-primary)]">{uptimePct}%</span>
                              <span className="text-[var(--mr-text-tertiary)]">·</span>
                              <span className="text-[var(--mr-text-secondary)]">{avgMs} ms</span>
                            </div>
                            {latencySeries.length >= 2 && (
                              <Sparkline
                                data={latencySeries}
                                variant="area"
                                size="sm"
                                tone={svc.lastProbeStatus === 'reachable' ? 'success' : 'danger'}
                                label={`Latence ${svc.name}`}
                              />
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] tabular-nums">
                        <div className="flex flex-col items-start gap-1">
                          {sslDays !== null ? (
                            <Badge
                              size="sm"
                              tone={sslDays <= 14 ? 'danger' : sslDays <= 30 ? 'warning' : 'success'}
                              iconLeading={<ShieldCheck className="h-3 w-3" />}
                            >
                              SSL · {sslDays} j
                            </Badge>
                          ) : null}
                          {expDays !== null ? (
                            <Badge
                              size="sm"
                              tone={
                                expDays <= 14 ? 'danger' : expDays <= 30 ? 'warning' : 'neutral'
                              }
                            >
                              Domaine · {expDays < 0 ? 'Expiré' : `${expDays} j`}
                            </Badge>
                          ) : sslDays === null ? (
                            <span className="text-[var(--mr-text-tertiary)]">—</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {publicHost && (
                            <>
                              <Tooltip content="Scanner DNS, SSL, HTTP et RDAP">
                                <IconButton
                                  size="sm"
                                  variant="ghost"
                                  disabled={scanningDomain}
                                  onClick={() => void runDomainScan(publicHost, svc)}
                                  label={`Scanner ${svc.name}`}
                                >
                                  <Radar className="h-3.5 w-3.5" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip content="Sonder l’uptime côté serveur">
                                <IconButton
                                  size="sm"
                                  variant="ghost"
                                  loading={probing}
                                  onClick={() => void probeOne(svc)}
                                  label={`Sonder ${svc.name}`}
                                >
                                  <RefreshCw className="h-3.5 w-3.5" />
                                </IconButton>
                              </Tooltip>
                            </>
                          )}
                          <Tooltip content="Modifier ce service">
                            <IconButton
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditForm(svc)}
                              label={`Modifier ${svc.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip content="Supprimer ce service">
                            <IconButton
                              size="sm"
                              variant="ghost"
                              tone="danger"
                              onClick={() => onDeleteService(svc.id)}
                              label={`Supprimer ${svc.name}`}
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
