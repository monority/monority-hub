# Créer un `.exe` Windows simplement (Monomori & Companion)

Ce kit transforme une application web (Vite / React / TypeScript) en **vrai fichier `.exe` Windows** (installateur + version portable sans installation), compilé automatiquement par GitHub sans rien installer de lourd sur ton PC.

## Étapes dans le dépôt de Monomori (ou Companion)

1. Copie `templates/exe/electron-main.cjs` dans ton dépôt sous :
   `electron/main.cjs`
2. Copie `templates/exe/release-exe.yml` dans ton dépôt sous :
   `.github/workflows/release-exe.yml`
3. Dans le `package.json` de l’application, ajoute simplement cette ligne à la racine du JSON :
   ```json
   "main": "electron/main.cjs",
   ```
4. Dans `vite.config.ts`, vérifie que `base: './'` est bien présent (indispensable pour que les fichiers CSS/JS se chargent en local dans le `.exe`).
5. Pousse sur GitHub, puis va dans l’onglet **Actions → Build et publier le .exe Windows → Run workflow** (ou pousse un tag `git tag v1.0.0 && git push --tags`).

GitHub compile automatiquement les `.exe` et les attache à la Release. Le hub central (`monority-hub`) détectera ensuite la nouvelle version et affichera directement le lien de téléchargement `.exe`.
