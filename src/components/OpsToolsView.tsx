import { useMemo, useState } from 'react';
import {
  Check,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  Wrench,
} from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Callout } from '@monority/ui/callout';
import { Card } from '@monority/ui/card';
import { CopyButton } from '@monority/ui/copy-button';
import { Input } from '@monority/ui/input';
import { JsonViewer } from '@monority/ui/json-viewer';
import { SegmentedControl } from '@monority/ui/segmented-control';
import { Select } from '@monority/ui/select';
import { Textarea } from '@monority/ui/textarea';
import { isTauriRuntime, runHttpTestServer, type HttpTestResult } from '../lib/apiClient';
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
  const maxValid = Math.floor(256 / alphabet.length) * alphabet.length;
  const chars: string[] = [];
  const pool = new Uint8Array(48);
  while (chars.length < 24) {
    window.crypto.getRandomValues(pool);
    for (let i = 0; i < pool.length && chars.length < 24; i += 1) {
      if (pool[i] < maxValid) {
        chars.push(alphabet[pool[i] % alphabet.length]);
      }
    }
  }
  return chars.join('');
}

export function OpsToolsView({
  projects,
  services,
  onInjectEnvSecret,
}: OpsToolsViewProps) {
  const [format, setFormat] = useState<SecretFormat>('bearer');
  const [secretValue, setSecretValue] = useState<string>(() => generateCryptoSecret('bearer'));
  const [targetProjectId, setTargetProjectId] = useState<string>(projects[0]?.id ?? '');
  const [targetKey, setTargetKey] = useState('API_SECRET_TOKEN');
  const [targetScope, setTargetScope] = useState<EnvScope>('prod');
  const [injectedOk, setInjectedOk] = useState(false);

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

  const parsedJsonBody = useMemo(() => {
    if (!httpResult?.bodyPreview) return null;
    try {
      const parsed: unknown = JSON.parse(httpResult.bodyPreview);
      if (parsed && typeof parsed === 'object') return parsed;
      return null;
    } catch {
      return null;
    }
  }, [httpResult]);

  const handleRegenerate = (nextFormat?: SecretFormat) => {
    const f = nextFormat ?? format;
    if (nextFormat) setFormat(nextFormat);
    setSecretValue(generateCryptoSecret(f));
    setInjectedOk(false);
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--mr-text-primary)]">
          Outils Ops & Réseau
        </h1>
        <p className="mt-1 text-sm text-[var(--mr-text-secondary)]">
          Générateur cryptographique de secrets relié au Coffre .env et testeur HTTP côté serveur (sans blocage CORS).
        </p>
      </div>

      {/* Tool 1: .env Secret Generator */}
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--mr-text-primary)]">
              <KeyRound className="h-4 w-4 text-[var(--mr-text-secondary)]" />
              <span>Générateur de secrets .env</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--mr-text-secondary)]">
              Généré localement via Web Crypto (<span className="font-mono">getRandomValues</span>) avec injection directe dans un projet.
            </p>
          </div>

          <SegmentedControl
            size="sm"
            value={format}
            onValueChange={(v) => handleRegenerate(v as SecretFormat)}
            options={[
              { value: 'bearer', label: 'Token mn_' },
              { value: 'hex256', label: 'Hex 256b' },
              { value: 'base64url', label: 'Base64URL' },
              { value: 'uuid', label: 'UUID v4' },
              { value: 'password', label: 'Mot de passe' },
            ]}
          />
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Input size="sm" readOnly value={secretValue} inputClassName="font-mono" />
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              size="sm"
              variant="outline"
              iconLeading={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => handleRegenerate()}
            >
              Régénérer
            </Button>
            <CopyButton
              value={secretValue}
              label="Copier"
              copiedLabel="Copié"
              size="sm"
              variant="primary"
            />
          </div>
        </div>

        <form
          onSubmit={handleInject}
          className="grid grid-cols-1 gap-2.5 border-t border-[var(--mr-border-subtle)] pt-4 sm:grid-cols-6"
        >
          <div className="sm:col-span-2">
            <Select
              size="sm"
              value={targetProjectId}
              onChange={(e) => setTargetProjectId(e.target.value)}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Input
              size="sm"
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              placeholder="NOM_DE_CLE"
              inputClassName="font-mono"
            />
          </div>
          <div>
            <Select
              size="sm"
              value={targetScope}
              onChange={(e) => setTargetScope(e.target.value as EnvScope)}
              options={[
                { value: 'local', label: 'local' },
                { value: 'dev', label: 'dev' },
                { value: 'staging', label: 'staging' },
                { value: 'prod', label: 'prod' },
              ]}
            />
          </div>
          <div>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              fullWidth
              iconLeading={
                injectedOk ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )
              }
            >
              {injectedOk ? 'Ajouté' : 'Envoyer au .env'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Tool 2: Server-Side HTTP Endpoint Tester */}
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--mr-text-primary)]">
              <Wrench className="h-4 w-4 text-[var(--mr-text-secondary)]" />
              <span>Testeur HTTP / Endpoints (serveur)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--mr-text-secondary)]">
              {isTauriRuntime()
                ? 'Exécute des requêtes publiques depuis le backend Rust natif sans limite CORS (hôtes privés bloqués).'
                : 'Exécute des requêtes publiques depuis le backend Node.js sans limite CORS (hôtes privés bloqués).'}
            </p>
          </div>
          {publicServices.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {publicServices.slice(0, 4).map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant="ghost"
                  onClick={() => s.url && setUrl(s.url)}
                >
                  {s.name.split(' ')[0]}
                </Button>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleRunHttp(e)} className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="sm:w-28">
              <Select
                size="sm"
                value={method}
                onChange={(e) => setMethod(e.target.value as typeof method)}
                options={['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({
                  value: m,
                  label: m,
                }))}
              />
            </div>
            <div className="min-w-0 flex-1">
              <Input
                size="sm"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://monority.dev/companion/latest.json"
                required
                inputClassName="font-mono"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={testingHttp}
              iconLeading={<Send className="h-3.5 w-3.5" />}
            >
              {testingHttp ? 'Envoi…' : 'Envoyer'}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Textarea
              label="En-têtes (un par ligne, Clé: Valeur)"
              value={rawHeaders}
              onChange={(e) => setRawHeaders(e.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
            <Textarea
              label="Corps de requête (POST / PUT / PATCH)"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={method === 'GET' || method === 'HEAD'}
              rows={3}
              placeholder='{"ping": true}'
              className="font-mono text-xs"
            />
          </div>
        </form>

        {httpError && <Callout size="sm" tone="danger" description={httpError} />}

        {httpResult && (
          <div className="space-y-3 border-t border-[var(--mr-border-subtle)] pt-4">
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
              <span className="text-[var(--mr-text-tertiary)]">·</span>
              <span className="text-[var(--mr-text-primary)]">{httpResult.latencyMs} ms</span>
              {httpResult.redirects.length > 0 && (
                <>
                  <span className="text-[var(--mr-text-tertiary)]">·</span>
                  <span className="text-[var(--mr-text-secondary)]">
                    {httpResult.redirects.length} redirection(s)
                  </span>
                </>
              )}
              <span className="truncate text-[var(--mr-text-tertiary)]">{httpResult.finalUrl}</span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <div className="max-h-72 overflow-auto rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3">
                <p className="mb-1.5 text-[11px] font-semibold text-[var(--mr-text-primary)]">
                  En-têtes de réponse
                </p>
                <dl className="space-y-1 font-mono text-[11px]">
                  {Object.entries(httpResult.headers).map(([k, v]) => (
                    <div key={k} className="break-all">
                      <dt className="inline text-[var(--mr-text-tertiary)]">{k}: </dt>
                      <dd className="inline text-[var(--mr-text-primary)]">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="max-h-72 overflow-auto rounded-md border border-[var(--mr-border-default)] bg-[var(--mr-bg-sunken)] p-3 lg:col-span-2">
                <p className="mb-1.5 text-[11px] font-semibold text-[var(--mr-text-primary)]">
                  Corps de réponse {httpResult.truncated ? '(tronqué à 48 Ko)' : ''}
                </p>
                {parsedJsonBody !== null ? (
                  <JsonViewer
                    data={parsedJsonBody}
                    size="sm"
                    searchable
                    copyable
                    defaultExpandDepth={2}
                  />
                ) : (
                  <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-[var(--mr-text-primary)]">
                    {httpResult.bodyPreview || '(vide)'}
                  </pre>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
