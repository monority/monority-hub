import { readLimitedText } from './networkGuard.ts';
import type { DiskStore } from './store.ts';
import { decryptStringAtRest, isEncryptedField } from './vaultCrypto.ts';

export type GitHubTokenSource = 'vault' | 'env' | 'none';

export interface GitHubRateLimitInfo {
  remaining?: number;
  limit?: number;
  resetAt?: string;
}

export interface GitHubConnectionStatusResponse {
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

export interface GitHubProxyResult {
  status: number;
  data: unknown;
  error?: string;
  rateLimit: GitHubRateLimitInfo;
}

const GITHUB_API_ORIGIN = 'https://api.github.com';
const MAX_GITHUB_PATH_LENGTH = 512;
const MAX_GITHUB_RESPONSE_BYTES = 5 * 1024 * 1024;
const GITHUB_TIMEOUT_MS = 8500;

const ALLOWED_USERS_PATH = /^\/users\/[A-Za-z0-9-]{1,39}(?:\/repos)?$/;
const ALLOWED_REPOS_PATH =
  /^\/repos\/[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}(?:\/(?:releases|tags|license|readme|contents(?:\/[A-Za-z0-9_.+%/-]{1,240})?))?$/;

/**
 * Strictly validates a relative GitHub REST API v3 path for read-only proxying.
 * Blocks absolute URLs, host overrides, path traversal, control characters, and unlisted routes.
 */
export function validateGitHubApiPath(rawPath: string): string {
  if (typeof rawPath !== 'string') {
    throw new Error('Chemin API GitHub invalide.');
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > MAX_GITHUB_PATH_LENGTH) {
    throw new Error('Chemin API GitHub vide ou trop long.');
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    throw new Error('Le chemin API GitHub doit être relatif (commencer par /).');
  }
  if (/[\x00-\x1f\x7f\\@#]/.test(trimmed) || trimmed.includes('://')) {
    throw new Error('Caractères interdits dans le chemin API GitHub.');
  }

  const queryIndex = trimmed.indexOf('?');
  const pathname = queryIndex === -1 ? trimmed : trimmed.slice(0, queryIndex);
  const query = queryIndex === -1 ? '' : trimmed.slice(queryIndex);

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(pathname);
  } catch {
    throw new Error('Encodage URL invalide dans le chemin API GitHub.');
  }

  if (
    pathname.includes('..') ||
    decodedPathname.includes('..') ||
    decodedPathname.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(decodedPathname)
  ) {
    throw new Error('Traversée de chemin refusée.');
  }

  const allowed =
    pathname === '/user' ||
    pathname === '/user/repos' ||
    pathname === '/rate_limit' ||
    ALLOWED_USERS_PATH.test(pathname) ||
    ALLOWED_REPOS_PATH.test(pathname);

  if (!allowed) {
    throw new Error('Route API GitHub non autorisée par le proxy.');
  }

  // Final origin verification via standard URL parser
  const parsed = new URL(`${pathname}${query}`, GITHUB_API_ORIGIN);
  if (parsed.origin !== GITHUB_API_ORIGIN) {
    throw new Error('Origine API GitHub non autorisée.');
  }

  return `${parsed.pathname}${parsed.search}`;
}

export function sanitizeGitHubTokenInput(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('Token GitHub manquant.');
  }
  const trimmed = raw.trim();
  if (trimmed.length < 10 || trimmed.length > 256) {
    throw new Error('Format de token GitHub invalide (longueur attendue entre 10 et 256 caractères).');
  }
  if (/\s/.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('Le token GitHub ne doit contenir ni espace ni retour à la ligne.');
  }
  return trimmed;
}

/**
 * Resolves the effective GitHub token:
 * 1. Encrypted token in the app vault takes priority.
 * 2. Fallback to process.env.GITHUB_TOKEN if present.
 */
export function resolveGitHubToken(
  store: DiskStore,
  vaultKey: Buffer | null
): { token: string | null; source: GitHubTokenSource } {
  if (store.githubToken && vaultKey && isEncryptedField(store.githubToken)) {
    const decrypted = decryptStringAtRest(store.githubToken, vaultKey);
    if (decrypted && decrypted.trim().length > 0) {
      return { token: decrypted.trim(), source: 'vault' };
    }
  }

  const envToken = (process.env.GITHUB_TOKEN ?? '').trim();
  if (envToken.length > 0) {
    return { token: envToken, source: 'env' };
  }

  return { token: null, source: 'none' };
}

function parseRateLimitHeaders(headers: Headers): GitHubRateLimitInfo {
  const remainingRaw = headers.get('x-ratelimit-remaining');
  const limitRaw = headers.get('x-ratelimit-limit');
  const resetRaw = headers.get('x-ratelimit-reset');

  const remaining =
    remainingRaw !== null && /^\d+$/.test(remainingRaw) ? Number.parseInt(remainingRaw, 10) : undefined;
  const limit =
    limitRaw !== null && /^\d+$/.test(limitRaw) ? Number.parseInt(limitRaw, 10) : undefined;
  const resetSec =
    resetRaw !== null && /^\d+$/.test(resetRaw) ? Number.parseInt(resetRaw, 10) : undefined;
  const resetAt =
    typeof resetSec === 'number' && Number.isFinite(resetSec)
      ? new Date(resetSec * 1000).toISOString()
      : undefined;

  return { remaining, limit, resetAt };
}

/**
 * Executes a strict read-only GET request against https://api.github.com.
 * Redirects are disabled so the Authorization header can never be forwarded elsewhere.
 */
export async function proxyGitHubGet(
  rawPath: string,
  token: string | null
): Promise<GitHubProxyResult> {
  const cleanPath = validateGitHubApiPath(rawPath);
  const targetUrl = `${GITHUB_API_ORIGIN}${cleanPath}`;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Monority-Hub',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(targetUrl, {
    method: 'GET',
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });

  const rateLimit = parseRateLimitHeaders(response.headers);

  if (response.status >= 300 && response.status < 400) {
    return {
      status: response.status,
      data: null,
      error: 'Redirection API GitHub bloquée par sécurité.',
      rateLimit,
    };
  }

  const { text } = await readLimitedText(response, MAX_GITHUB_RESPONSE_BYTES);
  let data: unknown = null;
  if (text.length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  let error: string | undefined;
  if (!response.ok) {
    const apiMessage =
      data && typeof data === 'object' && 'message' in data && typeof (data as { message?: unknown }).message === 'string'
        ? (data as { message: string }).message
        : undefined;
    error = apiMessage ?? `GitHub HTTP ${response.status}`;
  }

  return {
    status: response.status,
    data,
    error,
    rateLimit,
  };
}

export async function verifyGitHubConnection(
  token: string | null,
  source: GitHubTokenSource
): Promise<GitHubConnectionStatusResponse> {
  try {
    if (token) {
      const res = await proxyGitHubGet('/user', token);
      if (res.status === 200 && res.data && typeof res.data === 'object') {
        const userObj = res.data as { login?: unknown; avatar_url?: unknown };
        const login = typeof userObj.login === 'string' ? userObj.login : undefined;
        const avatarUrl = typeof userObj.avatar_url === 'string' ? userObj.avatar_url : undefined;
        return {
          configured: true,
          source,
          valid: true,
          login,
          avatarUrl,
          rateLimitRemaining: res.rateLimit.remaining,
          rateLimitLimit: res.rateLimit.limit,
          rateLimitResetAt: res.rateLimit.resetAt,
        };
      }

      if (res.status === 401) {
        return {
          configured: true,
          source,
          valid: false,
          rateLimitRemaining: res.rateLimit.remaining,
          rateLimitLimit: res.rateLimit.limit,
          rateLimitResetAt: res.rateLimit.resetAt,
          error: 'Token GitHub invalide ou expiré.',
        };
      }

      if (res.status === 403) {
        return {
          configured: true,
          source,
          valid: false,
          rateLimitRemaining: res.rateLimit.remaining,
          rateLimitLimit: res.rateLimit.limit,
          rateLimitResetAt: res.rateLimit.resetAt,
          error: 'Accès refusé ou quota API GitHub atteint.',
        };
      }

      return {
        configured: true,
        source,
        valid: false,
        rateLimitRemaining: res.rateLimit.remaining,
        rateLimitLimit: res.rateLimit.limit,
        rateLimitResetAt: res.rateLimit.resetAt,
        error: res.error ?? `GitHub a répondu HTTP ${res.status}.`,
      };
    }

    const res = await proxyGitHubGet('/rate_limit', null);
    let remaining = res.rateLimit.remaining;
    let limit = res.rateLimit.limit;
    let resetAt = res.rateLimit.resetAt;

    if (res.status === 200 && res.data && typeof res.data === 'object') {
      const core = (res.data as { resources?: { core?: { remaining?: number; limit?: number; reset?: number } } })
        .resources?.core;
      if (core) {
        if (typeof core.remaining === 'number') remaining = core.remaining;
        if (typeof core.limit === 'number') limit = core.limit;
        if (typeof core.reset === 'number') resetAt = new Date(core.reset * 1000).toISOString();
      }
    }

    return {
      configured: false,
      source: 'none',
      rateLimitRemaining: remaining,
      rateLimitLimit: limit,
      rateLimitResetAt: resetAt,
    };
  } catch {
    return {
      configured: Boolean(token),
      source,
      valid: token ? false : undefined,
      error: 'Impossible de joindre api.github.com (vérifie ta connexion Internet).',
    };
  }
}
