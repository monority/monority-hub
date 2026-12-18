# Monority Companion (`monority-companion`)

Application desktop **Tauri v2** (Rust + React/Vite) de l’écosystème Monority, accompagnée de son launcher CLI (`monority-companion`).

## Liens & téléchargements

- **Site officiel** : [monority.dev](https://monority.dev)
- **Dépôt GitHub** : [github.com/monority/monority-companion](https://github.com/monority/monority-companion)
- **Releases (Windows / macOS / Linux)** : [github.com/monority/monority-companion/releases](https://github.com/monority/monority-companion/releases)

## Plateformes supportées

- **Windows (x64)** : `.exe` portable (`Monority.Companion_<v>_x64-portable.exe`), installateur NSIS (`-setup.exe`) et `.msi`.
- **macOS (Universal Apple Silicon + Intel)** : `Monority.Companion_<v>_universal.dmg`.
  - Si l’app n’est pas encore notarisée Apple sur macOS 15+ : `xattr -cr "/Applications/Universal Desktop Companion.app"`.
- **Linux (amd64)** : `Monority.Companion_<v>_amd64.AppImage` et `.deb`.
  - Requiert WebKitGTK 4.1 / GTK3 (`xdotool` optionnel sur X11 pour Click-to-Focus).

## Vérification d’intégrité

Chaque release publie `SHA256SUMS-windows.txt`, `SHA256SUMS-macos.txt` et `SHA256SUMS-linux.txt`.
