import type { DomainScanReport, UptimeSample } from '../types';

let inMemoryBearerToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export function getSessionToken(): string | null {
  return inMemoryBearerToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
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
  return apiFetch<AuthStatusResponse>('/api/auth/status', { method: 'GET' });
}

export async function setupMasterPassword(password: string, initialState?: Record<string, unknown>) {
  return apiFetch<{ token: string; expiresAt: string; hasServerState: boolean }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ password, initialState }),
  });
}

export async function loginMasterPassword(password: string) {
  return apiFetch<{ token: string; expiresAt: string; hasServerState: boolean }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function logoutSession() {
  const res = await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  inMemoryBearerToken = null;
  return res;
}

export async function fetchServerState() {
  return apiFetch<{ state: Record<string, unknown> | null; updatedAt: string | null }>(
    '/api/state',
    { method: 'GET' }
  );
}

export async function saveServerState(state: Record<string, unknown>) {
  return apiFetch<{ ok: boolean; updatedAt: string }>('/api/state', {
    method: 'PUT',
    body: JSON.stringify(state),
  });
}

export async function scanDomainServer(domain: string) {
  return apiFetch<DomainScanReport>('/api/domain/scan', {
    method: 'POST',
    body: JSON.stringify({ domain }),
  });
}

export async function probeUptimeServer(url: string) {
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

export async function scanLocalFolderServer(folderPath: string) {
  return apiFetch<ServerLocalScanResponse>('/api/local/scan', {
    method: 'POST',
    body: JSON.stringify({ path: folderPath }),
  });
}
