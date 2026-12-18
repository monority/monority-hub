# Monority Memory (`monority-memory` / `monomory`)

Serveur **Node.js 22+**, CLI npm (`monomory`), serveur **MCP** et image **Docker multi-arch** (`amd64` / `arm64`) utilisant `node:sqlite` intégré (aucune compilation native requise).

## Liens & distribution

- **Site officiel** : [monority.dev](https://monority.dev)
- **Dépôt GitHub** : [github.com/monority/monority-memory](https://github.com/monority/monority-memory)
- **Releases (tarball npm `.tgz` + SHA256)** : [github.com/monority/monority-memory/releases](https://github.com/monority/monority-memory/releases)

## Installation rapide (Windows / macOS / Linux)

Prérequis : **Node.js ≥ 22.13**.

```bash
npm install -g monomory
monomory
```

Ou via Docker (Linux / macOS / Windows Docker Desktop) :

```bash
docker run -d -p 3300:3300 -v monomory-data:/data ghcr.io/monority/monomory:latest
```

## Variables CI / sans auto-configuration

- `MONOMORY_NO_AUTOSTART=1` : désactive l’enregistrement au démarrage de l’OS.
- `MONOMORY_NO_AUTO_SETUP=1` : désactive la détection/modification automatique des configs clients MCP.
