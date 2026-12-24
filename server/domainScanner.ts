import dns from 'node:dns/promises';
import tls from 'node:tls';
import {
  assertSafePublicUrl,
  extractApexDomain,
  normalizeDomainInput,
  safeFetchWithRedirects,
} from './networkGuard.ts';

async function inspectTlsCertificate(hostname: string, connectIp: string) {
  return new Promise<{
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
  }>((resolve) => {
    const socket = tls.connect({
      host: connectIp,
      port: 443,
      servername: hostname,
      rejectUnauthorized: false,
      timeout: 5500,
    });

    let settled = false;
    const finish = (result: Awaited<ReturnType<typeof inspectTlsCertificate>>) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      if (!cert || Object.keys(cert).length === 0) {
        finish({ valid: false, authorized: false, error: 'Aucun certificat TLS présenté.' });
        return;
      }

      const validToDate = cert.valid_to ? new Date(cert.valid_to) : null;
      const validFromDate = cert.valid_from ? new Date(cert.valid_from) : null;
      const daysRemaining =
        validToDate && !Number.isNaN(validToDate.getTime())
          ? Math.round((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : undefined;

      const sanList = cert.subjectaltname
        ? cert.subjectaltname
            .split(',')
            .map((s) => s.trim().replace(/^DNS:/i, ''))
            .filter(Boolean)
            .slice(0, 12)
        : [];

      const issuerName =
        cert.issuer?.O ||
        cert.issuer?.CN ||
        (typeof cert.issuer === 'string' ? cert.issuer : undefined);
      const subjectName = cert.subject?.CN;

      finish({
        valid: (daysRemaining ?? -1) >= 0,
        authorized: socket.authorized,
        subject: Array.isArray(subjectName) ? subjectName[0] : subjectName,
        issuer: Array.isArray(issuerName) ? issuerName[0] : issuerName,
        validFrom:
          validFromDate && !Number.isNaN(validFromDate.getTime())
            ? validFromDate.toISOString()
            : undefined,
        validTo:
          validToDate && !Number.isNaN(validToDate.getTime())
            ? validToDate.toISOString()
            : undefined,
        daysRemaining,
        protocol: socket.getProtocol(),
        san: sanList,
      });
    });

    socket.once('timeout', () => {
      finish({ valid: false, authorized: false, error: 'Délai dépassé sur le port 443.' });
    });

    socket.once('error', (err) => {
      finish({
        valid: false,
        authorized: false,
        error: err.message || 'Connexion TLS impossible.',
      });
    });
  });
}

async function fetchRdapDomainInfo(apexDomain: string) {
  try {
    const { response } = await safeFetchWithRedirects(
      `https://rdap.org/domain/${encodeURIComponent(apexDomain)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/rdap+json, application/json' },
        timeoutMs: 6500,
      }
    );
    if (!response.ok) {
      return { error: `RDAP indisponible (${response.status}).` };
    }
    const data = (await response.json()) as {
      events?: Array<{ eventAction?: string; eventDate?: string }>;
      entities?: Array<{ roles?: string[]; vcardArray?: [string, Array<unknown[]>] }>;
      status?: string[];
    };

    const expiration = data.events?.find((e) => e.eventAction === 'expiration')?.eventDate;
    const registration = data.events?.find((e) => e.eventAction === 'registration')?.eventDate;

    let registrar: string | undefined;
    const regEntity = data.entities?.find((e) => e.roles?.includes('registrar'));
    if (regEntity?.vcardArray && Array.isArray(regEntity.vcardArray[1])) {
      const fnEntry = regEntity.vcardArray[1].find(
        (item) => Array.isArray(item) && item[0] === 'fn'
      );
      if (fnEntry && typeof fnEntry[3] === 'string') {
        registrar = fnEntry[3];
      }
    }

    const expDate = expiration ? new Date(expiration) : null;
    const daysUntilExpiry =
      expDate && !Number.isNaN(expDate.getTime())
        ? Math.round((expDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
        : undefined;

    return {
      registrar,
      registeredAt: registration,
      expiresAt: expiration ? expiration.slice(0, 10) : undefined,
      daysUntilExpiry,
      status: (data.status ?? []).slice(0, 4),
    };
  } catch {
    return { error: 'Requête RDAP impossible pour ce TLD.' };
  }
}

export async function runFullDomainScan(rawDomain: string) {
  const domain = normalizeDomainInput(rawDomain);
  if (!domain) {
    throw new Error('Nom de domaine invalide (ex. monority.dev ou mory.monority.dev).');
  }
  const apexDomain = extractApexDomain(domain);

  const { addresses } = await assertSafePublicUrl(`https://${domain}`);

  const [aRecs, aaaaRecs, cnameRecs, mxRecs, nsRecs, txtRecs, dmarcTxt] = await Promise.all([
    dns.resolve4(domain).catch(() => [] as string[]),
    dns.resolve6(domain).catch(() => [] as string[]),
    dns.resolveCname(domain).catch(() => [] as string[]),
    dns.resolveMx(apexDomain).catch(() => [] as Array<{ exchange: string; priority: number }>),
    dns.resolveNs(apexDomain).catch(() => [] as string[]),
    dns.resolveTxt(domain).catch(() => [] as string[][]),
    dns.resolveTxt(`_dmarc.${apexDomain}`).catch(() => [] as string[][]),
  ]);

  const flatTxt = txtRecs.map((chunks) => chunks.join(''));
  const flatDmarc = dmarcTxt.map((chunks) => chunks.join(''));
  const hasSpf = flatTxt.some((t) => t.toLowerCase().includes('v=spf1'));
  const hasDmarc = flatDmarc.some((t) => t.toLowerCase().includes('v=dmarc1'));

  const [tlsInfo, httpInfo, rdapInfo] = await Promise.all([
    inspectTlsCertificate(domain, addresses[0]),
    (async () => {
      try {
        const res = await safeFetchWithRedirects(`https://${domain}`, {
          method: 'GET',
          timeoutMs: 6500,
        });
        const h = res.response.headers;
        const securityHeaders = {
          hsts: Boolean(h.get('strict-transport-security')),
          csp: Boolean(h.get('content-security-policy')),
          xContentTypeOptions: Boolean(h.get('x-content-type-options')),
          xFrameOptions: Boolean(h.get('x-frame-options')),
          referrerPolicy: Boolean(h.get('referrer-policy')),
        };
        const score = Object.values(securityHeaders).filter(Boolean).length;
        return {
          ok: res.response.ok,
          statusCode: res.response.status,
          finalUrl: res.finalUrl,
          latencyMs: res.latencyMs,
          redirects: res.redirects,
          serverHeader: h.get('server') || undefined,
          securityHeaders,
          securityScore: score,
        };
      } catch (err) {
        return {
          ok: false,
          statusCode: 0,
          latencyMs: 0,
          redirects: [] as Array<{ url: string; status: number }>,
          securityHeaders: {
            hsts: false,
            csp: false,
            xContentTypeOptions: false,
            xFrameOptions: false,
            referrerPolicy: false,
          },
          securityScore: 0,
          error: err instanceof Error ? err.message : 'Erreur HTTP',
        };
      }
    })(),
    fetchRdapDomainInfo(apexDomain),
  ]);

  return {
    domain,
    apexDomain,
    scannedAt: new Date().toISOString(),
    dns: {
      a: aRecs,
      aaaa: aaaaRecs,
      cname: cnameRecs,
      mx: mxRecs.sort((x, y) => x.priority - y.priority).map((m) => `${m.priority} ${m.exchange}`),
      ns: nsRecs,
      txt: flatTxt.slice(0, 10),
      hasSpf,
      hasDmarc,
    },
    tls: tlsInfo,
    http: httpInfo,
    rdap: rdapInfo,
  };
}
