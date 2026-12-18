import { getLicenseDefinition } from '../lib/licenses';
import type { HubRepoConfig, RepoEntry } from '../types';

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

const mitLicense = getLicenseDefinition('MIT')!.buildText(2026, 'Ronan Chenu (Monority)');

export const SEED_REPOS: RepoEntry[] = [
  {
    id: 'monomori',
    slug: 'monomori',
    name: 'Monomori',
    repo: 'monority/monomori',
    summary:
      'Application de gestion de collections et d’inventaires (vues multiples, champs personnalisés, scan code-barres, import CSV et sauvegardes ZIP).',
    homepage: 'https://monomori.app',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/monomori/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# Monomori (物守り)

Application de gestion de collections et d’inventaires conçue pour organiser aussi bien quelques pièces que plusieurs milliers d’objets sur plusieurs catégories.

## Liens

- **Site officiel** : [monomori.app](https://monomori.app)
- **Dépôt GitHub** : [github.com/monority/monomori](https://github.com/monority/monomori)
- **Releases & exécutables (\`.exe\`)** : [github.com/monority/monomori/releases](https://github.com/monority/monomori/releases)
`,
    releases: [],
  },
  {
    id: 'monomori-companion',
    slug: 'monomori-companion',
    name: 'Monomori Companion',
    repo: 'monority/monomori-companion',
    summary:
      'Compagnon local pour charger et explorer ses sauvegardes ZIP Monomori en toute confidentialité.',
    homepage: 'https://monomori.app',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/monomori-companion/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# Monomori Companion

Compagnon local (web & bureau) permettant d’ouvrir, parcourir et gérer ses archives ZIP de sauvegarde **Monomori** sans rien envoyer sur un serveur externe.

## Liens

- **Application** : [monomori.app](https://monomori.app)
- **Dépôt GitHub** : [github.com/monority/monomori-companion](https://github.com/monority/monomori-companion)
- **Releases & exécutables (\`.exe\`)** : [github.com/monority/monomori-companion/releases](https://github.com/monority/monomori-companion/releases)
`,
    releases: [],
  },
  {
    id: 'monority-ui',
    slug: 'monority-ui',
    name: '@monority/ui',
    repo: 'monority/ui',
    summary:
      'Bibliothèque de plus de 130 composants React 19 & TypeScript, sobre, accessible et durable.',
    homepage: 'https://ui.monority.dev',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/ui/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# @monority/ui

Bibliothèque de composants React 19 & TypeScript de l’écosystème **Monority**, conçue autour d’architectures front-end sobres, accessibles et durables.

## Liens

- **Documentation interactive** : [ui.monority.dev](https://ui.monority.dev)
- **Dépôt GitHub** : [github.com/monority/ui](https://github.com/monority/ui)
- **Releases** : [github.com/monority/ui/releases](https://github.com/monority/ui/releases)

## Points clés

- Plus de 130 composants React 19 typés en TypeScript strict.
- Design system minimaliste axé sur la lisibilité, l’accessibilité clavier et le minimum de dépendances.
- Intégration directe avec Tailwind CSS.
`,
    releases: [],
  },
  {
    id: 'monority-font',
    slug: 'monority-font',
    name: 'Monority Font',
    repo: 'monority/font',
    summary:
      'Police de caractères variable conçue sur mesure pour les interfaces de l’écosystème Monority.',
    homepage: 'https://font.monority.dev',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/font/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# Monority Font

Police de caractères variable conçue sur mesure pour les interfaces, documentations et produits de l’écosystème **Monority**.

## Liens

- **Présentation & spécimen** : [font.monority.dev](https://font.monority.dev)
- **Dépôt GitHub** : [github.com/monority/font](https://github.com/monority/font)
- **Releases** : [github.com/monority/font/releases](https://github.com/monority/font/releases)
`,
    releases: [],
  },
  {
    id: 'gym-empire',
    slug: 'gym-empire',
    name: 'Gym Empire',
    repo: 'monority/gym-empire',
    summary:
      'PWA mobile de suivi d’entraînements de musculation : séries, RPE, estimation 1RM et splits PPL/UL.',
    homepage: 'https://monority.dev',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/gym-empire/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# Gym Empire

Application web mobile (PWA) pensée pour noter rapidement ses séances de musculation et suivre sa progression de force directement sur smartphone entre deux séries.

## Fonctionnalités

- Saisie rapide des séries, charges, répétitions et RPE sur mobile.
- Estimation automatique du 1RM (répétition maximale).
- Prise en charge des formats d’entraînement PPL et Upper/Lower (UL).
`,
    releases: [],
  },
  {
    id: 'skillswap',
    slug: 'skillswap',
    name: 'SkillSwap',
    repo: 'monority/skillswap',
    summary:
      'Plateforme d’échange de compétences 1:1 entre développeurs et designers avec crédits de temps et appels vidéo.',
    homepage: 'https://monority.dev',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/skillswap/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# SkillSwap

Plateforme d’échange de compétences 1:1 dédiée aux développeurs et designers, basée sur un système de crédits de temps.

## Fonctionnalités

- Échange équitable de sessions de mentorat (1 heure donnée = 1 crédit de temps).
- Appels vidéo intégrés pour les revues de code, audits UI et sessions de pair programming.
`,
    releases: [],
  },
  {
    id: 'ortium',
    slug: 'ortium',
    name: 'Ortium',
    repo: 'monority/ortium',
    summary:
      'Application web de l’écosystème Monority axée sur la sobriété et la performance front-end.',
    homepage: 'https://monority.dev',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/ortium/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# Ortium

Application web développée au sein du studio indépendant **Monority**, axée sur la sobriété numérique, l’accessibilité et la performance front-end.
`,
    releases: [],
  },
  {
    id: 'horloge',
    slug: 'horloge',
    name: 'HORLOGÉ',
    repo: 'monority/frontend-horloges-react',
    summary:
      'Application e-commerce d’horlogerie de luxe en React 19, TypeScript, Vite, Tailwind CSS 4, Framer Motion et Zustand.',
    homepage: 'https://github.com/monority/frontend-horloges-react',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/frontend-horloges-react/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# HORLOGÉ (\`frontend-horloges-react\`)

Application web e-commerce d’horlogerie de luxe construite avec une architecture React 19 moderne et testée de bout en bout.

## Stack technique

- React 19, TypeScript strict, Vite et Tailwind CSS 4.
- Animations avec Framer Motion et gestion d’état avec Zustand.
- Suite complète de tests unitaires et E2E.
`,
    releases: [],
  },
  {
    id: 'commit-quality-check',
    slug: 'commit-quality-check',
    name: 'commit-quality-check',
    repo: 'monority/commit-quality-check',
    summary:
      'Outil CLI TypeScript et GitHub Action de contrôle qualité automatique des commits Git.',
    homepage: 'https://github.com/monority/commit-quality-check',
    latestVersion: 'latest',
    releaseUrl: 'https://github.com/monority/commit-quality-check/releases',
    licenseSpdx: 'MIT',
    licenseText: mitLicense,
    docPath: 'README.md',
    docMarkdown: `# commit-quality-check

Outil CLI TypeScript et workflow GitHub Actions dédié au contrôle qualité automatique des commits Git et au maintien de l’hygiène de dépôt.
`,
    releases: [],
  },
];
