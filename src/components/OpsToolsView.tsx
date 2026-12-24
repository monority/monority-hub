import { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Wrench,
} from 'lucide-react';
import { runHttpTestServer, type HttpTestResult } from '../lib/apiClient';
import type { EnvScope, RepoEntry, ServiceEntry } from '../types';

interface OpsToolsViewProps {
  projects: RepoEntry[];
  services: ServiceEntry[];
  onInjectEnvSecret: (payload: {
    projectId: string;
    key: string;
    value: string;
    scope: EnvScope;
  }) => void;
}

type SecretFormat = 'hex256' | 'base64url' | 'bearer' | 'uuid' | 'password';

function generateCryptoSecret(format: SecretFormat): string {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);

  if (format === 'uuid') {
    return window.crypto.randomUUID();
  }
  if (format === 'hex256') {
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  if (format === 'base64url' || format === 'bearer') {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return format === 'bearer' ? `mn_${b64}` : b64;
  }

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_';
  const passBytes = new Uint8Array(24);
  window.crypto.getRandomValues(passBytes);
  return Array.from(passBytes)
    .map((b) => alphabet[b % alphabet.length])
    .join('');
}

export function OpsToolsView({
  projects,
  services,
  onInjectEnvSecret,
}: OpsToolsViewProps) {
  // Secret generator state
  const [format, setFormat] = useState<SecretFormat>('bearer');
  const [secretValue, setSecretValue] = useState<string>(() => generateCryptoSecret('bearer'));
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [targetProjectId, setTargetProjectId] = useState<string>(projects[0]?.id ?? '');
  const [targetKey, setTargetKey] = useState('API_SECRET_TOKEN');
  const [targetScope, setTargetScope] = useState<EnvScope>('prod');
  const [injectedOk, setInjectedOk] = useState(false);

  // HTTP tester state
  const [method, setMethod] = useState<'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [url, setUrl] = useState('https://monority.dev');
  const [rawHeaders, setRawHeaders] = useState('Accept: application/json');
  const [body, setBody] = useState('');
  const [testingHttp, setTestingHttp] = useState(false);
  const [httpError, setHttpError] = useState<string | null>(null);
  const [httpResult, setHttpResult] = useState<HttpTestResult | null>(null);

  const publicServices = services.filter((s) => {
    if (!s.url) return false;
    try {
      const h = new URL(s.url).hostname.toLowerCase();
      return h !== 'localhost' && h !== '127.0.0.1';
    } catch {
      return false;
    }
  });

  const handleRegenerate = (nextFormat?: SecretFormat) => {
    const f = nextFormat ?? format;
    if (nextFormat) setFormat(nextFormat);
    setSecretValue(generateCryptoSecret(f));
    setInjectedOk(false);
  };

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(secretValue);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1600);
    } catch {
      // ignore clipboard error
    }
  };

  const handleInject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProjectId || !targetKey.trim()) return;
    onInjectEnvSecret({
      projectId: targetProjectId,
      key: targetKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
      value: secretValue,
      scope: targetScope,
    });
    setInjectedOk(true);
    setTimeout(() => setInjectedOk(false), 2200);
  };

  const handleRunHttp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setTestingHttp(true);
    setHttpError(null);

    const headers: Record<string, string> = {};
    for (const line of rawHeaders.split('\n')) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim();
      if (k && v) headers[k] = v;
    }

    const res = await runHttpTestServer({
      method,
      url: url.trim(),
      headers,
      body: method !== 'GET' && method !== 'HEAD' ? body : undefined,
    });
    setTestingHttp(false);

    if (res.error || !res.data) {
      setHttpError(res.error || 'Échec de la requête.');
      setHttpResult(null);
      return;
    }
    setHttpResult(res.data);
  };

  const formatPreviewBody = (raw: string): string => {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Outils Ops & Réseau
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Générateur cryptographique de secrets relié à ton Coffre .env et testeur HTTP côté serveur (sans blocage CORS).
        </p>
      </div>

      {/* Tool 1: .env Secret Generator */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <KeyRound className="h-4 w-4 text-zinc-500" />
              <span>Générateur de secrets .env</span>
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Généré localement via Web Crypto (<span className="font-mono">getRandomValues</span>) avec injection directe dans un projet.
            </p>
          </div>

          <div className="inline-flex flex-wrap rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
            {(
              [
                ['bearer', 'Token mn_'],
                ['hex256', 'Hex 256b'],
                ['base64url', 'Base64URL'],
                ['uuid', 'UUID v4'],
                ['password', 'Mot de passe'],
              ] as Array<[SecretFormat, string]>
            ).map(([f, label]) => (
              <button
                key={f}
                type="button"
                onClick={() => handleRegenerate(f)}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                  format === f
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            readOnly
            value={secretValue}
            className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => handleRegenerate()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Régénérer</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopySecret()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {copiedSecret ? (
                <Check className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedSecret ? 'Copié' : 'Copier'}</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={handleInject}
          className="mt-4 grid grid-cols-1 gap-2.5 border-t border-zinc-100 pt-4 sm:grid-cols-6 dark:border-zinc-800"
        >
          <select
            value={targetProjectId}
            onChange={(e) => setTargetProjectId(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={targetKey}
            onChange={(e) => setTargetKey(e.target.value)}
            placeholder="NOM_DE_CLE"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <select
            value={targetScope}
            onChange={(e) => setTargetScope(e.target.value as EnvScope)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="local">local</option>
            <option value="dev">dev</option>
            <option value="staging">staging</option>
            <option value="prod">prod</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {injectedOk ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span>{injectedOk ? 'Ajouté au coffre' : 'Envoyer au .env'}</span>
          </button>
        </form>
      </section>

      {/* Tool 2: Server-Side HTTP Endpoint Tester */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Wrench className="h-4 w-4 text-zinc-500" />
              <span>Testeur HTTP / Endpoints (serveur)</span>
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Exécute des requêtes publiques depuis le backend Node.js sans limite CORS (hôtes privés bloqués).
            </p>
          </div>
          {publicServices.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {publicServices.slice(0, 4).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => s.url && setUrl(s.url)}
                  className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                >
                  {s.name.split(' ')[0]}
                </button>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleRunHttp(e)} className="mt-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as typeof method)}
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-zinc-900 sm:w-28 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              {(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://monority.dev/companion/latest.json"
              required
              className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={testingHttp}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {testingHttp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{testingHttp ? 'Envoi…' : 'Envoyer'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                En-têtes (un par ligne, Clé: Valeur)
              </label>
              <textarea
                value={rawHeaders}
                onChange={(e) => setRawHeaders(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-md border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Corps de requête (POST / PUT / PATCH)
              </label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={method === 'GET' || method === 'HEAD'}
                rows={3}
                placeholder='{"ping": true}'
                className="mt-1 w-full rounded-md border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-xs text-zinc-900 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>
        </form>

        {httpError && (
          <div className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {httpError}
          </div>
        )}

        {httpResult && (
          <div className="mt-4 space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
              <span
                className={`font-semibold ${
                  httpResult.status >= 200 && httpResult.status < 400
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                HTTP {httpResult.status} {httpResult.statusText}
              </span>
              <span className="text-zinc-400">·</span>
              <span className="text-zinc-600 dark:text-zinc-300">{httpResult.latencyMs} ms</span>
              {httpResult.redirects.length > 0 && (
                <>
                  <span className="text-zinc-400">·</span>
                  <span className="text-zinc-500">
                    {httpResult.redirects.length} redirection(s)
                  </span>
                </>
              )}
              <span className="truncate text-zinc-400">{httpResult.finalUrl}</span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <div className="max-h-60 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
                <p className="mb-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  En-têtes de réponse
                </p>
                <dl className="space-y-1 font-mono text-[11px]">
                  {Object.entries(httpResult.headers).map(([k, v]) => (
                    <div key={k} className="break-all">
                      <dt className="inline text-zinc-500">{k}: </dt>
                      <dd className="inline text-zinc-800 dark:text-zinc-200">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="max-h-60 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 lg:col-span-2 dark:border-zinc-800 dark:bg-zinc-950">
                <p className="mb-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  Corps de réponse {httpResult.truncated ? '(tronqué à 48 Ko)' : ''}
                </p>
                <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-zinc-800 dark:text-zinc-200">
                  {httpResult.bodyPreview ? formatPreviewBody(httpResult.bodyPreview) : '(vide)'}
                </pre>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
