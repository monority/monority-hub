import { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  Globe,
  Plus,
  Radar,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { EmptyState } from '@monority/ui/empty-state';
import { Input } from '@monority/ui/input';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Sparkline } from '@monority/ui/sparkline';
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
}: ServicesViewProps) {
  const [kindFilter, setKindFilter] = useState<'all' | ServiceKind>('all');
  const [showAdd, setShowAdd] = useState(false);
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
  const [kind, setKind] = useState<ServiceKind>('web_app');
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

  const filtered = useMemo(() => {
    return services.filter((s) => (kindFilter === 'all' ? true : s.kind === kindFilter));
  }, [services, kindFilter]);

  const activeReport = activeScanDomain ? domainScans[activeScanDomain] ?? null : null;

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

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const parsedPort = port.trim() ? Number.parseInt(port.trim(), 10) : undefined;
    onAddService({
      name: name.trim(),
      kind,
      projectId: projectId || undefined,
      url: url.trim() || undefined,
      port: parsedPort && Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : undefined,
      dockerImage: dockerImage.trim() || undefined,
      containerName: containerName.trim() || undefined,
      expiresAt: expiresAt || undefined,
      provider: provider.trim() || undefined,
      notes: notes.trim() || undefined,
    });
    setName('');
    setUrl('');
    setPort('');
    setDockerImage('');
    setContainerName('');
    setExpiresAt('');
    setProvider('');
    setNotes('');
    setShowAdd(false);
  };

  const cachedDomainKeys = Object.keys(domainScans);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
            Services, Domaines & Uptime
          </h1>
          <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
            Scanner serveur DNS / SSL / HTTP / RDAP, historique d’uptime multi-appareils, ports locaux et Docker.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            loading={probingAll}
            iconLeading={<Activity className="h-3.5 w-3.5" />}
            onClick={() => void handleProbeAll()}
          >
            {probingAll ? 'Sonde serveur…' : 'Tout sonder (serveur)'}
          </Button>
          <Button
            size="sm"
            variant="primary"
            iconLeading={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setShowAdd((v) => !v)}
          >
            Ajouter un service
          </Button>
        </div>
      </div>

      {/* Real Server-Side Domain Scanner */}
      <Card padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--mr-text-primary)]">
              <Radar className="h-4 w-4 text-[var(--mr-text-secondary)]" />
              <span>Scanner de domaine (DNS · SSL · HTTP · RDAP)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--mr-text-secondary)]">
              Interroge directement les DNS, le handshake TLS 443, les en-têtes sécurité et le registrar depuis le serveur.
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
                placeholder="monority.dev ou mory.monority.dev"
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
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--mr-border-subtle)] pt-3">
            <span className="text-[11px] text-[var(--mr-text-tertiary)]">Derniers scans :</span>
            {cachedDomainKeys.map((dom) => (
              <Button
                key={dom}
                size="sm"
                variant={activeScanDomain === dom ? 'primary' : 'ghost'}
                onClick={() => {
                  setActiveScanDomain(dom);
                  setScanInput(dom);
                }}
              >
                {dom}
              </Button>
            ))}
          </div>
        )}

        {scanError && <Callout size="sm" tone="danger" description={scanError} />}

        {activeReport && (
          <div className="grid grid-cols-1 gap-4 border-t border-[var(--mr-border-default)] pt-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-[var(--mr-text-primary)]">Certificat SSL / TLS</p>
              {activeReport.tls.error ? (
                <p className="text-rose-600 dark:text-rose-400">{activeReport.tls.error}</p>
              ) : (
                <>
                  <p
                    className={`font-medium ${
                      (activeReport.tls.daysRemaining ?? 0) <= 14
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {activeReport.tls.valid ? 'Valide' : 'Expiré'} ·{' '}
                    <span className="font-mono tabular-nums">
                      {activeReport.tls.daysRemaining ?? '—'} j restants
                    </span>
                  </p>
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
                HTTP & En-têtes sécurité
              </p>
              <p
                className={`font-mono font-medium tabular-nums ${
                  activeReport.http.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                HTTP {activeReport.http.statusCode || 'ERR'} · {activeReport.http.latencyMs} ms
              </p>
              <p className="text-[var(--mr-text-secondary)]">
                Sécurité :{' '}
                <span className="font-mono tabular-nums">{activeReport.http.securityScore}/5</span>
                {activeReport.http.serverHeader ? ` · ${activeReport.http.serverHeader}` : ''}
              </p>
              <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px]">
                {(
                  [
                    ['HSTS', activeReport.http.securityHeaders.hsts],
                    ['CSP', activeReport.http.securityHeaders.csp],
                    ['NoSniff', activeReport.http.securityHeaders.xContentTypeOptions],
                    ['X-Frame', activeReport.http.securityHeaders.xFrameOptions],
                  ] as const
                ).map(([lbl, ok]) => (
                  <span
                    key={lbl}
                    className={
                      ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[var(--mr-text-tertiary)]'
                    }
                  >
                    {ok ? '✓' : '×'} {lbl}
                  </span>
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
              <p className="text-[11px] text-[var(--mr-text-secondary)]">
                Mail : {activeReport.dns.mx.length} MX ·{' '}
                <span className={activeReport.dns.hasSpf ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                  {activeReport.dns.hasSpf ? '✓ SPF' : '× SPF'}
                </span>{' '}
                ·{' '}
                <span className={activeReport.dns.hasDmarc ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                  {activeReport.dns.hasDmarc ? '✓ DMARC' : '× DMARC'}
                </span>
              </p>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-[var(--mr-text-primary)]">
                Registrar & Expiration (RDAP)
              </p>
              {activeReport.rdap.error ? (
                <p className="text-[var(--mr-text-secondary)]">{activeReport.rdap.error}</p>
              ) : (
                <>
                  <p className="text-[var(--mr-text-primary)]">
                    {activeReport.rdap.registrar || 'Registrar non publié'}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-[var(--mr-text-secondary)]">
                    Expire : {activeReport.rdap.expiresAt || '—'}
                    {typeof activeReport.rdap.daysUntilExpiry === 'number'
                      ? ` (${activeReport.rdap.daysUntilExpiry} j)`
                      : ''}
                  </p>
                  <p className="text-[11px] text-[var(--mr-text-tertiary)]">
                    Scanné le {formatRelativeDate(activeReport.scannedAt)}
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

      {/* Add form */}
      {showAdd && (
        <Card padding="md">
          <form onSubmit={handleAdd} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <div className="sm:col-span-3">
              <Input
                size="sm"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nom (ex. api.monority.dev ou Postgres local)"
                required
              />
            </div>
            <div className="sm:col-span-1">
              <Select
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
              <Select
                size="sm"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={[
                  { value: '', label: 'Projet lié (optionnel)' },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </div>
            <div className="sm:col-span-3">
              <Input
                size="sm"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="URL (https://... ou http://localhost:4173)"
                inputClassName="font-mono"
              />
            </div>
            <div className="sm:col-span-1">
              <Input
                size="sm"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="Port (4173)"
                inputClassName="font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                size="sm"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                title="Date d’expiration du domaine"
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                size="sm"
                value={dockerImage}
                onChange={(e) => setDockerImage(e.target.value)}
                placeholder="Image Docker (ghcr.io/...)"
                inputClassName="font-mono"
              />
            </div>
            <div className="sm:col-span-1">
              <Input
                size="sm"
                value={containerName}
                onChange={(e) => setContainerName(e.target.value)}
                placeholder="Conteneur"
                inputClassName="font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                size="sm"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="Hébergeur / Registrar (Cloudflare, OVH…)"
              />
            </div>
            <div>
              <Button type="submit" size="sm" variant="primary" fullWidth>
                Ajouter
              </Button>
            </div>
            <div className="sm:col-span-6">
              <Input
                size="sm"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes (volume Docker, reverse proxy, DNS…)"
              />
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
          { value: 'local_port', label: 'Ports locaux' },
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
              description="Ajoute un domaine, un port local ou un conteneur Docker à surveiller."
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
                  <th className="px-4 py-2.5 font-medium">Uptime & Latence</th>
                  <th className="px-4 py-2.5 font-medium">SSL & Domaine</th>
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
                      className="transition-colors hover:bg-[var(--mr-bg-sunken)]"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-[var(--mr-text-primary)]">{svc.name}</p>
                        <p className="text-[11px] text-[var(--mr-text-secondary)]">
                          {KIND_LABELS[svc.kind]}
                          {svc.projectId && projectMap.get(svc.projectId)
                            ? ` · ${projectMap.get(svc.projectId)}`
                            : ''}
                          {svc.registrar || svc.provider ? ` · ${svc.registrar || svc.provider}` : ''}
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
                          <span
                            className={
                              conflict
                                ? 'font-semibold text-rose-600 dark:text-rose-400'
                                : 'text-[var(--mr-text-primary)]'
                            }
                          >
                            :{svc.port}
                            {conflict ? ' !' : ''}
                          </span>
                        ) : (
                          <span className="text-[var(--mr-text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!publicHost ? (
                          <span className="text-[var(--mr-text-tertiary)]">Local uniquement</span>
                        ) : history.length === 0 ? (
                          <span className="text-[var(--mr-text-tertiary)]">Non sondé</span>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                              {svc.lastProbeStatus === 'reachable' ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                              )}
                              <span
                                className={
                                  svc.lastProbeStatus === 'reachable'
                                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                    : 'font-medium text-rose-600 dark:text-rose-400'
                                }
                              >
                                {svc.lastProbeCode ? `HTTP ${svc.lastProbeCode}` : 'ERR'}
                              </span>
                              <span className="text-[var(--mr-text-tertiary)]">·</span>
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
                        <div className="space-y-0.5">
                          {sslDays !== null ? (
                            <p
                              className={
                                sslDays <= 14
                                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              <ShieldCheck className="mr-1 inline h-3 w-3 align-[-2px]" />
                              SSL : {sslDays} j
                            </p>
                          ) : null}
                          {expDays !== null ? (
                            <p
                              className={
                                expDays <= 14
                                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                                  : expDays <= 30
                                    ? 'font-medium text-amber-600 dark:text-amber-400'
                                    : 'text-[var(--mr-text-secondary)]'
                              }
                            >
                              Domaine : {expDays < 0 ? 'Expiré' : `${expDays} j`}
                            </p>
                          ) : sslDays === null ? (
                            <span className="text-[var(--mr-text-tertiary)]">—</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {publicHost && (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                iconOnly
                                disabled={scanningDomain}
                                onClick={() => void runDomainScan(publicHost, svc)}
                                title="Scanner DNS, SSL, HTTP et RDAP"
                                aria-label={`Scanner ${svc.name}`}
                                iconLeading={<Radar className="h-3.5 w-3.5" />}
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                iconOnly
                                loading={probing}
                                onClick={() => void probeOne(svc)}
                                title="Sonder l’uptime côté serveur"
                                aria-label={`Sonder ${svc.name}`}
                                iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
                              />
                            </>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            tone="danger"
                            iconOnly
                            onClick={() => onDeleteService(svc.id)}
                            title="Supprimer"
                            aria-label={`Supprimer ${svc.name}`}
                            iconLeading={<Trash2 className="h-3.5 w-3.5" />}
                          />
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
