import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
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

  // Domain scanner state
  const [scanInput, setScanInput] = useState('monority.dev');
  const [scanningDomain, setScanningDomain] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [activeScanDomain, setActiveScanDomain] = useState<string | null>(() => {
    const keys = Object.keys(domainScans);
    return keys[0] ?? null;
  });

  // Add form state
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

    // Auto-enrich matching service row with real TLS / RDAP / HTTP data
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
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Services, Domaines, Uptime & Docker
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Scanner serveur DNS / SSL / HTTP / RDAP, historique d’uptime multi-appareils, ports locaux et Docker.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={probingAll}
            onClick={() => void handleProbeAll()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <Activity className={`h-3.5 w-3.5 ${probingAll ? 'animate-spin' : ''}`} />
            <span>{probingAll ? 'Sonde serveur…' : 'Tout sonder (serveur)'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter un service</span>
          </button>
        </div>
      </div>

      {/* Real Server-Side Domain Scanner */}
      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Radar className="h-4 w-4 text-zinc-500" />
              <span>Scanner de domaine (DNS · Certificat SSL · HTTP · RDAP)</span>
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Interroge directement les DNS, le handshake TLS port 443, les en-têtes de sécurité et le registrar depuis le serveur.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runDomainScan(scanInput);
            }}
            className="flex w-full gap-2 sm:w-auto"
          >
            <input
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="monority.dev ou mory.monority.dev"
              className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs text-zinc-900 sm:w-64 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={scanningDomain || !scanInput.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {scanningDomain ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Radar className="h-3.5 w-3.5" />
              )}
              <span>{scanningDomain ? 'Scan…' : 'Scanner'}</span>
            </button>
          </form>
        </div>

        {/* Quick history switcher */}
        {cachedDomainKeys.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-400">Derniers scans :</span>
            {cachedDomainKeys.map((dom) => (
              <button
                key={dom}
                type="button"
                onClick={() => {
                  setActiveScanDomain(dom);
                  setScanInput(dom);
                }}
                className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                  activeScanDomain === dom
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
                }`}
              >
                {dom}
              </button>
            ))}
          </div>
        )}

        {scanError && (
          <div className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {scanError}
          </div>
        )}

        {activeReport && (
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-zinc-200 pt-4 md:grid-cols-2 lg:grid-cols-4 dark:border-zinc-800">
            {/* TLS / SSL */}
            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">Certificat SSL / TLS</p>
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
                  <p className="text-zinc-600 dark:text-zinc-400">
                    Émetteur : {activeReport.tls.issuer || '—'}
                  </p>
                  <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {activeReport.tls.protocol || 'TLS'} · Expire{' '}
                    {activeReport.tls.validTo ? activeReport.tls.validTo.slice(0, 10) : '—'}
                  </p>
                </>
              )}
            </div>

            {/* HTTP & Security Headers */}
            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                HTTP & En-têtes sécurité
              </p>
              <p
                className={`font-mono tabular-nums font-medium ${
                  activeReport.http.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                HTTP {activeReport.http.statusCode || 'ERR'} · {activeReport.http.latencyMs} ms
              </p>
              <p className="text-zinc-600 dark:text-zinc-400">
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
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-zinc-400 dark:text-zinc-500'
                    }
                  >
                    {ok ? '✓' : '×'} {lbl}
                  </span>
                ))}
              </div>
            </div>

            {/* DNS */}
            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">Enregistrements DNS</p>
              <p className="truncate font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                A : {activeReport.dns.a.join(', ') || '—'}
              </p>
              {activeReport.dns.cname.length > 0 && (
                <p className="truncate font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                  CNAME : {activeReport.dns.cname.join(', ')}
                </p>
              )}
              <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                NS : {activeReport.dns.ns.slice(0, 2).join(', ') || '—'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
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

            {/* RDAP */}
            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                Registrar & Expiration (RDAP)
              </p>
              {activeReport.rdap.error ? (
                <p className="text-zinc-500 dark:text-zinc-400">{activeReport.rdap.error}</p>
              ) : (
                <>
                  <p className="text-zinc-700 dark:text-zinc-300">
                    {activeReport.rdap.registrar || 'Registrar non publié'}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-zinc-600 dark:text-zinc-400">
                    Expire : {activeReport.rdap.expiresAt || '—'}
                    {typeof activeReport.rdap.daysUntilExpiry === 'number'
                      ? ` (${activeReport.rdap.daysUntilExpiry} j)`
                      : ''}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Scanné le {formatRelativeDate(activeReport.scannedAt)}
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Port conflict alert */}
      {portConflicts.size > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Conflit de port local détecté</span>
          </div>
          <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
            {Array.from(portConflicts.entries()).map(([p, list]) => (
              <li key={p}>
                Port :{p} partagé par {list.map((s) => s.name).join(' et ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Add form */}
      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-6 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom (ex. api.monority.dev ou Postgres local)"
            required
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-3 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ServiceKind)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-1 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {(Object.keys(KIND_LABELS) as ServiceKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="">Projet lié (optionnel)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="URL (https://... ou http://localhost:3000)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-3 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <input
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value)}
            placeholder="Port (ex. 3000)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-1 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <input
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            title="Date d’expiration du domaine"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />

          <input
            type="text"
            value={dockerImage}
            onChange={(e) => setDockerImage(e.target.value)}
            placeholder="Image Docker (ex. ghcr.io/monority/monomory:latest)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <input
            type="text"
            value={containerName}
            onChange={(e) => setContainerName(e.target.value)}
            placeholder="Nom conteneur"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-1 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <input
            type="text"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            placeholder="Hébergeur / Registrar (Cloudflare, OVH…)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <button
            type="submit"
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Ajouter
          </button>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (volume Docker, reverse proxy, DNS…)"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-6 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </form>
      )}

      {/* Kind filter segmented bar */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
        {(
          [
            ['all', `Tout (${services.length})`],
            ['domain', 'Domaines'],
            ['web_app', 'Apps Web'],
            ['local_port', 'Ports locaux'],
            ['docker', 'Docker'],
            ['database', 'Bases'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setKindFilter(k)}
            className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              kindFilter === k
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Services & Uptime table */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Server className="h-6 w-6 text-zinc-400" />
            <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Aucun service dans cette catégorie
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Service</th>
                  <th className="px-4 py-2.5 font-medium">Cible / Docker</th>
                  <th className="px-4 py-2.5 font-medium">Port</th>
                  <th className="px-4 py-2.5 font-medium">Uptime & Latence</th>
                  <th className="px-4 py-2.5 font-medium">SSL & Domaine</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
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

                  return (
                    <tr key={svc.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                      <td className="px-4 py-3">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100">{svc.name}</p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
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
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-zinc-800 underline-offset-2 hover:underline dark:text-zinc-200"
                          >
                            <Globe className="h-3 w-3 shrink-0 text-zinc-400" />
                            <span className="max-w-[200px] truncate">{svc.url}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-zinc-400">—</span>
                        )}
                        {svc.dockerImage && (
                          <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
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
                                : 'text-zinc-700 dark:text-zinc-300'
                            }
                          >
                            :{svc.port}
                            {conflict ? ' !' : ''}
                          </span>
                        ) : (
                          <span className="text-zinc-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!publicHost ? (
                          <span className="text-zinc-400">Local uniquement</span>
                        ) : history.length === 0 ? (
                          <span className="text-zinc-400">Non sondé</span>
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
                                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                    : 'font-medium text-rose-600 dark:text-rose-400'
                                }
                              >
                                {svc.lastProbeCode ? `HTTP ${svc.lastProbeCode}` : 'ERR'}
                              </span>
                              <span className="text-zinc-400">·</span>
                              <span className="text-zinc-700 dark:text-zinc-300">
                                {uptimePct}%
                              </span>
                              <span className="text-zinc-400">·</span>
                              <span className="text-zinc-500 dark:text-zinc-400">
                                {avgMs} ms
                              </span>
                            </div>
                            {/* Compact uptime sparkline bars */}
                            <div className="flex h-3.5 items-end gap-0.5">
                              {history.slice(-20).map((sample, i) => (
                                <span
                                  key={`${sample.checkedAt}-${i}`}
                                  title={`${formatRelativeDate(sample.checkedAt)} · HTTP ${sample.statusCode || 'ERR'} · ${sample.latencyMs} ms`}
                                  className={`w-1.5 rounded-[1px] ${
                                    sample.ok
                                      ? 'h-3.5 bg-emerald-500/85 dark:bg-emerald-400/80'
                                      : 'h-2.5 bg-rose-500 dark:bg-rose-400'
                                  }`}
                                />
                              ))}
                            </div>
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
                                  : 'text-emerald-700 dark:text-emerald-400'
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
                                    : 'text-zinc-600 dark:text-zinc-400'
                              }
                            >
                              Domaine : {expDays < 0 ? `Expiré` : `${expDays} j`}
                            </p>
                          ) : sslDays === null ? (
                            <span className="text-zinc-400">—</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {publicHost && (
                            <>
                              <button
                                type="button"
                                disabled={scanningDomain}
                                onClick={() => void runDomainScan(publicHost, svc)}
                                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-45 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                                title="Scanner DNS, SSL, HTTP et RDAP"
                              >
                                <Radar className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={probing}
                                onClick={() => void probeOne(svc)}
                                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-45 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                                title="Sonder l’uptime côté serveur"
                              >
                                {probing ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteService(svc.id)}
                            className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            title="Supprimer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
