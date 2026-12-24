# Guide de déploiement des releases - Monority Companion & Monority Memory

## 0. Principe : dépôts sources privés, releases publiques

Les dépôts sources `monority/monority-companion` et `monority/monority-memory` peuvent rester **privés**. Comme les GitHub Releases d'un dépôt privé ne sont pas téléchargeables publiquement, les binaires sont publiés dans deux petits dépôts publics dédiés :

- `monority/monority-companion-releases` (binaires Windows / macOS / Linux, checksums, `latest.json`) ;
- `monority/monority-memory-releases` (tarball npm `.tgz`, checksum).

Le Hub (`monority-hub`) lit les versions, notes et liens de téléchargement dans ces dépôts publics (`releaseRepo` dans `apps.json`), et lit les docs/licences dans les dépôts sources (`repo`).

### Jeton unique (`RELEASE_TOKEN` / `GH_SYNC_TOKEN`)

Crée **un seul** PAT fine-grained GitHub (Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token) :

- **Repository access** → Only select repositories :
  - `monority/monority-companion-releases`
  - `monority/monority-memory-releases`
  - `monority/monority-hub`
  - `monority/monority-companion`
  - `monority/monority-memory`
  - `monority/lib-monority-react` (si le dépôt source reste privé)
- **Permissions → Repository permissions** :
  - **Contents : Read and write** (créer les releases, déclencher le Hub, lire les docs des dépôts privés) ;
  - **Metadata : Read-only** (automatique).
- Copie le token, puis ajoute-le dans :
  - `monority-companion` → secret **`RELEASE_TOKEN`** ;
  - `monority-memory` → secret **`RELEASE_TOKEN`** ;
  - `monority-hub` → secret **`GH_SYNC_TOKEN`** (même valeur).

## 1. Monority Companion (`monority-companion`, privé)

1. Le workflow `.github/workflows/tauri-release.yml` est la copie de `templates/workflows/monority-companion-release.yml`.
2. Secrets GitHub (**Settings → Secrets and variables → Actions**) :
   - `RELEASE_TOKEN` (obligatoire, voir §0) ;
   - `UDC_LICENSE_PUBLIC_KEY_B64` (indispensable pour activer Pro/Supporter) ;
   - optionnels : `UDC_CHECKOUT_PRO_URL`, `UDC_CHECKOUT_SUPPORTER_URL`, `UDC_CHECKOUT_SUPPORTER_UPGRADE_URL`, `UDC_DONATION_URL`, `VITE_FEEDBACK_ENDPOINT`, `VITE_UPDATE_CHECK_URL` ;
   - signature Apple : non configurée (build macOS non signé, acceptable pour le grand public). Pour signer plus tard, ajoute les secrets `APPLE_*` et passe-les en `env` du step macOS du workflow (ne jamais passer de valeurs vides : Tauri les traite comme présentes).
3. Déclenchement :
   - **Run workflow** (Actions) : renseigne `version` (sans `v`, doit correspondre à `package.json`, sinon échec immédiat) et `draft` (`true` par défaut pour tester sans publier) ;
   - ou `git tag v1.0.0 && git push --tags`.
4. Résultat : 3 jobs GitHub Actions (validate + build Windows/macOS/Linux + publish) qui créent la Release GitHub dans **`monority/monority-companion-releases`** avec :
   - Windows : `Monority.Companion_<v>_x64-portable.exe`, `..._x64-setup.exe`, `..._x64_en-US.msi`, `SHA256SUMS-windows.txt` ;
   - macOS : `Monority.Companion_<v>_universal.dmg`, `..._macos-universal.tar.gz`, `SHA256SUMS-macos.txt` ;
   - Linux : `Monority.Companion_<v>_amd64.AppImage`, `..._amd64.deb`, `..._linux-amd64.tar.gz`, `SHA256SUMS-linux.txt` ;
   - `latest.json` (URL `https://monority.dev/companion/download`, jamais `github.com` dans la CSP).
5. Côté `monority.dev` : `https://monority.dev/companion/download` redirige vers `https://github.com/monority/monority-companion-releases/releases/latest` (déjà dans `vercel.json` et généré dans `dist-site/_redirects`). Les boutons du site, `install.sh`/`install.ps1` et le launcher CLI pointent aussi vers ce dépôt public. Déploie le site (`npm run site:build` + Vercel) à chaque nouvelle version pour rafraîchir `https://monority.dev/companion/latest.json`.

## 2. Monority Memory (`monority-memory`, privé)

1. Le workflow `.github/workflows/release.yml` est la copie de `templates/workflows/monority-memory-release.yml`.
2. Secrets GitHub (**Settings → Secrets and variables → Actions**) :
   - `RELEASE_TOKEN` (obligatoire, voir §0) ;
   - `NPM_TOKEN` : publication npm (optionnelle ; sans token, la Release GitHub et Docker fonctionnent quand même) ;
   - `DOCKERHUB_USERNAME` + `DOCKERHUB_TOKEN` : pousse aussi sur Docker Hub (sinon image multi-arch sur `ghcr.io/monority/monomory` uniquement — pense à rendre le paquet GHCR public dans les réglages du paquet, sinon utilise Docker Hub).
3. Déclenchement :
   - **Run workflow** (Actions) : renseigne `version` (doit correspondre à `package.json`) et `publish_npm` si tu veux publier sur npm ;
   - ou `git tag v0.2.6 && git push --tags`.
4. Résultat : tarball npm `monomory-<v>.tgz` + `SHA256SUMS-monomory.txt` attachés à la Release GitHub de **`monority/monority-memory-releases`**, publication npm si `NPM_TOKEN` (et `publish_npm` en manuel), image Docker multi-arch `amd64 + arm64` sur GHCR (+ Docker Hub si configuré).

> **Alternative locale (0 minute GitHub Actions)** : les scripts dans `templates/local-release/` (`release-companion.ps1` + `Dockerfile.linux-build` et `release-memory.ps1`) publient directement dans ces mêmes dépôts publics `*-releases` via `gh` et Docker Desktop.

## 3. Hub central (`monority-hub`, public)

Le workflow `.github/workflows/sync-apps.yml` régénère automatiquement `README.md`, `RELEASES.md`, `docs/*.md` et `licenses/*` à partir de `apps.json` :

- `apps.json` : `repo` = dépôt source (privé), `releaseRepo` = dépôt public des releases. Le sync lit les releases/binaires depuis `releaseRepo` et les docs/licences depuis `repo` ;
- déclencheurs : push sur `main` (si `apps.json` ou `scripts/sync.mjs` change), `repository_dispatch: app-released` envoyé par les releases Companion/Memory, passage quotidien à 06:00 UTC, ou **Run workflow** manuel ;
- avec `GH_SYNC_TOKEN` (voir §0), le Hub lit les docs et licences des dépôts privés et publie les versions, notes et liens de téléchargement des dépôts de releases publics ;
- sans `GH_SYNC_TOKEN`, les versions des dépôts de releases publics restent visibles, mais les docs/licences des dépôts privés ne sont pas rafraîchies ;
- un échec API sur une app n'interrompt pas la synchronisation des autres.
