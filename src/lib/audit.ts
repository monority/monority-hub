import type {
  DependencyCheck,
  DepUpdateKind,
  EnvScope,
  EnvVarEntry,
  HealthStatus,
  ModItem,
  RepoEntry,
  ServiceEntry,
  VulnerabilityInfo,
  VulnSeverity,
} from '../types';
import { isRemoteVersionNewer } from './github';
import { createUniqueId } from './id';

export function safeExternalUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function cleanSemverSpec(spec: string): string {
  const trimmed = spec.trim();
  const match = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(trimmed);
  if (match) return match[1];
  const shortMatch = /(\d+\.\d+)/.exec(trimmed);
  if (shortMatch) return `${shortMatch[1]}.0`;
  return trimmed.replace(/^[\^~>=<\s]+/, '');
}

export function classifySemverDiff(currentSpec: string, latestVersion?: string): DepUpdateKind {
  if (!latestVersion) return 'unknown';
  const curClean = cleanSemverSpec(currentSpec);
  const latClean = cleanSemverSpec(latestVersion);
  const curMatch = /^(\d+)\.(\d+)\.(\d+)/.exec(curClean);
  const latMatch = /^(\d+)\.(\d+)\.(\d+)/.exec(latClean);
  if (!curMatch || !latMatch) {
    return curClean === latClean ? 'up_to_date' : 'unknown';
  }
  const [cMaj, cMin, cPat] = [Number(curMatch[1]), Number(curMatch[2]), Number(curMatch[3])];
  const [lMaj, lMin, lPat] = [Number(latMatch[1]), Number(latMatch[2]), Number(latMatch[3])];
  if (lMaj > cMaj) return 'major';
  if (lMaj < cMaj) return 'up_to_date';
  if (lMin > cMin) return 'minor';
  if (lMin < cMin) return 'up_to_date';
  if (lPat > cPat) return 'patch';
  return 'up_to_date';
}

export function parsePackageJsonDeps(rawJson: string): {
  name?: string;
  version?: string;
  repository?: string;
  homepage?: string;
  deps: DependencyCheck[];
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson) as {
      name?: string;
      version?: string;
      repository?: string | { url?: string };
      homepage?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    const rawRepo =
      typeof parsed.repository === 'string'
        ? parsed.repository
        : parsed.repository && typeof parsed.repository.url === 'string'
          ? parsed.repository.url
          : undefined;

    const deps: DependencyCheck[] = [];
    for (const [name, spec] of Object.entries(parsed.dependencies ?? {})) {
      if (typeof spec !== 'string') continue;
      deps.push({
        name,
        ecosystem: 'npm',
        section: 'dependencies',
        currentSpec: spec,
        currentClean: cleanSemverSpec(spec),
        updateKind: 'unknown',
      });
    }
    for (const [name, spec] of Object.entries(parsed.devDependencies ?? {})) {
      if (typeof spec !== 'string') continue;
      deps.push({
        name,
        ecosystem: 'npm',
        section: 'devDependencies',
        currentSpec: spec,
        currentClean: cleanSemverSpec(spec),
        updateKind: 'unknown',
      });
    }
    return {
      name: parsed.name,
      version: parsed.version,
      repository: rawRepo,
      homepage: typeof parsed.homepage === 'string' ? parsed.homepage : undefined,
      deps,
    };
  } catch {
    return { deps: [], error: 'JSON invalide : vérifie que le contenu est bien un package.json valide.' };
  }
}

const NPM_CACHE_TTL_MS = 10 * 60 * 1000;
const npmLatestCache = new Map<string, { value: string | null; expiresAt: number }>();
const npmInflight = new Map<string, Promise<string | null>>();

export async function fetchNpmLatestVersion(pkgName: string): Promise<string | null> {
  if (!pkgName || pkgName.startsWith('workspace:') || pkgName.startsWith('file:')) return null;

  const now = Date.now();
  const cached = npmLatestCache.get(pkgName);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const pending = npmInflight.get(pkgName);
  if (pending) return pending;

  const req = (async () => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 3500);
    try {
      const encoded = encodeURIComponent(pkgName).replace(/%40/g, '@');
      const res = await fetch(`https://registry.npmjs.org/${encoded}/latest`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        npmLatestCache.set(pkgName, { value: null, expiresAt: Date.now() + 60_000 });
        return null;
      }
      const data = (await res.json()) as { version?: string };
      const value = data.version ? String(data.version) : null;
      npmLatestCache.set(pkgName, { value, expiresAt: Date.now() + NPM_CACHE_TTL_MS });
      return value;
    } catch {
      return null;
    } finally {
      globalThis.clearTimeout(timer);
      npmInflight.delete(pkgName);
    }
  })();

  npmInflight.set(pkgName, req);
  return req;
}

const cratesLatestCache = new Map<string, { value: string | null; expiresAt: number }>();
const cratesInflight = new Map<string, Promise<string | null>>();

export async function fetchCratesIoLatestVersion(crateName: string): Promise<string | null> {
  if (!crateName || !/^[A-Za-z0-9_-]+$/.test(crateName)) return null;

  const now = Date.now();
  const cached = cratesLatestCache.get(crateName);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const pending = cratesInflight.get(crateName);
  if (pending) return pending;

  const req = (async () => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`https://crates.io/api/v1/crates/${encodeURIComponent(crateName)}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        cratesLatestCache.set(crateName, { value: null, expiresAt: Date.now() + 60_000 });
        return null;
      }
      const data = (await res.json()) as {
        crate?: { max_stable_version?: string | null; max_version?: string | null };
      };
      const rawVer = data.crate?.max_stable_version || data.crate?.max_version || null;
      const value = rawVer ? String(rawVer) : null;
      cratesLatestCache.set(crateName, { value, expiresAt: Date.now() + NPM_CACHE_TTL_MS });
      return value;
    } catch {
      return null;
    } finally {
      globalThis.clearTimeout(timer);
      cratesInflight.delete(crateName);
    }
  })();

  cratesInflight.set(crateName, req);
  return req;
}

export async function auditDependenciesAgainstNpm(
  deps: DependencyCheck[],
  onProgress?: (done: number, total: number) => void
): Promise<DependencyCheck[]> {
  const total = deps.length;
  const results: DependencyCheck[] = new Array(total);
  const concurrency = 8;
  let cursor = 0;
  let completed = 0;

  async function worker() {
    while (cursor < total) {
      const idx = cursor;
      cursor += 1;
      const item = deps[idx];
      const ecosystem = item.ecosystem ?? 'npm';
      const skipRegistry =
        item.currentSpec.startsWith('workspace:') ||
        item.currentSpec.startsWith('file:') ||
        item.currentSpec.startsWith('git+') ||
        item.currentSpec.startsWith('http');

      const latest = skipRegistry
        ? null
        : ecosystem === 'crates.io'
          ? await fetchCratesIoLatestVersion(item.name)
          : await fetchNpmLatestVersion(item.name);

      results[idx] = {
        ...item,
        ecosystem,
        latestVersion: latest ?? item.latestVersion,
        updateKind: latest ? classifySemverDiff(item.currentSpec, latest) : item.updateKind,
        checkedAt: new Date().toISOString(),
      };
      completed += 1;
      onProgress?.(completed, total);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, () => worker()));
  return results;
}

function mapOsvSeverity(raw: {
  database_specific?: { severity?: string };
  severity?: Array<{ type?: string; score?: string }>;
}): VulnSeverity {
  const dbSev = raw.database_specific?.severity?.toUpperCase();
  if (dbSev === 'CRITICAL') return 'critical';
  if (dbSev === 'HIGH') return 'high';
  if (dbSev === 'MODERATE' || dbSev === 'MEDIUM') return 'medium';
  if (dbSev === 'LOW') return 'low';
  return 'medium';
}

function extractFixedVersion(raw: {
  affected?: Array<{
    ranges?: Array<{ events?: Array<{ fixed?: string }> }>;
  }>;
}): string | undefined {
  for (const aff of raw.affected ?? []) {
    for (const range of aff.ranges ?? []) {
      for (const evt of range.events ?? []) {
        if (evt.fixed) return evt.fixed;
      }
    }
  }
  return undefined;
}

export async function auditVulnerabilitiesOsv(
  deps: DependencyCheck[]
): Promise<{ deps: DependencyCheck[]; vulnCount: number; error?: string }> {
  const queryableIndices: number[] = [];
  const queries: Array<{ package: { name: string; ecosystem: string }; version: string }> = [];

  deps.forEach((dep, idx) => {
    const clean = cleanSemverSpec(dep.currentClean || dep.currentSpec);
    if (!/^\d+\.\d+\.\d+/.test(clean)) return;
    queryableIndices.push(idx);
    queries.push({
      package: {
        name: dep.name,
        ecosystem: dep.ecosystem === 'crates.io' ? 'crates.io' : 'npm',
      },
      version: clean,
    });
  });

  if (queries.length === 0) {
    return { deps, vulnCount: 0 };
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 8000);
  try {
    const batchRes = await fetch('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries }),
      signal: controller.signal,
    });
    globalThis.clearTimeout(timer);

    if (!batchRes.ok) {
      return { deps, vulnCount: 0, error: `Erreur OSV.dev (${batchRes.status}).` };
    }

    const batchJson = (await batchRes.json()) as {
      results?: Array<{ vulns?: Array<{ id: string; modified?: string }> }>;
    };

    const results = batchJson.results ?? [];
    const uniqueIds = new Set<string>();
    results.forEach((entry) => {
      (entry.vulns ?? []).forEach((v) => uniqueIds.add(v.id));
    });

    const detailMap = new Map<string, VulnerabilityInfo>();
    const idList = Array.from(uniqueIds).slice(0, 40);

    await Promise.all(
      idList.map(async (id) => {
        try {
          const r = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`);
          if (!r.ok) return;
          const d = (await r.json()) as {
            id: string;
            summary?: string;
            details?: string;
            modified?: string;
            database_specific?: { severity?: string };
            severity?: Array<{ type?: string; score?: string }>;
            affected?: Array<{ ranges?: Array<{ events?: Array<{ fixed?: string }> }> }>;
          };
          detailMap.set(id, {
            id: d.id,
            summary: d.summary?.trim() || d.details?.slice(0, 140).trim() || `Vulnérabilité ${d.id}`,
            severity: mapOsvSeverity(d),
            fixedVersion: extractFixedVersion(d),
            url: `https://osv.dev/vulnerability/${encodeURIComponent(d.id)}`,
            modified: d.modified,
          });
        } catch {
          // fallback below
        }
      })
    );

    let vulnCount = 0;
    const updated = deps.map((dep) => ({ ...dep, vulnerabilities: [] as VulnerabilityInfo[] }));

    results.forEach((entry, qIdx) => {
      const targetIdx = queryableIndices[qIdx];
      const rawVulns = entry.vulns ?? [];
      if (rawVulns.length === 0) return;

      const mapped: VulnerabilityInfo[] = rawVulns.map((v) => {
        const detailed = detailMap.get(v.id);
        return (
          detailed ?? {
            id: v.id,
            summary: `Avis de sécurité ${v.id}`,
            severity: 'medium',
            url: `https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`,
            modified: v.modified,
          }
        );
      });
      vulnCount += mapped.length;
      updated[targetIdx] = {
        ...updated[targetIdx],
        vulnerabilities: mapped,
        checkedAt: new Date().toISOString(),
      };
    });

    return { deps: updated, vulnCount };
  } catch {
    return { deps, vulnCount: 0, error: 'Impossible de joindre api.osv.dev.' };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function detectPortConflicts(services: ServiceEntry[]): Map<number, ServiceEntry[]> {
  const byPort = new Map<number, ServiceEntry[]>();
  for (const svc of services) {
    if (!svc.port || svc.port <= 0) continue;
    const list = byPort.get(svc.port) ?? [];
    list.push(svc);
    byPort.set(svc.port, list);
  }
  const conflicts = new Map<number, ServiceEntry[]>();
  for (const [port, list] of byPort.entries()) {
    if (list.length > 1) conflicts.set(port, list);
  }
  return conflicts;
}

export interface ParsedEnvLine {
  key: string;
  value: string;
  comment?: string;
}

const SECRET_KEY_RE = /(TOKEN|SECRET|KEY|PASSWORD|PASS|PRIVATE|AUTH|DSN|WEBHOOK|COOKIE|CERT)/i;

export function isLikelySecretKey(key: string): boolean {
  return SECRET_KEY_RE.test(key);
}

export function parseEnvFileContent(raw: string): ParsedEnvLine[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: ParsedEnvLine[] = [];
  let pendingComment = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      pendingComment = '';
      continue;
    }
    if (trimmed.startsWith('#')) {
      pendingComment = trimmed.replace(/^#+\s*/, '');
      continue;
    }
    const clean = trimmed.replace(/^export\s+/, '');
    const eqIdx = clean.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = clean.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = clean.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    out.push({
      key,
      value,
      comment: pendingComment || undefined,
    });
    pendingComment = '';
  }

  return out;
}

export function mergeParsedEnvVars(
  existing: EnvVarEntry[],
  parsed: ParsedEnvLine[],
  projectId: string,
  scope: EnvScope,
  fromTemplateOnly: boolean
): EnvVarEntry[] {
  const now = new Date().toISOString();
  const next = [...existing];

  for (const item of parsed) {
    const matchIdx = next.findIndex(
      (e) => e.projectId === projectId && e.scope === scope && e.key === item.key
    );
    const hasRealValue =
      !fromTemplateOnly &&
      item.value.length > 0 &&
      !/^(your_|changeme|xxx|replace_me|<.*>|\.\.\.)$/i.test(item.value);

    if (matchIdx >= 0) {
      const prev = next[matchIdx];
      next[matchIdx] = {
        ...prev,
        value: hasRealValue ? item.value : prev.value,
        configured: hasRealValue ? true : prev.configured,
        note: item.comment || prev.note,
        updatedAt: now,
      };
    } else {
      next.push({
        id: createUniqueId(`env-${projectId}-${scope}-${item.key}`),
        projectId,
        key: item.key,
        value: hasRealValue ? item.value : '',
        scope,
        required: true,
        isSecret: isLikelySecretKey(item.key),
        configured: hasRealValue,
        note: item.comment,
        updatedAt: now,
      });
    }
  }

  return next;
}

export function formatEnvExport(entries: EnvVarEntry[], includeSecrets: boolean): string {
  const lines: string[] = [];
  for (const entry of entries) {
    if (entry.note) {
      lines.push(`# ${entry.note}`);
    }
    const val = includeSecrets || !entry.isSecret ? entry.value : '';
    const needsQuotes = /\s|#/.test(val);
    lines.push(`${entry.key}=${needsQuotes ? `"${val}"` : val}`);
  }
  return `${lines.join('\n')}\n`;
}

export type ProjectHealthIssueKind =
  | 'cve'
  | 'missing_env'
  | 'major_deps'
  | 'outdated_deps'
  | 'version_behind'
  | 'sync_error';

export interface ProjectHealthIssue {
  kind: ProjectHealthIssueKind;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  actionLabel: string;
  target: 'dependencies' | 'env' | 'pc-sync' | 'sync' | 'github-auth';
}

export function computeProjectHealth(
  project: RepoEntry,
  envVars: EnvVarEntry[]
): {
  status: HealthStatus;
  reasons: string[];
  issues: ProjectHealthIssue[];
  majorDeps: number;
  outdatedDeps: number;
  vulnCount: number;
  missingEnv: number;
} {
  const reasons: string[] = [];
  const issues: ProjectHealthIssue[] = [];
  const deps = project.dependencies ?? [];
  const majorDeps = deps.filter((d) => d.updateKind === 'major').length;
  const outdatedDeps = deps.filter(
    (d) => d.updateKind === 'major' || d.updateKind === 'minor' || d.updateKind === 'patch'
  ).length;
  const vulnCount = deps.reduce((acc, d) => acc + (d.vulnerabilities?.length ?? 0), 0);
  const projectEnv = envVars.filter((e) => e.projectId === project.id);
  const missingEnvList = projectEnv.filter((e) => e.required && !e.configured);
  const missingEnv = missingEnvList.length;

  if (vulnCount > 0) {
    const label = `${vulnCount} vulnérabilité${vulnCount > 1 ? 's' : ''} CVE détectée${vulnCount > 1 ? 's' : ''}`;
    reasons.push(label);
    const affectedNames = deps
      .filter((d) => (d.vulnerabilities?.length ?? 0) > 0)
      .slice(0, 3)
      .map((d) => d.name)
      .join(', ');
    issues.push({
      kind: 'cve',
      severity: 'critical',
      title: label,
      detail: affectedNames
        ? `Paquets concernés : ${affectedNames}. Consulte les correctifs OSV.dev.`
        : 'Faille signalée par OSV.dev dans les dépendances.',
      actionLabel: 'Voir les CVE',
      target: 'dependencies',
    });
  }

  if (missingEnv > 0) {
    const label = `${missingEnv} variable${missingEnv > 1 ? 's' : ''} .env requise${missingEnv > 1 ? 's' : ''} manquante${missingEnv > 1 ? 's' : ''}`;
    reasons.push(label);
    const keyPreview = missingEnvList
      .slice(0, 3)
      .map((e) => `${e.key} (${e.scope})`)
      .join(', ');
    issues.push({
      kind: 'missing_env',
      severity: 'warning',
      title: label,
      detail: `Clés à renseigner dans le coffre : ${keyPreview}${missingEnv > 3 ? '…' : ''}.`,
      actionLabel: 'Compléter .env',
      target: 'env',
    });
  }

  if (majorDeps > 0) {
    const label = `${majorDeps} mise${majorDeps > 1 ? 's' : ''} à jour majeure${majorDeps > 1 ? 's' : ''} de dépendance`;
    reasons.push(label);
    const majorNames = deps
      .filter((d) => d.updateKind === 'major')
      .slice(0, 3)
      .map((d) => `${d.name} → ${d.latestVersion ?? ''}`.trim())
      .join(', ');
    issues.push({
      kind: 'major_deps',
      severity: 'warning',
      title: label,
      detail: majorNames
        ? `Mises à jour majeures disponibles : ${majorNames}${majorDeps > 3 ? '…' : ''}.`
        : 'Des paquets ont une nouvelle version majeure.',
      actionLabel: 'Voir dépendances',
      target: 'dependencies',
    });
  } else if (outdatedDeps > 0) {
    const label = `${outdatedDeps} dépendance${outdatedDeps > 1 ? 's' : ''} à mettre à jour`;
    reasons.push(label);
    issues.push({
      kind: 'outdated_deps',
      severity: 'info',
      title: label,
      detail: 'Des correctifs mineurs ou patch sont disponibles sur npm / crates.io.',
      actionLabel: 'Voir dépendances',
      target: 'dependencies',
    });
  }

  if (
    project.installedVersion &&
    project.latestVersion &&
    project.latestVersion !== '—' &&
    isRemoteVersionNewer(project.installedVersion, project.latestVersion)
  ) {
    const label = `Version PC (${project.installedVersion}) en retard sur GitHub (${project.latestVersion})`;
    reasons.push(label);
    issues.push({
      kind: 'version_behind',
      severity: 'info',
      title: label,
      detail: 'Une version plus récente existe sur GitHub — pense à faire un git pull ou une mise à jour.',
      actionLabel: 'Comparer PC/GitHub',
      target: 'pc-sync',
    });
  }

  if (typeof project.syncError === 'string' && project.syncError.trim().length > 0) {
    const errText = project.syncError.trim();
    const lowerErr = errText.toLowerCase();
    reasons.push(errText);
    const needsAuth =
      lowerErr.includes('token') ||
      lowerErr.includes('privé') ||
      lowerErr.includes('401') ||
      lowerErr.includes('403');
    issues.push({
      kind: 'sync_error',
      severity: 'warning',
      title: 'Synchronisation GitHub en échec',
      detail: errText,
      actionLabel: needsAuth ? 'Connexion GitHub' : 'Réessayer sync',
      target: needsAuth ? 'github-auth' : 'sync',
    });
  }

  if (project.manualStatus) {
    return { status: project.manualStatus, reasons, issues, majorDeps, outdatedDeps, vulnCount, missingEnv };
  }

  if (vulnCount > 0 || missingEnv > 0 || majorDeps > 0 || project.syncError) {
    return { status: 'attention', reasons, issues, majorDeps, outdatedDeps, vulnCount, missingEnv };
  }
  if (
    outdatedDeps > 0 ||
    (project.installedVersion &&
      project.latestVersion !== '—' &&
      isRemoteVersionNewer(project.installedVersion, project.latestVersion))
  ) {
    return { status: 'update_available', reasons, issues, majorDeps, outdatedDeps, vulnCount, missingEnv };
  }
  if (project.latestVersion && project.latestVersion !== '—') {
    return { status: 'up_to_date', reasons, issues, majorDeps, outdatedDeps, vulnCount, missingEnv };
  }
  return { status: 'unknown', reasons, issues, majorDeps, outdatedDeps, vulnCount, missingEnv };
}

export function computeModStatus(mod: ModItem): HealthStatus {
  if (!mod.enabled) return 'unknown';
  if (!mod.latestVersion || mod.latestVersion === '—') return 'unknown';
  if (isRemoteVersionNewer(mod.installedVersion, mod.latestVersion)) {
    return 'update_available';
  }
  return 'up_to_date';
}

export function daysUntil(isoDate?: string): number | null {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export type PcGitHubStatus =
  | 'synced'
  | 'pc_behind'
  | 'pc_ahead'
  | 'local_only'
  | 'not_scanned_locally'
  | 'github_unreleased';

export interface PcGitHubComparison {
  status: PcGitHubStatus;
  label: string;
  detail: string;
  localVersion: string | null;
  githubVersion: string | null;
  hasLocalData: boolean;
  hasGitHubRepo: boolean;
  localEnvCount: number;
  localDepsCount: number;
}

export function compareProjectLocalVsGitHub(
  project: RepoEntry,
  envVars: EnvVarEntry[]
): PcGitHubComparison {
  const localVersion =
    typeof project.installedVersion === 'string' && project.installedVersion.trim() && project.installedVersion.trim() !== '—'
      ? project.installedVersion.trim()
      : null;
  const githubVersion =
    typeof project.latestVersion === 'string' && project.latestVersion.trim() && project.latestVersion.trim() !== '—'
      ? project.latestVersion.trim()
      : null;
  const hasLocalData = Boolean(localVersion || project.localPath || project.localScannedAt);
  const hasGitHubRepo = Boolean(typeof project.repo === 'string' && project.repo.trim().length > 0);
  const localEnvCount = envVars.filter((e) => e.projectId === project.id).length;
  const localDepsCount = project.localDepsCount ?? project.dependencies?.length ?? 0;

  if (!hasGitHubRepo) {
    return {
      status: 'local_only',
      label: 'Uniquement sur PC',
      detail: project.localPath
        ? `Dossier local ${project.localPath} sans dépôt GitHub lié.`
        : 'Projet suivi en local uniquement (aucun dépôt GitHub associé).',
      localVersion,
      githubVersion,
      hasLocalData,
      hasGitHubRepo,
      localEnvCount,
      localDepsCount,
    };
  }

  if (!localVersion && !project.localScannedAt) {
    return {
      status: 'not_scanned_locally',
      label: 'Non scanné sur PC',
      detail: 'Scanne le dossier local du projet pour comparer sa version et ses fichiers .env avec GitHub.',
      localVersion,
      githubVersion,
      hasLocalData,
      hasGitHubRepo,
      localEnvCount,
      localDepsCount,
    };
  }

  if (!githubVersion) {
    return {
      status: 'github_unreleased',
      label: 'Sans release GitHub',
      detail: project.syncError
        ? `GitHub inaccessible (${project.syncError}).`
        : 'Aucune release ou version publiée détectée sur GitHub.',
      localVersion,
      githubVersion,
      hasLocalData,
      hasGitHubRepo,
      localEnvCount,
      localDepsCount,
    };
  }

  if (!localVersion) {
    return {
      status: 'not_scanned_locally',
      label: 'Version PC inconnue',
      detail: `Dossier scanné mais sans numéro de version détecté (GitHub : ${githubVersion}).`,
      localVersion,
      githubVersion,
      hasLocalData,
      hasGitHubRepo,
      localEnvCount,
      localDepsCount,
    };
  }

  if (isRemoteVersionNewer(localVersion, githubVersion)) {
    return {
      status: 'pc_behind',
      label: 'PC en retard',
      detail: `Ton PC est en ${localVersion} alors que GitHub affiche ${githubVersion} (git pull ou MAJ requise).`,
      localVersion,
      githubVersion,
      hasLocalData,
      hasGitHubRepo,
      localEnvCount,
      localDepsCount,
    };
  }

  if (isRemoteVersionNewer(githubVersion, localVersion)) {
    return {
      status: 'pc_ahead',
      label: 'PC en avance',
      detail: `Ton PC est en ${localVersion} devant GitHub (${githubVersion}) — release à publier.`,
      localVersion,
      githubVersion,
      hasLocalData,
      hasGitHubRepo,
      localEnvCount,
      localDepsCount,
    };
  }

  return {
    status: 'synced',
    label: 'Synchronisé',
    detail: `Version identique sur ton PC et sur GitHub (${localVersion}).`,
    localVersion,
    githubVersion,
    hasLocalData,
    hasGitHubRepo,
    localEnvCount,
    localDepsCount,
  };
}

