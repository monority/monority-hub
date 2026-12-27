import companionDocRaw from '../../docs/monority-companion.md?raw';
import memoryDocRaw from '../../docs/monority-memory.md?raw';
import uiDocRaw from '../../docs/monority-ui.md?raw';
import fontDocRaw from '../../docs/monority-font.md?raw';
import gymDocRaw from '../../docs/gym-empire.md?raw';
import skillswapDocRaw from '../../docs/skillswap.md?raw';
import ortiumDocRaw from '../../docs/ortium.md?raw';
import horlogeDocRaw from '../../docs/horloge.md?raw';
import cqcDocRaw from '../../docs/commit-quality-check.md?raw';

import companionLicRaw from '../../licenses/monority-companion-LICENSE.txt?raw';
import memoryLicRaw from '../../licenses/monority-memory-LICENSE.txt?raw';
import uiLicRaw from '../../licenses/monority-ui-LICENSE.txt?raw';
import fontLicRaw from '../../licenses/monority-font-LICENSE.txt?raw';
import gymLicRaw from '../../licenses/gym-empire-LICENSE.txt?raw';
import skillswapLicRaw from '../../licenses/skillswap-LICENSE.txt?raw';
import ortiumLicRaw from '../../licenses/ortium-LICENSE.txt?raw';
import horlogeLicRaw from '../../licenses/horloge-LICENSE.txt?raw';
import cqcLicRaw from '../../licenses/commit-quality-check-LICENSE.txt?raw';

import { createUniqueId } from '../lib/id';
import type {
  EnvVarEntry,
  HubRepoConfig,
  ModItem,
  Modpack,
  ReleaseChecklistItem,
  RepoEntry,
  RunbookCommand,
  ServiceEntry,
  WatchItem,
} from '../types';

export const DEFAULT_HUB_CONFIG: HubRepoConfig = {
  repoName: 'monority-hub',
  title: 'Monority — Applications & Outils',
  description:
    'Dépôt central de l’écosystème Monority (Ronan Chenu · monority.dev) : liste des applications, dernières releases synchronisées, docs de présentation et licences.',
  owner: 'monority',
  enableDailyCron: true,
  cronHourUtc: 6,
  syncDocs: true,
  syncLicenses: true,
  generateReleasesLog: true,
  enableWebhookDispatch: true,
};

export const RELEASE_CHECKLIST_TEMPLATES: Record<
  'tauri' | 'node-docker' | 'npm-lib' | 'web',
  { label: string; items: string[] }
> = {
  tauri: {
    label: 'App Desktop Tauri',
    items: [
      'Mettre à jour version dans package.json, tauri.conf.json et Cargo.toml',
      'Vérifier les variables .env prod et la clé publique licence',
      'Lancer le build portable (.exe / .msi) et générer SHA256SUMS',
      'Publier les assets sur le dépôt public *-releases',
      'Mettre à jour latest.json et déclencher la sync monority-hub',
    ],
  },
  'node-docker': {
    label: 'Serveur Node / Docker / npm',
    items: [
      'Mettre à jour la version dans package.json et vérifier les tests',
      'Auditer les dépendances npm + CVE (OSV.dev)',
      'Construire et pousser l’image Docker multi-arch (amd64/arm64)',
      'Publier le paquet npm et le tarball .tgz sur *-releases',
      'Vérifier la page vitrine et la sync monority-hub',
    ],
  },
  'npm-lib': {
    label: 'Librairie npm',
    items: [
      'Vérifier le build TypeScript et les exports CSS/types',
      'Mettre à jour le changelog et le README',
      'Publier sur npmjs.com (npm publish --access public)',
      'Créer le tag Git et vérifier le site de documentation',
    ],
  },
  web: {
    label: 'Application Web / Site',
    items: [
      'Vérifier les variables .env de production',
      'Lancer npm run lint && npm run build sans erreur',
      'Déployer en production et vérifier SSL / domaine',
      'Mettre à jour les captures ou notes de version',
    ],
  },
};

export function createChecklistFromTemplate(
  templateKey: keyof typeof RELEASE_CHECKLIST_TEMPLATES
): ReleaseChecklistItem[] {
  return RELEASE_CHECKLIST_TEMPLATES[templateKey].items.map((label, idx) => ({
    id: createUniqueId(`chk-${templateKey}-${idx}`),
    label,
    done: false,
  }));
}

export const SEED_REPOS: RepoEntry[] = [
  {
    id: 'monority-companion',
    slug: 'monority-companion',
    name: 'Monority Companion',
    category: 'app',
    repo: 'monority/monority-companion',
    releaseRepo: 'monority/monority-companion-releases',
    summary:
      'Application desktop Tauri v2 (Rust + React/Vite) multi-OS : Windows (.exe portable, NSIS, MSI), macOS (universal .dmg + .tar.gz) et Linux (.AppImage, .deb, .tar.gz).',
    homepage: 'https://monority.dev',
    installedVersion: 'v1.0.0',
    latestVersion: 'v1.0.0',
    releaseUrl: 'https://github.com/monority/monority-companion-releases/releases/tag/v1.0.0',
    publishedAt: '2026-12-18T00:00:00Z',
    licenseSpdx: 'LICENSE',
    licenseText: companionLicRaw,
    docPath: 'README.md',
    docMarkdown: companionDocRaw,
    pinned: true,
    releaseBoard: {
      targetVersion: 'v1.0.1',
      stage: 'prep',
      updatedAt: '2026-12-18T00:00:00Z',
      checklist: [
        { id: 'c1', label: 'Basculer les liens README vers monority-companion-releases', done: false },
        { id: 'c2', label: 'Vérifier UDC_LICENSE_PUBLIC_KEY_B64 et RELEASE_TOKEN', done: false },
        { id: 'c3', label: 'Build Windows portable + NSIS + MSI + SHA256SUMS', done: false },
        { id: 'c4', label: 'Mettre à jour latest.json et synchroniser monority-hub', done: false },
      ],
    },
    releases: [
      {
        id: 'companion-v1.0.0',
        tag: 'v1.0.0',
        title: 'Monority Companion v1.0.0',
        publishedAt: '2026-12-18T00:00:00Z',
        prerelease: false,
        htmlUrl: 'https://github.com/monority/monority-companion-releases/releases/tag/v1.0.0',
        body: `Première version publique de Monority Companion pour Windows x64.

- **Windows x64** : \`Monority.Companion_1.0.0_x64-portable.exe\` (portable), \`Monority.Companion_1.0.0_x64-setup.exe\` (installateur NSIS), \`Monority.Companion_1.0.0_x64_en-US.msi\` (MSI)
- **Vérification** : \`SHA256SUMS-windows.txt\`
- **Mise à jour** : \`latest.json\``,
        assets: [
          {
            name: 'Monority.Companion_1.0.0_x64-portable.exe',
            size: 0,
            downloadUrl:
              'https://github.com/monority/monority-companion-releases/releases/download/v1.0.0/Monority.Companion_1.0.0_x64-portable.exe',
          },
        ],
      },
    ],
  },
  {
    id: 'monority-memory',
    slug: 'monority-memory',
    name: 'Monority Memory (monomory)',
    category: 'app',
    repo: 'monority/monority-memory',
    releaseRepo: 'monority/monority-memory-releases',
    npmPackage: 'monomory',
    summary:
      'Serveur Node.js 22+ avec node:sqlite intégré, CLI npm (monomory), serveur MCP, tarball npm (.tgz) et image Docker multi-arch (amd64/arm64).',
    homepage: 'https://mory.monority.dev',
    installedVersion: 'v0.2.6',
    latestVersion: 'v0.2.6',
    releaseUrl: 'https://github.com/monority/monority-memory-releases/releases/tag/v0.2.6',
    publishedAt: '2026-12-18T00:00:00Z',
    licenseSpdx: 'LICENSE',
    licenseText: memoryLicRaw,
    docPath: 'README.md',
    docMarkdown: memoryDocRaw,
    pinned: true,
    releaseBoard: {
      targetVersion: 'v0.2.6',
      stage: 'synced',
      updatedAt: '2026-12-18T00:00:00Z',
      checklist: [
        { id: 'm1', label: 'Publier monomory@0.2.6 sur npm et tarball .tgz', done: true },
        { id: 'm2', label: 'Image Docker multi-arch amd64/arm64 sur ghcr.io & Docker Hub', done: true },
        { id: 'm3', label: 'Vérifier visibilité publique du package ghcr.io/monority/monomory', done: false },
      ],
    },
    releases: [
      {
        id: 'memory-v0.2.6',
        tag: 'v0.2.6',
        title: 'Monority Memory (monomory) v0.2.6',
        publishedAt: '2026-12-18T00:00:00Z',
        prerelease: false,
        htmlUrl: 'https://github.com/monority/monority-memory-releases/releases/tag/v0.2.6',
        body: `- Séparation complète du site vitrine et de l'application locale : le serveur local ne sert que l'application, la commande \`monomory site\` est retirée.
- Garde-fou au démarrage de l'application si le bundle JavaScript ne s'exécute pas (navigateur trop ancien, asset manquant, erreur JS).
- **Docker** : \`ghcr.io/monority/monomory\` et Docker Hub (\`linux/amd64\`, \`linux/arm64\`).`,
        assets: [
          {
            name: 'monomory-0.2.6.tgz',
            size: 0,
            downloadUrl:
              'https://github.com/monority/monority-memory-releases/releases/download/v0.2.6/monomory-0.2.6.tgz',
          },
        ],
      },
    ],
  },
  {
    id: 'monority-ui',
    slug: 'monority-ui',
    name: '@monority/ui',
    category: 'library',
    repo: 'monority/lib-monority-react',
    npmPackage: '@monority/ui',
    summary:
      'Bibliothèque de 133 composants React 19 & TypeScript, 10 thèmes intégrés, sobre, accessible et sans conflit CSS.',
    homepage: 'https://ui.monority.dev',
    latestVersion: '—',
    releaseUrl: 'https://www.npmjs.com/package/@monority/ui',
    licenseSpdx: 'MIT',
    licenseText: uiLicRaw,
    docPath: 'README.md',
    docMarkdown: uiDocRaw,
    pinned: true,
    releases: [],
  },
  {
    id: 'monority-font',
    slug: 'monority-font',
    name: 'Monority Font (Monolithy)',
    category: 'library',
    repo: 'monority/monority-font',
    summary:
      'Police de caractères variable (Monolithy) conçue sur mesure pour les interfaces de l’écosystème Monority.',
    homepage: 'https://font.monority.dev',
    installedVersion: 'v1.0.0-beta.3',
    latestVersion: 'v1.0.0-beta.3',
    releaseUrl: 'https://github.com/monority/monority-font/releases/tag/v1.0.0-beta.3',
    publishedAt: '2026-12-18T00:00:00Z',
    licenseSpdx: 'SIL OFL 1.1',
    licenseText: fontLicRaw,
    docPath: 'README.md',
    docMarkdown: fontDocRaw,
    releases: [
      {
        id: 'font-v1.0.0-beta.3',
        tag: 'v1.0.0-beta.3',
        title: 'Tag v1.0.0-beta.3',
        publishedAt: '2026-12-18T00:00:00Z',
        prerelease: true,
        htmlUrl: 'https://github.com/monority/monority-font/releases/tag/v1.0.0-beta.3',
        body: 'Tag Git détecté automatiquement.',
        assets: [],
      },
    ],
  },
  {
    id: 'gym-empire',
    slug: 'gym-empire',
    name: 'Gym Empire',
    category: 'app',
    repo: 'monority/gym-empire',
    summary:
      'PWA mobile de suivi d’entraînements de musculation : séries, RPE, estimation 1RM et splits PPL/UL.',
    homepage: 'https://monority.dev',
    latestVersion: '—',
    releaseUrl: 'https://github.com/monority/gym-empire/releases',
    licenseSpdx: 'LICENSE',
    licenseText: gymLicRaw,
    docPath: 'README.md',
    docMarkdown: gymDocRaw,
    releases: [],
  },
  {
    id: 'skillswap',
    slug: 'skillswap',
    name: 'SkillSwap',
    category: 'app',
    repo: 'monority/fullstack-skyllswap-react',
    summary:
      'Plateforme d’échange de compétences 1:1 entre développeurs et designers avec crédits de temps et appels vidéo.',
    homepage: 'https://monority.dev',
    latestVersion: '—',
    releaseUrl: 'https://github.com/monority/fullstack-skyllswap-react/releases',
    licenseSpdx: 'LICENSE',
    licenseText: skillswapLicRaw,
    docPath: 'README.md',
    docMarkdown: skillswapDocRaw,
    releases: [],
  },
  {
    id: 'ortium',
    slug: 'ortium',
    name: 'Ortium',
    category: 'site',
    repo: 'monority/ortium',
    summary:
      'Application web de l’écosystème Monority axée sur la sobriété et la performance front-end.',
    homepage: 'https://monority.dev',
    latestVersion: '—',
    releaseUrl: 'https://github.com/monority/ortium/releases',
    licenseSpdx: 'LICENSE',
    licenseText: ortiumLicRaw,
    docPath: 'README.md',
    docMarkdown: ortiumDocRaw,
    releases: [],
  },
  {
    id: 'horloge',
    slug: 'horloge',
    name: 'HORLOGÉ',
    category: 'site',
    repo: 'monority/frontend-horloges-react',
    summary:
      'Application e-commerce d’horlogerie de luxe en React 19, TypeScript, Vite, Tailwind CSS 4, Framer Motion et Zustand.',
    homepage: 'https://github.com/monority/frontend-horloges-react',
    latestVersion: '—',
    releaseUrl: 'https://github.com/monority/frontend-horloges-react/releases',
    licenseSpdx: 'LICENSE',
    licenseText: horlogeLicRaw,
    docPath: 'README.md',
    docMarkdown: horlogeDocRaw,
    releases: [],
  },
  {
    id: 'commit-quality-check',
    slug: 'commit-quality-check',
    name: 'commit-quality-check',
    category: 'tool',
    repo: 'monority/commit-quality-check',
    summary:
      'Outil CLI TypeScript et GitHub Action de contrôle qualité automatique des commits Git.',
    homepage: 'https://github.com/monority/commit-quality-check',
    installedVersion: 'v3.2.2',
    latestVersion: 'v3.2.2',
    releaseUrl: 'https://github.com/monority/commit-quality-check/releases/tag/v3.2.2',
    publishedAt: '2026-12-01T00:00:00Z',
    licenseSpdx: 'MIT',
    licenseText: cqcLicRaw,
    docPath: 'README.md',
    docMarkdown: cqcDocRaw,
    releases: [
      {
        id: 'cqc-v3.2.2',
        tag: 'v3.2.2',
        title: 'Tag v3.2.2',
        publishedAt: '2026-12-01T00:00:00Z',
        prerelease: false,
        htmlUrl: 'https://github.com/monority/commit-quality-check/releases/tag/v3.2.2',
        body: 'Tag Git détecté automatiquement.',
        assets: [],
      },
    ],
  },
];

export const SEED_ENV_VARS: EnvVarEntry[] = [
  {
    id: 'env-companion-pub',
    projectId: 'monority-companion',
    key: 'UDC_LICENSE_PUBLIC_KEY_B64',
    value: '',
    scope: 'prod',
    required: true,
    isSecret: true,
    configured: false,
    note: 'Clé publique Base64 pour la validation hors-ligne des licences Pro / Supporter.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-companion-upd',
    projectId: 'monority-companion',
    key: 'VITE_UPDATE_CHECK_URL',
    value: 'https://monority.dev/companion/latest.json',
    scope: 'prod',
    required: true,
    isSecret: false,
    configured: true,
    note: 'Manifeste de mise à jour servi depuis monority.dev.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-companion-upd-local',
    projectId: 'monority-companion',
    key: 'VITE_UPDATE_CHECK_URL',
    value: 'http://localhost:5173/latest.json',
    scope: 'local',
    required: false,
    isSecret: false,
    configured: true,
    note: 'URL de test local du manifeste.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-companion-token',
    projectId: 'monority-companion',
    key: 'RELEASE_TOKEN',
    value: '',
    scope: 'prod',
    required: true,
    isSecret: true,
    configured: false,
    note: 'PAT GitHub fine-grained (Contents: R/W sur monority-companion-releases & monority-hub).',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-memory-mcp',
    projectId: 'monority-memory',
    key: 'MONORITY_MCP_TOKEN',
    value: '',
    scope: 'local',
    required: true,
    isSecret: true,
    configured: false,
    note: 'Jeton Bearer pour l’endpoint /api/mcp en mode Docker.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-memory-data',
    projectId: 'monority-memory',
    key: 'MONORITY_DATA_FILE',
    value: '.monority/memory.sqlite',
    scope: 'local',
    required: false,
    isSecret: false,
    configured: true,
    note: 'Chemin SQLite local (ou /data/memory.sqlite en conteneur).',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-memory-data-prod',
    projectId: 'monority-memory',
    key: 'MONORITY_DATA_FILE',
    value: '/data/memory.sqlite',
    scope: 'prod',
    required: true,
    isSecret: false,
    configured: true,
    note: 'Volume persistant Docker.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-memory-npm',
    projectId: 'monority-memory',
    key: 'NPM_TOKEN',
    value: '',
    scope: 'prod',
    required: false,
    isSecret: true,
    configured: false,
    note: 'Token npmjs.com pour publication automatique de monomory.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'env-skillswap-db',
    projectId: 'skillswap',
    key: 'DATABASE_URL',
    value: '',
    scope: 'prod',
    required: true,
    isSecret: true,
    configured: false,
    note: 'Chaîne de connexion PostgreSQL Neon / Prisma.',
    updatedAt: '2026-12-18T00:00:00Z',
  },
];

export const SEED_SERVICES: ServiceEntry[] = [
  {
    id: 'svc-monority-dev',
    name: 'monority.dev (Site principal)',
    kind: 'domain',
    url: 'https://monority.dev',
    provider: 'Domaine principal & Vitrine',
    notes: 'Sert aussi /companion/latest.json pour l’updater Tauri.',
  },
  {
    id: 'svc-mory-web',
    name: 'mory.monority.dev',
    kind: 'web_app',
    projectId: 'monority-memory',
    url: 'https://mory.monority.dev',
    provider: 'Vitrine Monority Memory',
    notes: 'Site de présentation séparé du serveur local monomory.',
  },
  {
    id: 'svc-ui-docs',
    name: 'ui.monority.dev',
    kind: 'web_app',
    projectId: 'monority-ui',
    url: 'https://ui.monority.dev',
    provider: 'Documentation @monority/ui',
  },
  {
    id: 'svc-font-site',
    name: 'font.monority.dev',
    kind: 'web_app',
    projectId: 'monority-font',
    url: 'https://font.monority.dev',
    provider: 'Vitrine Monolithy',
  },
  {
    id: 'svc-memory-docker',
    name: 'Monority Memory (Docker / local)',
    kind: 'docker',
    projectId: 'monority-memory',
    url: 'http://localhost:3333',
    port: 3333,
    dockerImage: 'ghcr.io/monority/monomory:latest',
    containerName: 'monomory',
    notes: 'Image multi-arch linux/amd64 & linux/arm64 · SQLite dans /data/memory.sqlite.',
  },
  {
    id: 'svc-companion-dev',
    name: 'Monority Companion (Vite dev)',
    kind: 'local_port',
    projectId: 'monority-companion',
    url: 'http://localhost:1420',
    port: 1420,
    notes: 'Port dev par défaut de Tauri v2.',
  },
];

export const SEED_MODPACKS: Modpack[] = [];

export const SEED_MODS: ModItem[] = [];

export const SEED_RUNBOOKS: RunbookCommand[] = [
  {
    id: 'rb-memory-docker',
    title: 'Lancer Monority Memory via Docker',
    command:
      'docker run -d --name monomory -p 3333:3333 -v monomory_data:/data ghcr.io/monority/monomory:latest',
    category: 'docker',
    projectId: 'monority-memory',
    notes: 'Utilise le volume persistant monomory_data pour SQLite.',
    pinned: true,
  },
  {
    id: 'rb-memory-npx',
    title: 'Démarrer monomory en local (npx)',
    command: 'npx monomory@latest',
    category: 'dev',
    projectId: 'monority-memory',
    notes: 'Requiert Node.js 22+ avec node:sqlite.',
    pinned: true,
  },
  {
    id: 'rb-companion-build',
    title: 'Build Tauri Windows (NSIS + MSI)',
    command: 'npm run tauri build',
    category: 'build',
    projectId: 'monority-companion',
    notes: 'Génère les installeurs dans src-tauri/target/release/bundle/.',
    pinned: true,
  },
  {
    id: 'rb-ui-publish',
    title: 'Publier @monority/ui sur npm',
    command: 'npm run build && npm publish --access public',
    category: 'release',
    projectId: 'monority-ui',
  },
  {
    id: 'rb-hub-sync',
    title: 'Synchroniser monority-hub en local',
    command: 'node scripts/sync.mjs',
    category: 'maintenance',
    notes: 'Régénère README.md, RELEASES.md, docs/ et licenses/ depuis apps.json.',
  },
];

export const SEED_WATCHLIST: WatchItem[] = [
  {
    id: 'watch-ghcr-public',
    title: 'Vérifier la visibilité publique du paquet ghcr.io/monority/monomory',
    kind: 'release',
    projectId: 'monority-memory',
    done: false,
    notes: 'GitHub Packages crée les images des dépôts privés en privé par défaut.',
  },
  {
    id: 'watch-companion-links',
    title: 'Passer les liens de release du README Companion vers monority-companion-releases',
    kind: 'release',
    projectId: 'monority-companion',
    done: false,
    notes: 'À faire dans le dépôt source monority-companion.',
  },
  {
    id: 'watch-pat-expiry',
    title: 'Renouveler le PAT fine-grained RELEASE_TOKEN / GH_SYNC_TOKEN avant expiration',
    kind: 'token',
    dueDate: '2027-03-18',
    done: false,
    notes: 'Penser à inclure monority/lib-monority-react dans le périmètre.',
  },
];
