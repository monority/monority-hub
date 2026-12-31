import type { AppRelease, GitHubRateLimitInfo, ReleaseAsset } from '../types';
import { hasActiveSessionToken, proxyGitHubApi } from './apiClient';

const GITHUB_API_BASE = 'https://api.github.com';
const REPO_SLUG_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

let rateLimitListener: ((info: GitHubRateLimitInfo) => void) | null = null;

export function setGitHubRateLimitListener(
  listener: ((info: GitHubRateLimitInfo) => void) | null
): void {
  rateLimitListener = listener;
}

export interface GitHubImportResult {
  repoSlug: string;
  name: string;
  description: string;
  homepage?: string;
  isPrivate: boolean;
  stars: number;
  language?: string;
  topics: string[];
  defaultBranch: string;
  latestVersion: string;
  releases: AppRelease[];
  readmeMarkdown?: string;
  licenseSpdx?: string;
  licenseText?: string;
  licenseUrl?: string;
  pushedAt?: string;
}

export interface GitHubSyncResult {
  repoSlug: string;
  isPrivate: boolean;
  stars: number;
  defaultBranch: string;
  latestVersion?: string;
  releases: AppRelease[];
  readmeMarkdown?: string;
  licenseSpdx?: string;
  licenseText?: string;
  licenseUrl?: string;
  syncedAt: string;
}

export function parseGitHubRepo(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Handle git@github.com:owner/repo.git, ssh://git@github.com/owner/repo.git,
  // git+https://github.com/owner/repo.git, https://user@github.com/owner/repo, etc.
  const ghUrlMatch =
    /github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(trimmed);
  if (ghUrlMatch) {
    const slug = ghUrlMatch[1].replace(/\.git$/i, '');
    return REPO_SLUG_REGEX.test(slug) ? slug : null;
  }

  let candidate = trimmed
    .replace(/^github:/i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = candidate.split('/').filter(Boolean);
  if (parts.length < 2) return null;

  candidate = `${parts[0]}/${parts[1]}`;
  return REPO_SLUG_REGEX.test(candidate) ? candidate : null;
}

export function decodeBase64Utf8(base64Content: string): string {
  try {
    const clean = base64Content.replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

export function normalizeVersion(version?: string): string {
  if (typeof version !== 'string' || !version) return '';
  return version.trim().replace(/^v/i, '').toLowerCase();
}

export function isRemoteVersionNewer(currentVersion: string, remoteVersion?: string): boolean {
  if (!remoteVersion) return false;
  const cur = normalizeVersion(currentVersion);
  const rem = normalizeVersion(remoteVersion);
  if (!rem) return false;
  if (!cur) return true;
  if (cur === rem) return false;

  const curParts = cur.split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10));
  const remParts = rem.split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10));

  if (curParts.every((n) => !Number.isNaN(n)) && remParts.every((n) => !Number.isNaN(n))) {
    const maxLen = Math.max(curParts.length, remParts.length);
    for (let i = 0; i < maxLen; i += 1) {
      const a = curParts[i] ?? 0;
      const b = remParts[i] ?? 0;
      if (b > a) return true;
      if (b < a) return false;
    }
  }

  return cur !== rem;
}

function mapGitHubHttpError(status: number, remaining?: number): string {
  if (status === 401) {
    return 'Token GitHub invalide ou expiré — vérifie-le dans Connexion GitHub.';
  }
  if (status === 404) {
    return 'Dépôt introuvable ou token sans accès à ce dépôt privé.';
  }
  if (status === 403) {
    if (remaining === 0) {
      return 'Quota API GitHub atteint — vérifie la réinitialisation dans Connexion GitHub.';
    }
    return 'Accès refusé par GitHub (vérifie les permissions lecture du token).';
  }
  return `Erreur GitHub (${status}).`;
}

async function fetchGitHubJson<T>(path: string): Promise<{ data: T | null; status: number; error?: string }> {
  // Always route through the authenticated backend proxy (Web Express or Rust Tauri) when unlocked
  if (hasActiveSessionToken()) {
    const proxyRes = await proxyGitHubApi<T>(path);
    if (proxyRes.data) {
      const { status, data, rateLimit } = proxyRes.data;
      if (rateLimit && (rateLimit.remaining !== undefined || rateLimit.limit !== undefined)) {
        rateLimitListener?.(rateLimit);
      }
      if (status >= 200 && status < 300) {
        return { data, status };
      }
      return {
        data: null,
        status,
        error: mapGitHubHttpError(status, rateLimit?.remaining),
      };
    }

    return {
      data: null,
      status: proxyRes.status,
      error: proxyRes.error || 'Impossible de joindre le proxy GitHub.',
    };
  }

  // Fallback for standalone/unauthenticated contexts (e.g. unit tests)
  try {
    const response = await fetch(`${GITHUB_API_BASE}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });

    const remainingRaw = response.headers.get('x-ratelimit-remaining');
    const remaining =
      remainingRaw !== null && /^\d+$/.test(remainingRaw) ? Number.parseInt(remainingRaw, 10) : undefined;

    if (!response.ok) {
      return { data: null, status: response.status, error: mapGitHubHttpError(response.status, remaining) };
    }

    const data = (await response.json()) as T;
    return { data, status: response.status };
  } catch {
    return { data: null, status: 0, error: 'Impossible de joindre api.github.com. Vérifie la connexion réseau.' };
  }
}

interface RawGitHubRepo {
  name: string;
  full_name: string;
  private?: boolean;
  description: string | null;
  homepage: string | null;
  stargazers_count: number;
  language: string | null;
  topics?: string[];
  default_branch: string;
  pushed_at?: string;
  license?: { spdx_id?: string; name?: string } | null;
}

interface RawGitHubRelease {
  id: number;
  tag_name: string;
  name: string | null;
  published_at: string | null;
  created_at: string;
  body: string | null;
  prerelease: boolean;
  draft: boolean;
  html_url: string;
  assets?: Array<{
    name: string;
    size: number;
    browser_download_url: string;
    download_count?: number;
  }>;
}

interface RawGitHubTag {
  name: string;
  commit?: { sha?: string };
}

interface RawGitHubContent {
  content?: string;
  encoding?: string;
  html_url?: string;
  license?: { spdx_id?: string; name?: string };
}

function mapReleases(rawReleases: RawGitHubRelease[]): AppRelease[] {
  if (!Array.isArray(rawReleases)) return [];
  return rawReleases
    .filter((rel) => rel && typeof rel === 'object' && !rel.draft && typeof rel.tag_name === 'string')
    .map((rel) => {
      const rawAssets = Array.isArray(rel.assets) ? rel.assets : [];
      const assets: ReleaseAsset[] = rawAssets.map((asset) => ({
        name: String(asset.name ?? ''),
        size: typeof asset.size === 'number' ? asset.size : 0,
        downloadUrl: String(asset.browser_download_url ?? ''),
        downloadCount: asset.download_count,
      }));
      return {
        id: `gh-${rel.id ?? rel.tag_name}`,
        tag: rel.tag_name,
        title: (typeof rel.name === 'string' && rel.name.trim()) || rel.tag_name,
        publishedAt: rel.published_at || rel.created_at || new Date().toISOString(),
        body: (typeof rel.body === 'string' && rel.body.trim()) || 'Aucune note de version publiée sur GitHub.',
        prerelease: Boolean(rel.prerelease),
        htmlUrl: typeof rel.html_url === 'string' ? rel.html_url : '',
        assets,
      };
    });
}

async function fetchReleasesOrTags(repoSlug: string): Promise<AppRelease[]> {
  const releasesRes = await fetchGitHubJson<RawGitHubRelease[]>(
    `/repos/${repoSlug}/releases?per_page=8`
  );
  if (Array.isArray(releasesRes.data) && releasesRes.data.length > 0) {
    return mapReleases(releasesRes.data);
  }

  const tagsRes = await fetchGitHubJson<RawGitHubTag[]>(`/repos/${repoSlug}/tags?per_page=6`);
  if (Array.isArray(tagsRes.data) && tagsRes.data.length > 0) {
    return tagsRes.data
      .filter((tag) => tag && typeof tag.name === 'string' && tag.name.length > 0)
      .map((tag, index) => ({
        id: `tag-${tag.name}-${index}`,
        tag: tag.name,
        title: `Tag ${tag.name}`,
        publishedAt: new Date().toISOString(),
        body:
          typeof tag.commit?.sha === 'string' && tag.commit.sha.length > 0
            ? `Tag Git synchronisé depuis GitHub (commit \`${tag.commit.sha.slice(0, 7)}\`).`
            : 'Tag Git synchronisé depuis GitHub.',
        prerelease: /alpha|beta|rc/i.test(tag.name),
        htmlUrl: `https://github.com/${repoSlug}/releases/tag/${encodeURIComponent(tag.name)}`,
        assets: [],
      }));
  }

  return [];
}

export async function fetchGitHubReadme(repoSlug: string): Promise<{ markdown?: string; error?: string }> {
  const res = await fetchGitHubJson<RawGitHubContent>(`/repos/${repoSlug}/readme`);
  if (res.error) return { error: res.error };
  if (!res.data?.content) return { error: 'Aucun fichier README trouvé dans ce dépôt.' };
  return { markdown: decodeBase64Utf8(res.data.content) };
}

export async function fetchGitHubLicense(
  repoSlug: string
): Promise<{ spdx?: string; text?: string; url?: string; error?: string }> {
  const res = await fetchGitHubJson<RawGitHubContent>(`/repos/${repoSlug}/license`);
  if (res.error) return { error: res.error };
  if (!res.data?.content) return { error: 'Aucun fichier LICENSE trouvé dans ce dépôt.' };
  const spdx =
    res.data.license?.spdx_id && res.data.license.spdx_id !== 'NOASSERTION'
      ? res.data.license.spdx_id
      : undefined;
  return {
    spdx,
    text: decodeBase64Utf8(res.data.content),
    url: res.data.html_url,
  };
}

export async function fetchGitHubRepoBundle(repoInput: string): Promise<{ data?: GitHubImportResult; error?: string }> {
  const repoSlug = parseGitHubRepo(repoInput);
  if (!repoSlug) {
    return { error: 'Format invalide. Utilise "utilisateur/depot" ou une URL GitHub complète.' };
  }

  const repoRes = await fetchGitHubJson<RawGitHubRepo>(`/repos/${repoSlug}`);
  if (repoRes.error || !repoRes.data) {
    return { error: repoRes.error || 'Impossible de charger les informations du dépôt.' };
  }

  const [releases, readmeRes, licenseRes] = await Promise.all([
    fetchReleasesOrTags(repoSlug),
    fetchGitHubReadme(repoSlug),
    fetchGitHubLicense(repoSlug),
  ]);

  const latestStable = releases.find((r) => !r.prerelease) ?? releases[0];
  const manifestVersion = latestStable?.tag ? undefined : await fetchManifestVersionFromGitHub(repoSlug);
  const rawSpdx =
    licenseRes.spdx ||
    (repoRes.data.license?.spdx_id && repoRes.data.license.spdx_id !== 'NOASSERTION'
      ? repoRes.data.license.spdx_id
      : 'Custom');

  return {
    data: {
      repoSlug: repoRes.data.full_name,
      name: repoRes.data.name,
      description: repoRes.data.description?.trim() || `Dépôt GitHub ${repoRes.data.full_name}.`,
      homepage: repoRes.data.homepage?.trim() || undefined,
      isPrivate: Boolean(repoRes.data.private),
      stars: repoRes.data.stargazers_count,
      language: repoRes.data.language || undefined,
      topics: (repoRes.data.topics ?? []).slice(0, 5),
      defaultBranch: repoRes.data.default_branch,
      latestVersion: latestStable?.tag || manifestVersion || '—',
      releases,
      readmeMarkdown: readmeRes.markdown,
      licenseSpdx: rawSpdx,
      licenseText: licenseRes.text,
      licenseUrl: licenseRes.url,
      pushedAt: repoRes.data.pushed_at,
    },
  };
}

export async function fetchGitHubFileText(
  repoSlug: string,
  filePath: string
): Promise<{ text?: string; error?: string }> {
  const cleanPath = filePath.replace(/^\/+/, '');
  const res = await fetchGitHubJson<RawGitHubContent>(`/repos/${repoSlug}/contents/${cleanPath}`);
  if (res.error) return { error: res.error };
  if (!res.data?.content) return { error: `Fichier ${cleanPath} introuvable.` };
  return { text: decodeBase64Utf8(res.data.content) };
}

async function fetchManifestVersionFromGitHub(repoSlug: string): Promise<string | undefined> {
  const pkgRes = await fetchGitHubFileText(repoSlug, 'package.json');
  if (pkgRes.text) {
    try {
      const parsed = JSON.parse(pkgRes.text) as { version?: unknown };
      if (typeof parsed.version === 'string' && parsed.version.trim() && parsed.version.trim() !== '0.0.0') {
        const clean = parsed.version.trim();
        return clean.startsWith('v') ? clean : `v${clean}`;
      }
    } catch {
      // ignore invalid package.json
    }
  }

  for (const cargoPath of ['Cargo.toml', 'src-tauri/Cargo.toml']) {
    const cargoRes = await fetchGitHubFileText(repoSlug, cargoPath);
    if (cargoRes.text) {
      const match = /\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(cargoRes.text);
      if (match && match[1].trim() && match[1].trim() !== '0.0.0') {
        const clean = match[1].trim();
        return clean.startsWith('v') ? clean : `v${clean}`;
      }
    }
  }

  return undefined;
}

export async function pullGitHubUpdates(
  repoInput: string,
  options?: { includeDocsAndLicense?: boolean; releaseRepo?: string }
): Promise<{ data?: GitHubSyncResult & { pushedAt?: string }; error?: string }> {
  const repoSlug = parseGitHubRepo(repoInput);
  if (!repoSlug) {
    return { error: 'Identifiant GitHub invalide.' };
  }

  const releaseTarget = options?.releaseRepo ? parseGitHubRepo(options.releaseRepo) || repoSlug : repoSlug;
  const repoRes = await fetchGitHubJson<RawGitHubRepo>(`/repos/${repoSlug}`);
  const releaseRepoRes =
    releaseTarget === repoSlug ? repoRes : await fetchGitHubJson<RawGitHubRepo>(`/repos/${releaseTarget}`);

  const activeRepo = repoRes.data || releaseRepoRes.data;
  if (!activeRepo) {
    return { error: repoRes.error || 'Échec de la synchronisation GitHub.' };
  }

  const releases = await fetchReleasesOrTags(releaseTarget);
  const latestStable = releases.find((r) => !r.prerelease) ?? releases[0];
  let resolvedVersion: string | undefined = latestStable?.tag;

  // Fallback for repos without GitHub Releases/Tags: inspect remote package.json or Cargo.toml
  if (!resolvedVersion && repoRes.data) {
    resolvedVersion = await fetchManifestVersionFromGitHub(repoSlug);
  }

  let readmeMarkdown: string | undefined;
  let licenseSpdx: string | undefined;
  let licenseText: string | undefined;
  let licenseUrl: string | undefined;

  if (options?.includeDocsAndLicense && repoRes.data) {
    const [readmeRes, licenseRes] = await Promise.all([
      fetchGitHubReadme(repoSlug),
      fetchGitHubLicense(repoSlug),
    ]);
    readmeMarkdown = readmeRes.markdown;
    licenseSpdx = licenseRes.spdx;
    licenseText = licenseRes.text;
    licenseUrl = licenseRes.url;
  }

  return {
    data: {
      repoSlug: activeRepo.full_name,
      isPrivate: Boolean(repoRes.data?.private ?? activeRepo.private),
      stars: activeRepo.stargazers_count,
      defaultBranch: activeRepo.default_branch,
      latestVersion: resolvedVersion,
      pushedAt: activeRepo.pushed_at,
      releases,
      readmeMarkdown,
      licenseSpdx,
      licenseText,
      licenseUrl,
      syncedAt: new Date().toISOString(),
    },
  };
}

export function formatRelativeDate(isoDate?: string): string {
  if (typeof isoDate !== 'string' || !isoDate) return 'Jamais';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Date inconnue';
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export interface DiscoveredRepo {
  name: string;
  fullName: string;
  description: string;
  homepage?: string;
  isPrivate: boolean;
  licenseSpdx: string;
  pushedAt?: string;
  stars: number;
}

interface RawListedGitHubRepo {
  name: string;
  full_name: string;
  private?: boolean;
  owner?: { login?: string };
  description: string | null;
  homepage: string | null;
  fork: boolean;
  archived: boolean;
  stargazers_count: number;
  pushed_at?: string;
  license?: { spdx_id?: string } | null;
}

export async function fetchUserPublicRepos(
  username: string,
  options?: { authenticatedLogin?: string }
): Promise<{ repos?: DiscoveredRepo[]; includedPrivate?: boolean; error?: string }> {
  const cleanUser = username.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').split('/')[0];
  if (!cleanUser || !/^[A-Za-z0-9-]+$/.test(cleanUser)) {
    return { error: 'Nom d’utilisateur GitHub invalide.' };
  }

  const useAuthenticatedListing = Boolean(
    options?.authenticatedLogin &&
      options.authenticatedLogin.toLowerCase() === cleanUser.toLowerCase()
  );

  const endpoint = useAuthenticatedListing
    ? '/user/repos?affiliation=owner,collaborator,organization_member&per_page=100&sort=updated'
    : `/users/${cleanUser}/repos?per_page=100&sort=updated`;

  const res = await fetchGitHubJson<RawListedGitHubRepo[]>(endpoint);

  if (res.error || !Array.isArray(res.data)) {
    return { error: res.error || `Impossible de lister les dépôts de @${cleanUser}.` };
  }

  const repos: DiscoveredRepo[] = res.data
    .filter((r) => {
      if (!r || typeof r !== 'object' || typeof r.full_name !== 'string') return false;
      if (r.fork || r.archived) return false;
      if (useAuthenticatedListing && r.owner?.login) {
        return r.owner.login.toLowerCase() === cleanUser.toLowerCase();
      }
      return true;
    })
    .map((r) => ({
      name: r.name,
      fullName: r.full_name,
      description: (typeof r.description === 'string' && r.description.trim()) || `Dépôt ${r.full_name}`,
      homepage: (typeof r.homepage === 'string' && r.homepage.trim()) || undefined,
      isPrivate: Boolean(r.private),
      licenseSpdx:
        r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : 'MIT',
      pushedAt: typeof r.pushed_at === 'string' ? r.pushed_at : undefined,
      stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
    }));

  return { repos, includedPrivate: useAuthenticatedListing };
}

