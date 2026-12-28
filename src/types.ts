export interface ReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  downloadCount?: number;
}

export interface AppRelease {
  id: string;
  tag: string;
  title: string;
  publishedAt: string;
  body: string;
  prerelease: boolean;
  htmlUrl?: string;
  assets: ReleaseAsset[];
}

export type ItemCategory = 'app' | 'library' | 'mod' | 'tool' | 'site';

export type HealthStatus = 'up_to_date' | 'update_available' | 'attention' | 'unknown';

export type DepUpdateKind = 'up_to_date' | 'patch' | 'minor' | 'major' | 'unknown';

export type DepEcosystem = 'npm' | 'crates.io';

export type VulnSeverity = 'critical' | 'high' | 'medium' | 'low' | 'unknown';

export interface VulnerabilityInfo {
  id: string;
  summary: string;
  severity: VulnSeverity;
  fixedVersion?: string;
  url: string;
  modified?: string;
}

export interface DependencyCheck {
  name: string;
  ecosystem?: DepEcosystem;
  section: 'dependencies' | 'devDependencies';
  currentSpec: string;
  currentClean: string;
  latestVersion?: string;
  updateKind: DepUpdateKind;
  vulnerabilities?: VulnerabilityInfo[];
  checkedAt?: string;
}

export type EnvScope = 'dev' | 'prod' | 'staging' | 'local';

export interface EnvVarEntry {
  id: string;
  projectId: string;
  key: string;
  value: string;
  scope: EnvScope;
  required: boolean;
  isSecret: boolean;
  configured: boolean;
  note?: string;
  updatedAt: string;
}

export interface Modpack {
  id: string;
  name: string;
  game: string;
  gameVersion: string;
  loader: string;
  notes?: string;
}

export interface ModItem {
  id: string;
  name: string;
  gameOrHost: string;
  platform: 'Modrinth' | 'CurseForge' | 'Nexus' | 'GitHub' | 'Steam Workshop' | 'Local';
  modpackId?: string;
  modrinthSlug?: string;
  supportedGameVersions?: string[];
  installedVersion: string;
  latestVersion: string;
  sourceUrl?: string;
  notes?: string;
  lastCheckedAt?: string;
  enabled: boolean;
}

export interface WatchItem {
  id: string;
  title: string;
  kind: 'token' | 'domain' | 'release' | 'dependency' | 'task';
  projectId?: string;
  dueDate?: string; // YYYY-MM-DD
  done: boolean;
  notes?: string;
}

export type ServiceKind = 'domain' | 'web_app' | 'api' | 'local_port' | 'docker' | 'database';

export type ServiceProbeStatus = 'reachable' | 'opaque' | 'unreachable' | 'unchecked';

export interface UptimeSample {
  checkedAt: string;
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  error?: string;
}

export interface DomainScanReport {
  domain: string;
  apexDomain: string;
  scannedAt: string;
  dns: {
    a: string[];
    aaaa: string[];
    cname: string[];
    mx: string[];
    ns: string[];
    txt: string[];
    hasSpf: boolean;
    hasDmarc: boolean;
  };
  tls: {
    valid: boolean;
    authorized: boolean;
    subject?: string;
    issuer?: string;
    validFrom?: string;
    validTo?: string;
    daysRemaining?: number;
    protocol?: string | null;
    san?: string[];
    error?: string;
  };
  http: {
    ok: boolean;
    statusCode: number;
    finalUrl?: string;
    latencyMs: number;
    redirects: Array<{ url: string; status: number }>;
    serverHeader?: string;
    securityHeaders: {
      hsts: boolean;
      csp: boolean;
      xContentTypeOptions: boolean;
      xFrameOptions: boolean;
      referrerPolicy: boolean;
    };
    securityScore: number;
    error?: string;
  };
  rdap: {
    registrar?: string;
    registeredAt?: string;
    expiresAt?: string;
    daysUntilExpiry?: number;
    status?: string[];
    error?: string;
  };
}

export interface ServiceEntry {
  id: string;
  name: string;
  kind: ServiceKind;
  projectId?: string;
  url?: string;
  port?: number;
  dockerImage?: string;
  containerName?: string;
  expiresAt?: string; // YYYY-MM-DD (domain renewal)
  sslExpiresAt?: string; // YYYY-MM-DD (TLS cert expiry)
  sslIssuer?: string;
  registrar?: string;
  provider?: string;
  notes?: string;
  lastProbeStatus?: ServiceProbeStatus;
  lastProbeCode?: number;
  lastProbeMs?: number;
  lastProbedAt?: string;
  uptimeHistory?: UptimeSample[];
}

export type RunbookCategory = 'build' | 'release' | 'docker' | 'dev' | 'maintenance';

export interface RunbookCommand {
  id: string;
  title: string;
  command: string;
  category: RunbookCategory;
  projectId?: string;
  notes?: string;
  pinned?: boolean;
}

export type ReleaseStage = 'prep' | 'build' | 'publish' | 'synced';

export interface ReleaseChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface ReleaseBoardState {
  targetVersion: string;
  stage: ReleaseStage;
  checklist: ReleaseChecklistItem[];
  updatedAt: string;
}

export interface LocalGitSnapshot {
  branch?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  dirtyCount: number;
  modifiedFiles?: string[];
  lastCommitHash?: string;
  lastCommitSubject?: string;
  lastCommitDate?: string;
  checkedAt: string;
}

export interface RepoEntry {
  id: string;
  slug: string;
  name: string;
  category: ItemCategory;
  repo: string; // owner/repo (optional for local-only projects)
  isPrivate?: boolean;
  releaseRepo?: string; // optional public releases repo
  npmPackage?: string; // optional npm package name
  summary: string;
  homepage?: string;
  localPath?: string;
  localScannedAt?: string;
  localDepsCount?: number;
  gitBranch?: string;
  localGit?: LocalGitSnapshot;
  installedVersion?: string;
  latestVersion: string;
  releaseUrl?: string;
  publishedAt?: string;
  pushedAt?: string;
  licenseSpdx: string;
  licenseText: string;
  docPath: string; // e.g. README.md
  docMarkdown: string;
  releases: AppRelease[];
  dependencies?: DependencyCheck[];
  depsCheckedAt?: string;
  cveCheckedAt?: string;
  envTemplateKeys?: string[];
  notes?: string;
  manualStatus?: HealthStatus;
  pinned?: boolean;
  releaseBoard?: ReleaseBoardState;
  lastSyncedAt?: string;
  syncError?: string;
  isExample?: boolean;
}

export interface HubRepoConfig {
  repoName: string;
  title: string;
  description: string;
  owner: string;
  localWorkspacePath?: string;
  enableDailyCron: boolean;
  cronHourUtc: number;
  syncDocs: boolean;
  syncLicenses: boolean;
  generateReleasesLog: boolean;
  enableWebhookDispatch: boolean;
}

export interface GeneratedRepoFile {
  path: string;
  content: string;
  kind: 'markdown' | 'json' | 'yaml' | 'javascript' | 'text';
  editableAppId?: string;
  editableField?: 'docMarkdown' | 'licenseText';
}

export type ActiveSection = 'overview' | 'projects' | 'services' | 'env' | 'tools';

export type ProjectDetailTab = 'overview' | 'dependencies' | 'env' | 'docs';

export type ToolsTab = 'runbooks' | 'watchlist';

export type ConsoleSource = 'sync' | 'git' | 'command' | 'services' | 'system';

export type ConsoleLevel = 'info' | 'success' | 'warning' | 'error';

export interface ConsoleEntry {
  id: string;
  timestamp: string;
  source: ConsoleSource;
  level: ConsoleLevel;
  title: string;
  projectId?: string;
  projectName?: string;
  command?: string;
  output?: string;
  durationMs?: number;
  exitCode?: number;
  fallbackCopyCommand?: string;
}

export type SyncStepKind = 'full' | 'github' | 'local' | 'deps' | 'cve' | 'env' | 'git_fetch' | 'git_pull';

export type GitHubTokenSource = 'vault' | 'env' | 'none';

export interface GitHubRateLimitInfo {
  remaining?: number;
  limit?: number;
  resetAt?: string;
}

export interface GitHubConnectionStatus {
  configured: boolean;
  source: GitHubTokenSource;
  valid?: boolean;
  login?: string;
  avatarUrl?: string;
  rateLimitRemaining?: number;
  rateLimitLimit?: number;
  rateLimitResetAt?: string;
  error?: string;
}
