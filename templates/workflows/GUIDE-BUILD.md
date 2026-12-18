# Guide de déploiement des releases - Monority Companion & Monority Memory

## 1. Monority Companion (`monority-companion`)

1. Copie `templates/workflows/monority-companion-release.yml` dans le dépôt `monority-companion` sous `.github/workflows/tauri-release.yml`.
2. Ajoute les secrets GitHub utiles dans **Settings → Secrets and variables → Actions** :
   - `UDC_LICENSE_PUBLIC_KEY_B64` (indispensable pour activer Pro/Supporter).
   - Optionnels : `UDC_CHECKOUT_PRO_URL`, `UDC_CHECKOUT_SUPPORTER_URL`, `UDC_CHECKOUT_SUPPORTER_UPGRADE_URL`, `UDC_DONATION_URL`, `VITE_FEEDBACK_ENDPOINT`, `VITE_UPDATE_CHECK_URL`.
   - Signature Apple : non configurée (build macOS non signé, acceptable pour le grand public). Pour signer plus tard, ajoute les secrets `APPLE_*` et passe-les en `env` du step macOS du workflow (ne jamais passer de valeurs vides : Tauri les traite comme présentes).
   - Optionnel (sync instantanée du Hub) : `HUB_DISPATCH_TOKEN` (PAT fine-grained avec `Contents: write` sur `monority-hub`).
3. Déclenchement :
   - **Run workflow** (Actions) : renseigne `version` (sans `v`, doit correspondre à `package.json`, sinon échec immédiat) et `draft` (`true` par défaut pour tester sans publier).
   - ou `git tag v1.0.0 && git push --tags`.
4. Résultat : 3 jobs GitHub Actions (validate + build Windows/macOS/Linux + publish) qui créent la Release GitHub avec :
   - Windows : `Monority.Companion_<v>_x64-portable.exe`, `..._x64-setup.exe`, `..._x64_en-US.msi`, `SHA256SUMS-windows.txt` ;
   - macOS : `Monority.Companion_<v>_universal.dmg`, `..._macos-universal.tar.gz`, `SHA256SUMS-macos.txt` ;
   - Linux : `Monority.Companion_<v>_amd64.AppImage`, `..._amd64.deb`, `..._linux-amd64.tar.gz`, `SHA256SUMS-linux.txt` ;
   - `latest.json` (URL `https://monority.dev/companion/download`, jamais `github.com` dans la CSP).
5. Côté `monority.dev`, déploie le `latest.json` (celui de la release ou `npm run site:build`) sur `https://monority.dev/companion/latest.json` et fais pointer `https://monority.dev/companion/download` vers la dernière release GitHub (déjà généré dans `dist-site/_redirects` / `vercel.json`).

## 2. Monority Memory (`monority-memory` / `monomory`)

1. Copie `templates/workflows/monority-memory-release.yml` dans le dépôt `monority-memory` sous `.github/workflows/release.yml` et supprime l'ancien `.github/workflows/release-desktop.yml` (sinon double exécution sur tag `v*`).
2. Ajoute les secrets GitHub utiles dans **Settings → Secrets and variables → Actions** :
   - `NPM_TOKEN` : publication npm (optionnelle ; sans token, la Release GitHub et Docker fonctionnent quand même).
   - `DOCKERHUB_USERNAME` + `DOCKERHUB_TOKEN` : pousse aussi sur Docker Hub (sinon image multi-arch sur `ghcr.io/monority/monomory` uniquement).
   - Optionnel (sync instantanée du Hub) : `HUB_DISPATCH_TOKEN` (PAT fine-grained avec `Contents: write` sur `monority-hub`).
3. Déclenchement :
   - **Run workflow** (Actions) : renseigne `version` (doit correspondre à `package.json`) et `publish_npm` si tu veux publier sur npm.
   - ou `git tag v0.2.3 && git push --tags`.
4. Résultat : tarball npm `monomory-<v>.tgz` + `SHA256SUMS-monomory.txt` attachés à la Release GitHub, publication npm si `NPM_TOKEN` (et `publish_npm` en manuel), image Docker multi-arch `amd64 + arm64` sur GHCR (+ Docker Hub si configuré).

## 3. Hub central (`monority-hub`)

Le workflow `.github/workflows/sync-apps.yml` régénère automatiquement `README.md`, `RELEASES.md`, `docs/*.md` et `licenses/*` à partir de `apps.json` :

- déclencheurs : push sur `main` (si `apps.json` ou `scripts/sync.mjs` change), `repository_dispatch: app-released` envoyé par les releases Companion/Memory, passage quotidien à 06:00 UTC, ou **Run workflow** manuel ;
- **dépôts publics** : `GITHUB_TOKEN` suffit (les releases, docs et licences sont lus via l'API GitHub) ;
- **dépôts privés** (`monority-companion` et `monority-memory` tant qu'ils ne sont pas publics) : ajoute le secret `GH_SYNC_TOKEN` dans `monority-hub` (PAT fine-grained `Contents: read` sur les dépôts concernés), sinon ils sont ignorés et affichés avec la version `—` ;
- pour une mise à jour **immédiate** après une release, ajoute aussi `HUB_DISPATCH_TOKEN` dans `monority-companion` et `monority-memory` (PAT fine-grained `Contents: write` sur `monority-hub`). Sans ce secret, le Hub se met à jour au plus tard au passage quotidien ;
- les erreurs API sur une app n'interrompent plus la synchronisation des autres.
