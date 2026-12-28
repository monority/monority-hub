import type { Express } from 'express';
import {
  checkLoginRateLimit,
  clearLoginAttempts,
  extractBearerToken,
  getActiveVaultKey,
  hashPasswordScrypt,
  initializeVaultKeyFromSecret,
  issueSessionToken,
  requireAuth,
  revokeSessionToken,
  verifyEnvPassword,
  verifyPasswordScrypt,
  verifySessionToken,
} from './auth.ts';
import { getEnvMasterPassword, IS_PROD } from './config.ts';
import { runFullDomainScan } from './domainScanner.ts';
import {
  proxyGitHubGet,
  resolveGitHubToken,
  sanitizeGitHubTokenInput,
  validateGitHubApiPath,
  verifyGitHubConnection,
} from './githubProxy.ts';
import {
  getLocalGitStatus,
  openLocalProjectTool,
  runLocalGitAction,
  runSafeLocalCommand,
} from './localRunner.ts';
import {
  detectLocalWorkspaceSuggestions,
  scanLocalDirectoryOnServer,
} from './localScanner.ts';
import { readLimitedText, safeFetchWithRedirects } from './networkGuard.ts';
import { getOrCreateVaultSalt, readDiskStore, writeDiskStore } from './store.ts';
import {
  decryptStateEnvSecrets,
  encryptStateEnvSecrets,
  encryptStringAtRest,
} from './vaultCrypto.ts';

export function registerApiRoutes(app: Express): void {
  // Hardened response headers on all API endpoints (no caching of sensitive .env state)
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  // Liveness endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: IS_PROD ? 'production' : 'development' });
  });

  // Auth status
  app.get('/api/auth/status', (req, res) => {
    const envPass = getEnvMasterPassword();
    const store = readDiskStore();
    const configured = Boolean(envPass || store.authHash);
    const hasToken = Boolean(verifySessionToken(extractBearerToken(req)));
    const hasVaultKey = Boolean(getActiveVaultKey(store.vaultSalt));
    res.json({
      configured,
      envOverride: Boolean(envPass),
      authenticated: hasToken && hasVaultKey,
      hasServerState: Boolean(store.state),
      updatedAt: store.updatedAt ?? null,
    });
  });

  // One-time first-run master password setup (only when no env password & no stored hash)
  app.post('/api/auth/setup', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkLoginRateLimit(clientIp)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
      return;
    }

    const envPass = getEnvMasterPassword();
    if (envPass) {
      res.status(409).json({
        error: 'Le mot de passe maître est déjà défini via variable d’environnement.',
      });
      return;
    }

    const store = readDiskStore();
    if (store.authHash) {
      res.status(409).json({ error: 'Un mot de passe maître est déjà configuré sur ce serveur.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) {
      res.status(400).json({ error: 'Choisis un mot de passe d’au moins 8 caractères.' });
      return;
    }

    const { salt: vaultSalt } = getOrCreateVaultSalt(store);
    const vaultKey = initializeVaultKeyFromSecret(password, vaultSalt);

    const rawInitialState =
      req.body?.initialState &&
      typeof req.body.initialState === 'object' &&
      !Array.isArray(req.body.initialState)
        ? (req.body.initialState as Record<string, unknown>)
        : undefined;

    const encryptedInitialState = rawInitialState
      ? encryptStateEnvSecrets(rawInitialState, vaultKey)
      : store.state;

    const now = new Date().toISOString();
    writeDiskStore({
      ...store,
      authHash: hashPasswordScrypt(password),
      vaultSalt,
      state: encryptedInitialState,
      updatedAt: rawInitialState ? now : store.updatedAt,
    });

    clearLoginAttempts(clientIp);
    const session = issueSessionToken();
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      hasServerState: Boolean(encryptedInitialState),
    });
  });

  // Login
  app.post('/api/auth/login', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkLoginRateLimit(clientIp)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const envPass = getEnvMasterPassword();
    const store = readDiskStore();

    let ok = false;
    if (envPass) {
      ok = verifyEnvPassword(password, envPass);
    } else if (store.authHash) {
      ok = verifyPasswordScrypt(password, store.authHash);
    } else {
      res.status(400).json({ error: 'Aucun mot de passe maître configuré.' });
      return;
    }

    if (!ok) {
      res.status(401).json({ error: 'Mot de passe maître incorrect.' });
      return;
    }

    const { salt: vaultSalt, created: saltCreated } = getOrCreateVaultSalt(store);
    const vaultKey = initializeVaultKeyFromSecret(password, vaultSalt);

    // Upgrade legacy stores seamlessly (persist vaultSalt & encrypt any legacy plaintext .env values)
    if (saltCreated) {
      const upgradedState = store.state
        ? encryptStateEnvSecrets(store.state, vaultKey)
        : undefined;
      writeDiskStore({
        ...store,
        vaultSalt,
        state: upgradedState,
      });
    }

    clearLoginAttempts(clientIp);
    const session = issueSessionToken();
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      hasServerState: Boolean(store.state),
    });
  });

  // Logout
  app.post('/api/auth/logout', (req, res) => {
    revokeSessionToken(extractBearerToken(req));
    res.json({ ok: true });
  });

  // Hub state sync (multi-device, with transparent AES-256-GCM decrypt/encrypt of .env values)
  app.get('/api/state', requireAuth, (_req, res) => {
    const store = readDiskStore();
    const vaultKey = getActiveVaultKey(store.vaultSalt);
    if (!vaultKey) {
      res.status(401).json({ error: 'Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.' });
      return;
    }

    const decryptedState = store.state
      ? decryptStateEnvSecrets(store.state, vaultKey)
      : null;

    res.json({
      state: decryptedState,
      updatedAt: store.updatedAt ?? null,
    });
  });

  app.put('/api/state', requireAuth, (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Payload d’état invalide.' });
      return;
    }

    const store = readDiskStore();
    const vaultKey = getActiveVaultKey(store.vaultSalt);
    if (!vaultKey) {
      res.status(401).json({ error: 'Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.' });
      return;
    }

    const now = new Date().toISOString();
    const encryptedState = encryptStateEnvSecrets(body as Record<string, unknown>, vaultKey);

    writeDiskStore({
      ...store,
      state: encryptedState,
      updatedAt: now,
    });
    res.json({ ok: true, updatedAt: now });
  });

  // Real Domain Scanner (DNS + TLS/SSL + HTTP Security Headers + RDAP)
  app.post('/api/domain/scan', requireAuth, async (req, res) => {
    const domain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    try {
      const report = await runFullDomainScan(domain);
      res.json(report);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur lors du scan du domaine.',
      });
    }
  });

  // Server-side Uptime Probe
  app.post('/api/uptime/check', requireAuth, async (req, res) => {
    const targetUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const checkedAt = new Date().toISOString();
    try {
      const result = await safeFetchWithRedirects(targetUrl, {
        method: 'GET',
        timeoutMs: 6500,
      });
      res.json({
        checkedAt,
        ok: result.response.status >= 200 && result.response.status < 400,
        statusCode: result.response.status,
        latencyMs: result.latencyMs,
        finalUrl: result.finalUrl,
      });
    } catch (err) {
      res.json({
        checkedAt,
        ok: false,
        statusCode: 0,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'Service injoignable.',
      });
    }
  });

  // Server-side HTTP Endpoint Tester (Ops Toolbox)
  app.post('/api/tools/http-test', requireAuth, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const rawMethod =
      typeof req.body?.method === 'string' ? req.body.method.toUpperCase() : 'GET';
    const allowedMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
    if (!allowedMethods.has(rawMethod)) {
      res.status(400).json({ error: 'Méthode HTTP non supportée.' });
      return;
    }

    const customHeaders: Record<string, string> = {};
    if (req.body?.headers && typeof req.body.headers === 'object') {
      for (const [k, v] of Object.entries(req.body.headers as Record<string, unknown>)) {
        if (typeof v === 'string' && /^[A-Za-z0-9-]+$/.test(k) && k.toLowerCase() !== 'host') {
          customHeaders[k] = v.slice(0, 1024);
        }
      }
    }

    const rawBody =
      typeof req.body?.body === 'string' ? req.body.body.slice(0, 64 * 1024) : undefined;

    try {
      const result = await safeFetchWithRedirects(rawUrl, {
        method: rawMethod,
        headers: customHeaders,
        body: rawBody,
        timeoutMs: 8000,
      });
      const headersOut: Record<string, string> = {};
      result.response.headers.forEach((value, key) => {
        headersOut[key] = value;
      });
      const { text, truncated } =
        rawMethod === 'HEAD'
          ? { text: '', truncated: false }
          : await readLimitedText(result.response, 48 * 1024);

      res.json({
        status: result.response.status,
        statusText: result.response.statusText,
        latencyMs: result.latencyMs,
        finalUrl: result.finalUrl,
        redirects: result.redirects,
        headers: headersOut,
        bodyPreview: text,
        truncated,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Échec de la requête HTTP.',
      });
    }
  });

  // Local machine folder suggestions (only helpful when running on the user's own PC)
  app.get('/api/local/info', requireAuth, async (_req, res) => {
    try {
      const info = await detectLocalWorkspaceSuggestions();
      res.json(info);
    } catch {
      res.json({ platform: process.platform, homeDir: '', suggestedDirs: [] });
    }
  });

  // Fast Local Project Folder Scanner (allowlisted manifests & .env* only, skips node_modules/.git/target)
  app.post('/api/local/scan', requireAuth, async (req, res) => {
    const folderPath = typeof req.body?.path === 'string' ? req.body.path : '';
    try {
      const payload = await scanLocalDirectoryOnServer(folderPath);
      res.json(payload);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de scanner ce dossier local.',
      });
    }
  });

  // Local Git status inspection (branch, dirty files, ahead/behind, last commit)
  app.post('/api/local/git-status', requireAuth, async (req, res) => {
    const folderPath = typeof req.body?.path === 'string' ? req.body.path : '';
    try {
      const status = await getLocalGitStatus(folderPath);
      res.json(status);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de lire l’état Git local.',
      });
    }
  });

  // Safe local Git actions (status | fetch | pull --ff-only)
  app.post('/api/local/git-action', requireAuth, async (req, res) => {
    const folderPath = typeof req.body?.path === 'string' ? req.body.path : '';
    const action = req.body?.action;
    if (action !== 'status' && action !== 'fetch' && action !== 'pull') {
      res.status(400).json({ error: 'Action Git non supportée (status, fetch, pull).' });
      return;
    }
    try {
      const result = await runLocalGitAction(folderPath, action);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Échec de l’action Git locale.',
      });
    }
  });

  // Allowlisted local command execution (git, npm/pnpm/yarn/bun, cargo, node, docker — shell: false)
  app.post('/api/local/exec', requireAuth, async (req, res) => {
    const folderPath = typeof req.body?.path === 'string' ? req.body.path : '';
    const command = typeof req.body?.command === 'string' ? req.body.command : '';
    try {
      const result = await runSafeLocalCommand(folderPath, command);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Commande refusée ou dossier introuvable.',
      });
    }
  });

  // Open local project in VS Code, native terminal, or OS file explorer
  app.post('/api/local/open', requireAuth, async (req, res) => {
    const folderPath = typeof req.body?.path === 'string' ? req.body.path : '';
    const target = req.body?.target;
    if (target !== 'vscode' && target !== 'terminal' && target !== 'folder') {
      res.status(400).json({ error: 'Cible d’ouverture invalide (vscode, terminal, folder).' });
      return;
    }
    try {
      const result = await openLocalProjectTool(folderPath, target);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible d’ouvrir ce dossier.',
      });
    }
  });

  // GitHub authentication status & API quota (never exposes the raw token)
  app.get('/api/github/status', requireAuth, async (req, res) => {
    const store = readDiskStore();
    const vaultKey = getActiveVaultKey(store.vaultSalt);
    if (!vaultKey) {
      res.status(401).json({ error: 'Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.' });
      return;
    }

    const { token, source } = resolveGitHubToken(store, vaultKey);
    const shouldVerify = req.query?.verify === '1' || req.query?.verify === 'true';
    if (!shouldVerify) {
      res.json({
        configured: Boolean(token),
        source,
      });
      return;
    }

    const status = await verifyGitHubConnection(token, source);
    res.json(status);
  });

  // Save a write-only Personal Access Token encrypted inside DiskStore (verified first)
  app.put('/api/github/token', requireAuth, async (req, res) => {
    const store = readDiskStore();
    const vaultKey = getActiveVaultKey(store.vaultSalt);
    if (!vaultKey) {
      res.status(401).json({ error: 'Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.' });
      return;
    }

    let cleanToken: string;
    try {
      cleanToken = sanitizeGitHubTokenInput(req.body?.token);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Token GitHub invalide.',
      });
      return;
    }

    const verification = await verifyGitHubConnection(cleanToken, 'vault');
    if (!verification.valid) {
      res.status(400).json({
        error: verification.error ?? 'Token GitHub refusé par api.github.com.',
      });
      return;
    }

    const encryptedToken = encryptStringAtRest(cleanToken, vaultKey);
    writeDiskStore({
      ...store,
      githubToken: encryptedToken,
      updatedAt: new Date().toISOString(),
    });

    res.json(verification);
  });

  // Remove the encrypted GitHub token from the vault (falls back to GITHUB_TOKEN env var if set)
  app.delete('/api/github/token', requireAuth, async (_req, res) => {
    const store = readDiskStore();
    const vaultKey = getActiveVaultKey(store.vaultSalt);
    if (!vaultKey) {
      res.status(401).json({ error: 'Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.' });
      return;
    }

    const { githubToken: _removed, ...restStore } = store;
    writeDiskStore({
      ...restStore,
      updatedAt: new Date().toISOString(),
    });

    const fallback = resolveGitHubToken(restStore, vaultKey);
    const status = await verifyGitHubConnection(fallback.token, fallback.source);
    res.json(status);
  });

  // Strict read-only GitHub REST API proxy (GET only, https://api.github.com allowlisted paths)
  app.post('/api/github/proxy', requireAuth, async (req, res) => {
    const store = readDiskStore();
    const vaultKey = getActiveVaultKey(store.vaultSalt);
    if (!vaultKey) {
      res.status(401).json({ error: 'Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.' });
      return;
    }

    const rawPath = typeof req.body?.path === 'string' ? req.body.path : '';
    let cleanPath: string;
    try {
      cleanPath = validateGitHubApiPath(rawPath);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Chemin API GitHub non autorisé.',
      });
      return;
    }

    const { token } = resolveGitHubToken(store, vaultKey);
    try {
      const result = await proxyGitHubGet(cleanPath, token);
      res.json(result);
    } catch {
      res.status(502).json({
        status: 0,
        data: null,
        error: 'Impossible de joindre api.github.com.',
        rateLimit: {},
      });
    }
  });
}
