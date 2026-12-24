import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
  if (a >= 224) return true; // Multicast & Reserved
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.toLowerCase().trim();
  if (net.isIPv4(clean)) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
    }
    if (/^(fc|fd|fe[89ab]|ff)/i.test(clean)) return true;
    return false;
  }
  return true;
}

const HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeDomainInput(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  let host = trimmed;
  if (host.includes('://')) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    host = host.split('/')[0].split(':')[0];
  }
  host = host.replace(/\.+$/, '');
  if (!host || host.length > 253) return null;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return null;
  }
  if (!HOSTNAME_RE.test(host)) return null;
  return host;
}

export function extractApexDomain(hostname: string): string {
  const parts = hostname.split('.');
  if (parts.length <= 2) return hostname;
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (
    /^(co|com|org|net|gov|edu|ac)\.(uk|fr|jp|au|br|in|nz|za)$/i.test(lastTwo) &&
    parts.length >= 3
  ) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

export async function assertSafePublicUrl(
  rawUrl: string
): Promise<{ url: URL; addresses: string[] }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL invalide.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Seuls les protocoles http:// et https:// sont autorisés.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Les identifiants intégrés dans l’URL ne sont pas autorisés.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Les hôtes locaux ou internes ne peuvent pas être sondés depuis le serveur.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Adresse IP privée ou réservée bloquée par sécurité.');
    }
    return { url: parsed, addresses: [host] };
  }

  let lookups: Array<{ address: string; family: number }>;
  try {
    lookups = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Résolution DNS impossible pour ${host}.`);
  }

  if (lookups.length === 0) {
    throw new Error(`Aucune adresse IP résolue pour ${host}.`);
  }

  for (const rec of lookups) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Adresse cible privée bloquée (${host}).`);
    }
  }

  return { url: parsed, addresses: lookups.map((l) => l.address) };
}

export async function safeFetchWithRedirects(
  rawUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxRedirects?: number;
  } = {}
): Promise<{
  response: globalThis.Response;
  finalUrl: string;
  redirects: Array<{ url: string; status: number }>;
  latencyMs: number;
}> {
  const timeoutMs = options.timeoutMs ?? 6500;
  const maxRedirects = options.maxRedirects ?? 5;
  const redirects: Array<{ url: string; status: number }> = [];
  let currentUrl = rawUrl;
  let method = (options.method || 'GET').toUpperCase();
  let body = options.body;
  let activeHeaders: Record<string, string> = { ...(options.headers ?? {}) };
  const startedAt = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const { url } = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url.href, {
        method,
        headers: {
          'User-Agent': 'MonorityHub-Monitor/1.0',
          ...activeHeaders,
        },
        body: method !== 'GET' && method !== 'HEAD' ? body : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (location && hop < maxRedirects) {
          redirects.push({ url: url.href, status: response.status });
          const nextUrl = new URL(location, url.href);
          if (nextUrl.origin !== url.origin) {
            const stripped: Record<string, string> = {};
            for (const [k, v] of Object.entries(activeHeaders)) {
              const lower = k.toLowerCase();
              if (
                lower !== 'authorization' &&
                lower !== 'cookie' &&
                lower !== 'proxy-authorization'
              ) {
                stripped[k] = v;
              }
            }
            activeHeaders = stripped;
          }
          currentUrl = nextUrl.href;
          if (response.status === 301 || response.status === 302 || response.status === 303) {
            method = method === 'HEAD' ? 'HEAD' : 'GET';
            body = undefined;
          }
          continue;
        }
      }

      return {
        response,
        finalUrl: url.href,
        redirects,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  throw new Error('Trop de redirections HTTP.');
}

export async function readLimitedText(
  res: globalThis.Response,
  maxBytes = 64 * 1024
): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: '', truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - total));
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }

  const combined = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(combined), truncated };
}
