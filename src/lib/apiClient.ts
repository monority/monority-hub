import { invoke } from '@tauri-apps/api/core';
import type {
  DomainScanReport,
  GitHubConnectionStatus,
  GitHubRateLimitInfo,
  UptimeSample,
} from '../types';

let inMemoryBearerToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export function setSessionToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export function hasActiveSessionToken(): boolean {
  return Boolean(inMemoryBearerToken);
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function tauriCall<T>(
  command: string,
  args: Record<string, unknown> = {},
  isAuthCommand = false
): Promise<{ data?: T; error?: string; status: number }> {
  try {
    const payload = isAuthCommand
      ? args
      : { ...args, token: inMemoryBearerToken };
    const data = await invoke<T>(command, payload);
    return { status: 200, data };
  } catch (err) {
    const message =
      typeof err === 'string'
        ? err
        : err instanceof Error
          ? err.message
          : 'Erreur interne Rust.';
    if (
      !isAuthCommand &&
      (message.includes('Session verrouillée') || message.includes('Coffre verrouillé'))
    ) {
      inMemoryBearerToken = null;
      unauthorizedHandler?.();
      return { status: 401, error: message };
    }
    return { status: 400, error: message };
  }
}

async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<{ data?: T; error?: string; status: number }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (inMemoryBearerToken) {
      headers.Authorization = `Bearer ${inMemoryBearerToken}`;
    }

    const res = await fetch(url, {
      ...options,
      headers,
    });

    if (res.status === 401 && !url.startsWith('/api/auth/')) {
      inMemoryBearerToken = null;
      unauthorizedHandler?.();
      return { status: 401, error: 'Session expirée ou verrouillée.' };
    }

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        status: res.status,
        error: typeof json.error === 'string' ? json.error : `Erreur serveur (${res.status}).`,
      };
    }

    return { status: res.status, data: json as T };
  } catch {
    return { status: 0, error: 'Impossible de joindre le serveur Monority Hub.' };
  }
}

export interface AuthStatusResponse {
  configured: boolean;
  envOverride: boolean;
  authenticated: boolean;
  hasServerState: boolean;
  updatedAt: string | null;
}

export async function fetchAuthStatus() {
  if (isTauriRuntime()) {
    return tauriCall<AuthStatusResponse>('auth_status', { token: inMemoryBearerToken }, true);
  }
  return apiFetch<AuthStatusResponse>('/api/auth/status', { method: 'GET' });
}

export async function setupMasterPassword(password: string, initialState?: Record<string, unknown>) {
  if (isTauriRuntime()) {
    return tauriCall<{ token: string; expiresAt: string; hasServerState: boolean }>(
      'auth_setup',
      { password, initialState: initialState ?? null },
      true
    );
  }
  return apiFetch<{ token: string; expiresAt: string; hasServerState: boolean }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ password, initialState }),
  });
}

export async function loginMasterPassword(password: string) {
  if (isTauriRuntime()) {
    return tauriCall<{ token: string; expiresAt: string; hasServerState: boolean }>(
      'auth_login',
      { password },
      true
    );
  }
  return apiFetch<{ token: string; expiresAt: string; hasServerState: boolean }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function logoutSession() {
  if (isTauriRuntime()) {
    const res = await tauriCall<boolean>('auth_logout', {}, true);
    inMemoryBearerToken = null;
    return { status: res.status, data: { ok: true } };
  }
  const res = await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  inMemoryBearerToken = null;
  return res;
}

export async function fetchServerState() {
  if (isTauriRuntime()) {
    return tauriCall<{ state: Record<string, unknown> | null; updatedAt: string | null }>('state_get');
  }
  return apiFetch<{ state: Record<string, unknown> | null; updatedAt: string | null }>(
    '/api/state',
    { method: 'GET' }
  );
}

export async function saveServerState(state: Record<string, unknown>) {
  if (isTauriRuntime()) {
    return tauriCall<{ ok: boolean; updatedAt: string }>('state_put', { state });
  }
  return apiFetch<{ ok: boolean; updatedAt: string }>('/api/state', {
    method: 'PUT',
    body: JSON.stringify(state),
  });
}

export async function scanDomainServer(domain: string) {
  if (isTauriRuntime()) {
    return tauriCall<DomainScanReport>('domain_scan', { domain });
  }
  return apiFetch<DomainScanReport>('/api/domain/scan', {
    method: 'POST',
    body: JSON.stringify({ domain }),
  });
}

export async function probeUptimeServer(url: string) {
  if (isTauriRuntime()) {
    return tauriCall<UptimeSample & { finalUrl?: string }>('uptime_check', { url });
  }
  return apiFetch<UptimeSample & { finalUrl?: string }>('/api/uptime/check', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export interface HttpTestResult {
  status: number;
  statusText: string;
  latencyMs: number;
  finalUrl: string;
  redirects: Array<{ url: string; status: number }>;
  headers: Record<string, string>;
  bodyPreview: string;
  truncated: boolean;
}

export async function runHttpTestServer(payload: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}) {
  if (isTauriRuntime()) {
    return tauriCall<HttpTestResult>('http_test', {
      method: payload.method,
      url: payload.url,
      headers: payload.headers ?? null,
      body: payload.body ?? null,
    });
  }
  return apiFetch<HttpTestResult>('/api/tools/http-test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface ServerScannedProject {
  folderName: string;
  resolvedPath: string;
  files: Array<{ path: string; content: string }>;
  skippedCount: number;
  gitRemoteRepo?: string;
  gitBranch?: string;
}

export interface ServerLocalScanResponse {
  mode: 'single' | 'workspace';
  resolvedPath: string;
  rootFolderName: string;
  durationMs: number;
  files: Array<{ path: string; content: string }>;
  skippedCount: number;
  projects: ServerScannedProject[];
}

export interface LocalEnvInfo {
  platform: string;
  homeDir: string;
  suggestedDirs: string[];
}

export async function fetchLocalEnvInfo() {
  if (isTauriRuntime()) {
    return tauriCall<LocalEnvInfo>('local_info');
  }
  return apiFetch<LocalEnvInfo>('/api/local/info', { method: 'GET' });
}

export async function scanLocalFolderServer(folderPath: string) {
  if (isTauriRuntime()) {
    return tauriCall<ServerLocalScanResponse>('local_scan', { path: folderPath });
  }
  return apiFetch<ServerLocalScanResponse>('/api/local/scan', {
    method: 'POST',
    body: JSON.stringify({ path: folderPath }),
  });
}

export async function pickLocalFolderNative() {
  if (!isTauriRuntime()) {
    return { status: 400, error: 'Sélecteur natif disponible uniquement dans l’application desktop Rust.' };
  }
  return tauriCall<string | null>('pick_folder_native');
}

export interface GitHubProxyResponse<T = unknown> {
  status: number;
  data: T | null;
  error?: string;
  rateLimit: GitHubRateLimitInfo;
}

export async function fetchGitHubStatus(verify = false) {
  if (isTauriRuntime()) {
    return tauriCall<GitHubConnectionStatus>('github_status', { verify });
  }
  const suffix = verify ? '?verify=1' : '';
  return apiFetch<GitHubConnectionStatus>(`/api/github/status${suffix}`, { method: 'GET' });
}

export async function saveGitHubToken(pat: string) {
  if (isTauriRuntime()) {
    return tauriCall<GitHubConnectionStatus>('github_set_token', { pat });
  }
  return apiFetch<GitHubConnectionStatus>('/api/github/token', {
    method: 'PUT',
    body: JSON.stringify({ token: pat }),
  });
}

export async function deleteGitHubToken() {
  if (isTauriRuntime()) {
    return tauriCall<GitHubConnectionStatus>('github_clear_token');
  }
  return apiFetch<GitHubConnectionStatus>('/api/github/token', { method: 'DELETE' });
}

export async function proxyGitHubApi<T = unknown>(path: string) {
  if (isTauriRuntime()) {
    return tauriCall<GitHubProxyResponse<T>>('github_proxy', { path });
  }
  return apiFetch<GitHubProxyResponse<T>>('/api/github/proxy', {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}
