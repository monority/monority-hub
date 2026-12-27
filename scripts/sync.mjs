import fs from 'node:fs/promises';
import path from 'node:path';

const API_BASE = 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN || '';

const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'monority-hub-sync',
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

async function ghJson(endpoint) {
  const res = await fetch(`${API_BASE}${endpoint}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} sur ${endpoint}`);
  }
  return res.json();
}

function decodeBase64(b64) {
  return Buffer.from(b64.replace(/\s+/g, ''), 'base64').toString('utf8');
}

function esc(str) {
  return String(str || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function slugify(input) {
  return (
    String(input || 'app')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'app'
  );
}

async function fetchNpmLatestVersion(pkgName) {
  if (!pkgName) return null;
  try {
    const encoded = encodeURIComponent(pkgName).replace(/%40/g, '@');
    const res = await fetch(`https://registry.npmjs.org/${encoded}/latest`, {
      headers: { Accept: 'application/json', 'User-Agent': 'monority-hub-sync' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.version ? `v${String(data.version).replace(/^v/, '')}` : null;
  } catch {
    return null;
  }
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function fetchAppState(app) {
  // `repo` reste le depot source (eventuellement prive). `releaseRepo` (optionnel)
  // est le depot public ou sont publies les binaires et les releases.
  const releaseRepo = app.releaseRepo || app.repo;
  const sourceRepoData = await ghJson(`/repos/${app.repo}`);
  const releaseRepoData =
    releaseRepo === app.repo ? sourceRepoData : await ghJson(`/repos/${releaseRepo}`);
  const repoData = sourceRepoData || releaseRepoData;

  const hasLocalLicense = await fileExists(path.resolve('licenses', `${app.slug}-LICENSE.txt`));
  const defaultLicenseLabel = app.license || (hasLocalLicense ? 'LICENSE' : '—');

  if (!repoData) {
    console.warn(`[skip] Dépôt introuvable ou privé sans token : ${app.repo}`);
    const npmVersion = await fetchNpmLatestVersion(app.npmPackage);
    return {
      ...app,
      latestVersion: npmVersion || '—',
      releaseUrl: npmVersion
        ? `https://www.npmjs.com/package/${app.npmPackage}`
        : `https://github.com/${releaseRepo}/releases`,
      downloads: {},
      licenseSpdx: defaultLicenseLabel,
      docContent: null,
      licenseContent: null,
      releases: [],
    };
  }

  let releases = (await ghJson(`/repos/${releaseRepo}/releases?per_page=5`)) || [];
  releases = releases.filter((r) => !r.draft);

  if (releases.length === 0) {
    const tags = (await ghJson(`/repos/${releaseRepo}/tags?per_page=5`)) || [];
    releases = tags.map((t) => ({
      tag_name: t.name,
      name: `Tag ${t.name}`,
      published_at: repoData.pushed_at,
      body: 'Tag Git détecté automatiquement.',
      html_url: `https://github.com/${releaseRepo}/releases/tag/${encodeURIComponent(t.name)}`,
      assets: [],
    }));
  }

  const latest = releases.find((r) => !r.prerelease) || releases[0];
  const npmVersion = !latest && app.npmPackage ? await fetchNpmLatestVersion(app.npmPackage) : null;

  const assets = latest?.assets || [];
  const findAsset = (re) => assets.find((a) => re.test(a.name || ''))?.browser_download_url || '';
  const downloads = {
    windows: findAsset(/portable\.exe$/i) || findAsset(/setup\.exe$/i) || findAsset(/\.exe$/i) || findAsset(/\.msi$/i),
    macos: findAsset(/universal\.dmg$/i) || findAsset(/\.dmg$/i) || findAsset(/macos.*\.tar\.gz$/i),
    linux: findAsset(/\.AppImage$/i) || findAsset(/\.deb$/i) || findAsset(/linux.*\.tar\.gz$/i),
    npm: findAsset(/\.tgz$/i),
  };
  let docContent = null;
  let licenseContent = null;
  let licenseSpdx =
    app.license ||
    (repoData.license?.spdx_id && repoData.license.spdx_id !== 'NOASSERTION'
      ? repoData.license.spdx_id
      : 'LICENSE');

  const contentRepo = sourceRepoData ? app.repo : releaseRepo;

  if (app.syncDocs) {
    const docEndpoint =
      app.docPath && app.docPath !== 'README.md'
        ? `/repos/${contentRepo}/contents/${app.docPath}`
        : `/repos/${contentRepo}/readme`;
    const docData = await ghJson(docEndpoint);
    if (docData?.content) {
      docContent = decodeBase64(docData.content);
    }
  }

  if (app.syncLicenses) {
    const licData = await ghJson(`/repos/${contentRepo}/license`);
    if (licData?.content) {
      licenseContent = decodeBase64(licData.content);
      if (!app.license && licData.license?.spdx_id && licData.license.spdx_id !== 'NOASSERTION') {
        licenseSpdx = licData.license.spdx_id;
      }
    }
  }

  return {
    ...app,
    summary: app.summary || repoData.description || '',
    homepage: app.homepage || repoData.homepage || '',
    latestVersion: latest?.tag_name || npmVersion || '—',
    releaseUrl:
      latest?.html_url ||
      (npmVersion
        ? `https://www.npmjs.com/package/${app.npmPackage}`
        : `https://github.com/${releaseRepo}/releases`),
    downloads,
    licenseSpdx,
    docContent,
    licenseContent,
    releases,
  };
}

async function discoverPublicRepos(owner, existingApps) {
  const repos = (await ghJson(`/users/${owner}/repos?per_page=100&sort=updated`)) || [];
  const known = new Set(existingApps.map((a) => a.repo.toLowerCase()));
  const discovered = [];
  for (const r of repos) {
    if (r.fork || r.archived) continue;
    if (known.has(r.full_name.toLowerCase())) continue;
    discovered.push({
      slug: slugify(r.name),
      name: r.name,
      repo: r.full_name,
      summary: r.description || '',
      homepage: r.homepage || '',
      docPath: 'README.md',
    });
  }
  return discovered;
}

async function main() {
  const raw = await fs.readFile(path.resolve('apps.json'), 'utf8');
  const manifest = JSON.parse(raw);
  const opts = manifest.options || {};
  const syncDocs = opts.syncDocs !== false;
  const syncLicenses = opts.syncLicenses !== false;
  const generateReleasesLog = opts.generateReleasesLog !== false;

  if (syncDocs) await fs.mkdir(path.resolve('docs'), { recursive: true });
  if (syncLicenses) await fs.mkdir(path.resolve('licenses'), { recursive: true });

  let appList = Array.isArray(manifest.apps) ? [...manifest.apps] : [];
  if (opts.autoDiscoverOwner && manifest.owner) {
    const extra = await discoverPublicRepos(manifest.owner, appList);
    appList = [...appList, ...extra];
  }

  const results = [];
  for (const app of appList) {
    console.log(`Synchronisation de ${app.repo}...`);
    let state;
    try {
      state = await fetchAppState({ ...app, syncDocs, syncLicenses });
    } catch (err) {
      // Un depot inaccessible ou une erreur API ne doit pas bloquer la synchro des autres apps.
      console.warn(`[skip] Echec de synchronisation de ${app.repo} : ${err.message}`);
      const hasLocalLicense = await fileExists(path.resolve('licenses', `${app.slug}-LICENSE.txt`));
      state = {
        ...app,
        latestVersion: '—',
        releaseUrl: `https://github.com/${app.releaseRepo || app.repo}/releases`,
        downloads: {},
        licenseSpdx: app.license || (hasLocalLicense ? 'LICENSE' : '—'),
        docContent: null,
        licenseContent: null,
        releases: [],
      };
    }
    results.push(state);

    const safeSlug = slugify(app.slug || app.name || 'app');
    const docsDir = path.resolve('docs');
    const licensesDir = path.resolve('licenses');

    if (syncDocs && state.docContent) {
      const targetDoc = path.resolve(docsDir, `${safeSlug}.md`);
      if (targetDoc.startsWith(docsDir + path.sep)) {
        await fs.writeFile(targetDoc, state.docContent, 'utf8');
      }
    }
    if (syncLicenses && state.licenseContent) {
      const targetLic = path.resolve(licensesDir, `${safeSlug}-LICENSE.txt`);
      if (targetLic.startsWith(licensesDir + path.sep)) {
        await fs.writeFile(targetLic, state.licenseContent, 'utf8');
      }
    }
  }

  const readme = [
    `# ${manifest.title || 'Monority — Applications & Outils'}`,
    '',
    manifest.description || '',
    '',
    '## Applications',
    '',
  ];

  const headersRow = ['Application', 'Présentation', 'Dernière version'];
  const sepRow = ['---', '---', '---'];
  if (syncDocs) {
    headersRow.push('Doc');
    sepRow.push('---');
  }
  if (syncLicenses) {
    headersRow.push('Licence');
    sepRow.push('---');
  }
  readme.push(`| ${headersRow.join(' | ')} |`, `| ${sepRow.join(' | ')} |`);

  for (const app of results) {
    const publicRepo = app.releaseRepo || app.repo;
    const dlParts = [];
    if (app.downloads?.windows) dlParts.push(`[Win](${app.downloads.windows})`);
    if (app.downloads?.macos) dlParts.push(`[macOS](${app.downloads.macos})`);
    if (app.downloads?.linux) dlParts.push(`[Linux](${app.downloads.linux})`);
    if (app.downloads?.npm) dlParts.push(`[.tgz](${app.downloads.npm})`);
    const versionCell =
      dlParts.length > 0
        ? `[\`${esc(app.latestVersion)}\`](${app.releaseUrl}) · ${dlParts.join(' / ')}`
        : `[\`${esc(app.latestVersion)}\`](${app.releaseUrl})`;
    const cols = [
      `**[${esc(app.name)}](https://github.com/${publicRepo})**`,
      esc(app.summary || '—'),
      versionCell,
    ];
    if (syncDocs) cols.push(`[docs/${app.slug}.md](./docs/${app.slug}.md)`);
    if (syncLicenses) cols.push(`[${esc(app.licenseSpdx)}](./licenses/${app.slug}-LICENSE.txt)`);
    readme.push(`| ${cols.join(' | ')} |`);
  }

  readme.push('', '## Présentation rapide', '');
  for (const app of results) {
    const publicRepo = app.releaseRepo || app.repo;
    readme.push(`### ${app.name}`, '', app.summary || '—', '');
    const links = [
      `[Dépôt GitHub](https://github.com/${publicRepo})`,
      `[Releases (${app.latestVersion})](${app.releaseUrl})`,
    ];
    if (app.downloads?.windows) links.push(`[Windows](${app.downloads.windows})`);
    if (app.downloads?.macos) links.push(`[macOS](${app.downloads.macos})`);
    if (app.downloads?.linux) links.push(`[Linux](${app.downloads.linux})`);
    if (app.downloads?.npm) links.push(`[Tarball npm](${app.downloads.npm})`);
    if (app.homepage) links.push(`[Site / Démo](${app.homepage})`);
    if (syncDocs) links.push(`[Documentation](./docs/${app.slug}.md)`);
    if (syncLicenses) links.push(`[Licence ${app.licenseSpdx}](./licenses/${app.slug}-LICENSE.txt)`);
    readme.push(`- ${links.join(' · ')}`, '');
  }

  await fs.writeFile(path.resolve('README.md'), readme.join('\n'), 'utf8');

  if (generateReleasesLog) {
    const log = [`# Journal des versions — ${manifest.title || 'Monority'}`, ''];
    for (const app of results) {
      const publicRepo = app.releaseRepo || app.repo;
      log.push(`## ${app.name} (\`${publicRepo}\`)`, '');
      for (const rel of (app.releases || []).slice(0, 5)) {
        const date = rel.published_at ? rel.published_at.slice(0, 10) : '—';
        log.push(
          `### [\`${rel.tag_name}\`](${rel.html_url}) — ${rel.name || rel.tag_name} (${date})`,
          ''
        );
        log.push((rel.body || 'Aucune note de version.').trim().split('\n').slice(0, 12).join('\n'), '');
      }
    }
    await fs.writeFile(path.resolve('RELEASES.md'), log.join('\n'), 'utf8');
  }

  console.log(`Terminé : ${results.length} application(s) synchronisée(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
