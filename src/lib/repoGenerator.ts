import companionWorkflowRaw from '../../templates/workflows/monority-companion-release.yml?raw';
import memoryWorkflowRaw from '../../templates/workflows/monority-memory-release.yml?raw';
import guideBuildRaw from '../../templates/workflows/GUIDE-BUILD.md?raw';
import dockerfileLinuxRaw from '../../templates/local-release/Dockerfile.linux-build?raw';
import releaseCompanionPs1Raw from '../../templates/local-release/release-companion.ps1?raw';
import releaseMemoryPs1Raw from '../../templates/local-release/release-memory.ps1?raw';
import syncScriptRaw from '../../scripts/sync.mjs?raw';
import type { GeneratedRepoFile, HubRepoConfig, RepoEntry } from '../types';

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function formatIsoDateShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

export function buildAppsJson(config: HubRepoConfig, entries: RepoEntry[]): string {
  const payload = {
    title: config.title,
    description: config.description,
    options: {
      syncDocs: config.syncDocs,
      syncLicenses: config.syncLicenses,
      generateReleasesLog: config.generateReleasesLog,
    },
    apps: entries.map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      repo: entry.repo,
      ...(entry.releaseRepo ? { releaseRepo: entry.releaseRepo } : {}),
      ...(entry.npmPackage ? { npmPackage: entry.npmPackage } : {}),
      summary: entry.summary,
      ...(entry.homepage ? { homepage: entry.homepage } : {}),
      docPath: entry.docPath || 'README.md',
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function buildRootReadme(config: HubRepoConfig, entries: RepoEntry[]): string {
  const lines: string[] = [];

  lines.push(`# ${config.title}`);
  lines.push('');
  if (config.description.trim()) {
    lines.push(config.description.trim());
    lines.push('');
  }

  lines.push('## Applications');
  lines.push('');

  if (entries.length === 0) {
    lines.push('_Aucune application listée pour le moment. Ajoute tes dépôts dans `apps.json`._');
    lines.push('');
  } else {
    const headerCols = ['Application', 'Présentation', 'Dernière version'];
    const sepCols = ['---', '---', '---'];
    if (config.syncDocs) {
      headerCols.push('Doc');
      sepCols.push('---');
    }
    if (config.syncLicenses) {
      headerCols.push('Licence');
      sepCols.push('---');
    }

    lines.push(`| ${headerCols.join(' | ')} |`);
    lines.push(`| ${sepCols.join(' | ')} |`);

    for (const app of entries) {
      const publicRepo = app.releaseRepo || app.repo;
      const repoUrl = publicRepo ? `https://github.com/${publicRepo}` : app.homepage || '#';
      const versionUrl =
        app.releaseUrl || (publicRepo ? `https://github.com/${publicRepo}/releases` : '#');

      const latestRel = app.releases.find((r) => !r.prerelease) ?? app.releases[0];
      const assets = latestRel?.assets ?? [];
      const findAsset = (re: RegExp) => assets.find((a) => re.test(a.name))?.downloadUrl;
      const dlParts: string[] = [];
      const winUrl =
        findAsset(/portable\.exe$/i) ||
        findAsset(/setup\.exe$/i) ||
        findAsset(/\.exe$/i) ||
        findAsset(/\.msi$/i);
      const macUrl = findAsset(/universal\.dmg$/i) || findAsset(/\.dmg$/i);
      const linuxUrl = findAsset(/\.AppImage$/i) || findAsset(/\.deb$/i);
      const npmUrl = findAsset(/\.tgz$/i);
      if (winUrl) dlParts.push(`[Win](${winUrl})`);
      if (macUrl) dlParts.push(`[macOS](${macUrl})`);
      if (linuxUrl) dlParts.push(`[Linux](${linuxUrl})`);
      if (npmUrl) dlParts.push(`[.tgz](${npmUrl})`);
      const versionCell =
        dlParts.length > 0
          ? `[\`${escapeTableCell(app.latestVersion || '—')}\`](${versionUrl}) · ${dlParts.join(' / ')}`
          : `[\`${escapeTableCell(app.latestVersion || '—')}\`](${versionUrl})`;

      const row = [
        `**[${escapeTableCell(app.name)}](${repoUrl})**`,
        escapeTableCell(app.summary || '—'),
        versionCell,
      ];

      if (config.syncDocs) {
        row.push(`[docs/${app.slug}.md](./docs/${app.slug}.md)`);
      }

      if (config.syncLicenses) {
        row.push(
          `[${escapeTableCell(app.licenseSpdx || 'LICENSE')}](./licenses/${app.slug}-LICENSE.txt)`
        );
      }

      lines.push(`| ${row.join(' | ')} |`);
    }
    lines.push('');
  }

  if (entries.length > 0) {
    lines.push('## Présentation rapide');
    lines.push('');
    for (const app of entries) {
      lines.push(`### ${app.name}`);
      lines.push('');
      lines.push(app.summary || 'Description à compléter dans `apps.json`.');
      lines.push('');
      const publicRepo = app.releaseRepo || app.repo;
      const metaLinks: string[] = [];
      if (publicRepo) {
        metaLinks.push(`[Dépôt GitHub](https://github.com/${publicRepo})`);
        metaLinks.push(
          `[Releases (${app.latestVersion})](${app.releaseUrl || `https://github.com/${publicRepo}/releases`})`
        );
      }
      if (app.homepage) {
        metaLinks.push(`[Site / Démo](${app.homepage})`);
      }
      if (config.syncDocs) {
        metaLinks.push(`[Documentation](./docs/${app.slug}.md)`);
      }
      if (config.syncLicenses) {
        metaLinks.push(`[Licence ${app.licenseSpdx}](./licenses/${app.slug}-LICENSE.txt)`);
      }
      if (metaLinks.length > 0) {
        lines.push(`- ${metaLinks.join(' · ')}`);
        lines.push('');
      }
    }
  }

  lines.push('## Synchronisation automatique');
  lines.push('');
  lines.push(
    'Ce dépôt est mis à jour automatiquement via `.github/workflows/sync-apps.yml` et `scripts/sync.mjs` :'
  );
  lines.push('');
  lines.push('- Ajoute ou modifie un dépôt dans [`apps.json`](./apps.json).');
  lines.push(
    '- La GitHub Action récupère automatiquement la dernière release, les notes de version, la documentation et la licence de chaque application.'
  );
  if (config.generateReleasesLog) {
    lines.push('- L’historique consolidé des versions est consultable dans [`RELEASES.md`](./RELEASES.md).');
  }
  lines.push('');

  return `${lines.join('\n')}`;
}

export function buildReleasesMarkdown(config: HubRepoConfig, entries: RepoEntry[]): string {
  const lines: string[] = [];
  lines.push(`# Journal des versions — ${config.title}`);
  lines.push('');
  lines.push('Releases consolidées et synchronisées automatiquement depuis les dépôts sources.');
  lines.push('');

  if (entries.length === 0) {
    lines.push('_Aucune release synchronisée pour le moment._');
    return `${lines.join('\n')}\n`;
  }

  for (const app of entries) {
    const publicRepo = app.releaseRepo || app.repo;
    lines.push(`## ${app.name} (\`${publicRepo || app.slug}\`)`);
    lines.push('');
    if (app.releases.length === 0) {
      lines.push(`- Dernière version déclarée : \`${app.latestVersion}\``);
      lines.push('');
      continue;
    }

    for (const rel of app.releases.slice(0, 5)) {
      const dateStr = formatIsoDateShort(rel.publishedAt);
      const link = rel.htmlUrl ? `[\`${rel.tag}\`](${rel.htmlUrl})` : `\`${rel.tag}\``;
      lines.push(`### ${link} — ${rel.title} (${dateStr})`);
      lines.push('');
      const trimmedBody = rel.body.trim().split('\n').slice(0, 12).join('\n');
      lines.push(trimmedBody || 'Aucune note de version.');
      lines.push('');
      if (rel.assets.length > 0) {
        lines.push('**Fichiers :**');
        for (const asset of rel.assets.slice(0, 6)) {
          lines.push(`- [${asset.name}](${asset.downloadUrl})`);
        }
        lines.push('');
      }
    }
  }

  return `${lines.join('\n')}`;
}

export function buildSyncWorkflowYaml(config: HubRepoConfig): string {
  const triggers: string[] = [
    '  workflow_dispatch:',
    '  push:',
    '    branches: [main]',
    '    paths:',
    '      - apps.json',
    '      - scripts/sync.mjs',
  ];

  if (config.enableDailyCron) {
    const hour = Math.max(0, Math.min(23, Math.floor(config.cronHourUtc)));
    triggers.push('  schedule:');
    triggers.push(`    - cron: '0 ${hour} * * *'`);
  }

  if (config.enableWebhookDispatch) {
    triggers.push('  repository_dispatch:');
    triggers.push('    types: [app-released]');
  }

  return `name: Synchroniser les applications et releases

on:
${triggers.join('\n')}

permissions:
  contents: write

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout du dépôt central
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Pull releases, docs et licences
        env:
          # Utilise GITHUB_TOKEN pour les dépôts publics.
          # Ajoute un secret GH_SYNC_TOKEN (PAT read-only) si certains dépôts sont privés.
          GITHUB_TOKEN: \${{ secrets.GH_SYNC_TOKEN || secrets.GITHUB_TOKEN }}
        run: node scripts/sync.mjs

      - name: Commit et push si des changements ont été détectés
        run: |
          if [ -n "$(git status --porcelain)" ]; then
            git config user.name "github-actions[bot]"
            git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
            git add README.md${config.generateReleasesLog ? ' RELEASES.md' : ''}${config.syncDocs ? ' docs' : ''}${config.syncLicenses ? ' licenses' : ''}
            git commit -m "chore: sync releases, docs et licences"
            git push
          else
            echo "Aucune nouvelle version détectée."
          fi
`;
}

export function generateRepositoryFiles(
  config: HubRepoConfig,
  entries: RepoEntry[]
): GeneratedRepoFile[] {
  const files: GeneratedRepoFile[] = [
    {
      path: 'README.md',
      content: buildRootReadme(config, entries),
      kind: 'markdown',
    },
    {
      path: 'apps.json',
      content: buildAppsJson(config, entries),
      kind: 'json',
    },
    {
      path: '.github/workflows/sync-apps.yml',
      content: buildSyncWorkflowYaml(config),
      kind: 'yaml',
    },
    {
      path: 'scripts/sync.mjs',
      content: syncScriptRaw,
      kind: 'javascript',
    },
  ];

  if (config.generateReleasesLog) {
    files.splice(1, 0, {
      path: 'RELEASES.md',
      content: buildReleasesMarkdown(config, entries),
      kind: 'markdown',
    });
  }

  if (config.syncDocs) {
    for (const entry of entries) {
      files.push({
        path: `docs/${entry.slug}.md`,
        content: entry.docMarkdown || `# ${entry.name}\n\n${entry.summary}\n`,
        kind: 'markdown',
        editableAppId: entry.id,
        editableField: 'docMarkdown',
      });
    }
  }

  if (config.syncLicenses) {
    for (const entry of entries) {
      files.push({
        path: `licenses/${entry.slug}-LICENSE.txt`,
        content: entry.licenseText || `Licence : ${entry.licenseSpdx}\n`,
        kind: 'text',
        editableAppId: entry.id,
        editableField: 'licenseText',
      });
    }
  }

  files.push(
    {
      path: 'templates/workflows/GUIDE-BUILD.md',
      kind: 'markdown',
      content: guideBuildRaw,
    },
    {
      path: 'templates/workflows/monority-companion-release.yml',
      kind: 'yaml',
      content: companionWorkflowRaw,
    },
    {
      path: 'templates/workflows/monority-memory-release.yml',
      kind: 'yaml',
      content: memoryWorkflowRaw,
    },
    {
      path: 'templates/local-release/release-companion.ps1',
      kind: 'text',
      content: releaseCompanionPs1Raw,
    },
    {
      path: 'templates/local-release/Dockerfile.linux-build',
      kind: 'text',
      content: dockerfileLinuxRaw,
    },
    {
      path: 'templates/local-release/release-memory.ps1',
      kind: 'text',
      content: releaseMemoryPs1Raw,
    }
  );

  return files;
}
