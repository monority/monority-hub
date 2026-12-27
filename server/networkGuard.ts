import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';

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

function parseIpv6Segments(raw: string): number[] | null {
  let clean = raw.toLowerCase().trim();
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx >= 0) clean = clean.slice(0, zoneIdx);

  // Convert trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) into two 16-bit hex groups
  const lastColon = clean.lastIndexOf(':');
  if (lastColon >= 0 && clean.slice(lastColon + 1).includes('.')) {
    const ipv4Part = clean.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Part)) return null;
    const octets = ipv4Part.split('.').map((n) => Number.parseInt(n, 10));
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = clean.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const segs: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    segs.push(Number.parseInt(g, 16));
  }
  return segs;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.toLowerCase().trim();
  if (net.isIPv4(clean)) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (net.isIPv6(clean)) {
    const segs = parseIpv6Segments(clean);
    if (!segs) return true;
    const [s0, s1, s2, s3, s4, s5, s6, s7] = segs;

    // Unspecified (::) and Loopback (::1)
    if (s0 === 0 && s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0 && s5 === 0 && s6 === 0 && (s7 === 0 || s7 === 1)) {
      return true;
    }
    // IPv4-mapped (::ffff:0:0/96) and IPv4-translated (::ffff:0:0:0/96)
    if (
      (s0 === 0 && s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0 && s5 === 0xffff) ||
      (s0 === 0 && s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0xffff && s5 === 0)
    ) {
      const embedded = `${s6 >> 8}.${s6 & 0xff}.${s7 >> 8}.${s7 & 0xff}`;
      return isPrivateOrReservedIpv4(embedded);
    }
    // NAT64 well-known prefix (64:ff9b::/96) embeds an IPv4 in s6/s7
    if (s0 === 0x0064 && s1 === 0xff9b && s2 === 0 && s3 === 0 && s4 === 0 && s5 === 0) {
      const embedded = `${s6 >> 8}.${s6 & 0xff}.${s7 >> 8}.${s7 & 0xff}`;
      return isPrivateOrReservedIpv4(embedded);
    }
    // Discard-Only (100::/64)
    if (s0 === 0x0100 && s1 === 0 && s2 === 0 && s3 === 0) return true;
    // Documentation (2001:db8::/32)
    if (s0 === 0x2001 && s1 === 0x0db8) return true;
    // ULA (fc00::/7), Link-Local (fe80::/10), Multicast (ff00::/8)
    if ((s0 & 0xfe00) === 0xfc00 || (s0 & 0xffc0) === 0xfe80 || (s0 & 0xff00) === 0xff00) {
      return true;
    }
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
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (
    !bareHost ||
    bareHost === 'localhost' ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal') ||
    bareHost.endsWith('.localhost')
  ) {
    throw new Error('Les hôtes locaux ou internes ne peuvent pas être sondés depuis le serveur.');
  }

  if (net.isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new Error('Adresse IP privée ou réservée bloquée par sécurité.');
    }
    return { url: parsed, addresses: [bareHost] };
  }

  let lookups: Array<{ address: string; family: number }>;
  try {
    lookups = await dns.lookup(bareHost, { all: true });
  } catch {
    throw new Error(`Résolution DNS impossible pour ${bareHost}.`);
  }

  if (lookups.length === 0) {
    throw new Error(`Aucune adresse IP résolue pour ${bareHost}.`);
  }

  for (const rec of lookups) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Adresse cible privée bloquée (${bareHost}).`);
    }
  }

  return { url: parsed, addresses: lookups.map((l) => l.address) };
}

type PinnedLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | Array<{ address: string; family: number }>,
  family?: number
) => void;

export function createPinnedLookup(validatedAddresses: string[]) {
  const entries = validatedAddresses.map((address) => ({
    address,
    family: net.isIPv6(address) ? 6 : 4,
  }));

  return (
    _hostname: string,
    optionsOrCb: number | { all?: boolean; family?: number } | PinnedLookupCallback,
    maybeCb?: PinnedLookupCallback
  ): void => {
    const cb = typeof optionsOrCb === 'function' ? optionsOrCb : maybeCb!;
    const opts = typeof optionsOrCb === 'object' && optionsOrCb !== null ? optionsOrCb : {};
    const requestedFamily =
      typeof optionsOrCb === 'number' ? optionsOrCb : typeof opts.family === 'number' ? opts.family : 0;

    const matching =
      requestedFamily === 4 || requestedFamily === 6
        ? entries.filter((e) => e.family === requestedFamily)
        : entries;
    const pool = matching.length > 0 ? matching : entries;

    if (pool.length === 0) {
      cb(new Error('Aucune adresse IP publique validée.') as NodeJS.ErrnoException, '');
      return;
    }

    if (opts.all) {
      cb(null, pool);
    } else {
      cb(null, pool[0].address, pool[0].family);
    }
  };
}

function isNullBodyStatus(status: number): boolean {
  return status < 200 || status === 204 || status === 205 || status === 304;
}

function pinnedHttpRequest(
  url: URL,
  validatedAddresses: string[],
  options: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    timeoutMs: number;
  }
): Promise<globalThis.Response> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const pinnedLookup = createPinnedLookup(validatedAddresses);

    const requestHeaders: Record<string, string> = {
      'User-Agent': 'MonorityHub-Monitor/1.0',
      'Accept-Encoding': 'identity',
      ...options.headers,
    };

    const hasBody =
      options.body !== undefined && options.method !== 'GET' && options.method !== 'HEAD';
    if (hasBody && !Object.keys(requestHeaders).some((k) => k.toLowerCase() === 'content-length')) {
      requestHeaders['Content-Length'] = String(Buffer.byteLength(options.body!, 'utf8'));
    }

    let settled = false;
    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ''),
        port: url.port ? Number.parseInt(url.port, 10) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method: options.method,
        headers: requestHeaders,
        lookup: pinnedLookup as unknown as http.RequestOptions['lookup'],
        ...(isHttps ? { servername: url.hostname.replace(/^\[|\]$/g, '') } : {}),
      },
      (res) => {
        if (settled) {
          res.destroy();
          return;
        }
        settled = true;
        clearTimeout(timer);

        const status = res.statusCode ?? 502;
        const statusText = res.statusMessage ?? '';
        const webHeaders = new Headers();
        for (const [key, val] of Object.entries(res.headers)) {
          if (Array.isArray(val)) {
            for (const item of val) webHeaders.append(key, item);
          } else if (typeof val === 'string') {
            webHeaders.set(key, val);
          }
        }

        if (options.method === 'HEAD' || isNullBodyStatus(status) || (status >= 300 && status < 400)) {
          res.resume();
          resolve(new Response(null, { status, statusText, headers: webHeaders }));
          return;
        }

        const webStream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
        resolve(new Response(webStream, { status, statusText, headers: webHeaders }));
      }
    );

    const timer = setTimeout(() => {
      req.destroy(new Error('Délai réseau dépassé.'));
    }, options.timeoutMs);

    req.once('error', finishError);

    if (hasBody) {
      req.write(options.body);
    }
    req.end();
  });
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
    const { url, addresses } = await assertSafePublicUrl(currentUrl);
    const response = await pinnedHttpRequest(url, addresses, {
      method,
      headers: activeHeaders,
      body: method !== 'GET' && method !== 'HEAD' ? body : undefined,
      timeoutMs,
    });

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
