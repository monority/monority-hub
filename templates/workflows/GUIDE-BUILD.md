# Guide de déploiement des releases — Monority Companion & Monority Memory

## 1. Monority Companion (`monority-companion`)

1. Copie `templates/workflows/monority-companion-release.yml` dans le dépôt `monority-companion` sous `.github/workflows/tauri-release.yml`.
2. Ajoute les secrets GitHub utiles dans **Settings → Secrets and variables → Actions** :
   - `UDC_LICENSE_PUBLIC_KEY_B64` (indispensable pour activer Pro/Supporter).
   - Optionnels : `UDC_CHECKOUT_PRO_URL`, `UDC_CHECKOUT_SUPPORTER_URL`, `UDC_CHECKOUT_SUPPORTER_UPGRADE_URL`, `UDC_DONATION_URL`, `VITE_FEEDBACK_ENDPOINT`, `VITE_UPDATE_CHECK_URL`.
   - Optionnel (sync instantanée du Hub) : `HUB_DISPATCH_TOKEN` (PAT fine-grained avec `Contents: write` sur `monority-hub`).
3. **Avant le premier tag `v1.0.0`** :
   - Committe tes modifications en cours et supprime `knip2.tmp.txt`.
   - Épingle `@tauri-apps/cli` dans `devDependencies` (ex. `"@tauri-apps/cli": "^2"`).
   - Dans `src-tauri/src/core/portable.rs`, vérifie la variable d’environnement `APPIMAGE` avant `current_exe()` pour que le mode portable Linux fonctionne sans écrire dans `/tmp/.mount_*`.
   - Côté `monority.dev`, déploie le `latest.json` produit par la release sur `https://monority.dev/companion/latest.json` et fais pointer `https://monority.dev/companion/download` vers la dernière release GitHub.
4. Pousse le tag `git tag v1.0.0 && git push --tags` (ou lance **Run workflow** en mode `draft: true` pour tester les 3 OS sans publier).

## 2. Monority Memory (`monority-memory` / `monomory`)

1. Copie `templates/workflows/monority-memory-release.yml` dans le dépôt `monority-memory` sous `.github/workflows/release.yml`.
2. **Avant le premier tag `v0.2.3`** :
   - Committe `package-lock.json` (et supprime `bun.lock` pour garder un seul lockfile cohérent).
   - Ajoute `"esbuild"` dans `devDependencies` et passe `"engines": { "node": ">=22.13.0" }` dans `package.json`.
   - Déplace `vite`, `tsx`, `typescript` dans `devDependencies` pour alléger l’image Docker.
3. Pousse le tag `git tag v0.2.3 && git push --tags` : GitHub publie le tarball `.tgz` + `SHA256SUMS-monomory.txt` en Release et pousse l’image Docker `amd64 + arm64` sur `ghcr.io/monority/monomory`.
