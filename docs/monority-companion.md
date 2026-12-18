<div align="center">

<img src="./resources/icon.png" alt="Monority Companion" width="72" height="72" />

# Monority Companion

**A tiny pixel-art buddy that lives on your desktop, helps you focus, and quietly keeps an eye on your coding tools — on Windows, macOS and Linux.**

![Release](https://img.shields.io/badge/Release-v1.0.0-0f172a?style=flat-square)
![Platforms](https://img.shields.io/badge/Platforms-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-0f172a?style=flat-square)
[![Website](https://img.shields.io/badge/Website-monority.dev-0f172a?style=flat-square)](https://monority.dev)

<br /><br />

<img src="./resources/preview.png" alt="Monority Companion — pixel companion showcase" width="100%" />

</div>

---

## What is it?

Monority Companion puts a small, living pixel-art character on your screen. It walks, reacts to your mouse, gets happy when you finish a focus session, and levels up the more you work with it.

It's **not** another chat window. There is no account, no subscription, no cloud. You install it, it stays on your desktop, and it never sends anything anywhere.

And if you write code with AI tools (Claude Code, Codex, Cursor, Gemini CLI, Copilot…), the companion can **watch which one is busy** so you can see at a glance what's working — without reading a single word of your prompts, your code or your conversations.

---

## Get started

### Windows 10 / 11 (64-bit)

1. Go to **[monority.dev](https://monority.dev)** or the [Releases page](https://github.com/monority/monority-companion/releases).
2. Download the **portable `.exe`** (recommended): one file, double-click, done. No installer, no admin rights.
3. Prefer a classic install? Pick the **installer `.exe`** (Start Menu shortcut + normal uninstall) or the **`.msi`** package for a work laptop.

Your settings are stored next to the app (or in your user folder) — nothing is uploaded.

### macOS 13+ (Ventura or newer)

Open Terminal and paste:

```sh
curl -fsSL https://monority.dev/install.sh | sh
```

Or download the `.dmg` from [monority.dev](https://monority.dev) / the [Releases page](https://github.com/monority/monority-companion/releases).

### Linux (Ubuntu 22.04+, Fedora, Arch — x64)

Open a terminal and paste:

```sh
curl -fsSL https://monority.dev/install.sh | sh
```

Or grab the **AppImage** (portable, just `chmod +x` and run) / **`.deb`** package from the [Releases page](https://github.com/monority/monority-companion/releases).

> The installers verify the download against a published SHA-256 checksum before touching your system.

---

## What can you do with it?

- **Have a companion on your desktop** — 8 original pixel characters, each with 5 outfits, animated accessories, real eye-tracking, blinking, and little scenes (drinking coffee, reading a book, watching the rain…).
- **Stay focused** — simple Pomodoro timer (25/5, 50/10, 15/3), gentle break reminders, a "Today" view of your day, and 90 days of focus history.
- **Level up together** — your companion gains XP while you focus, unlocks new scenes and accessories, and shows a live level bar. From level 1 to 30.
- **See your day at a glance** — a small cockpit shows how much time you spent in each tool, your daily goal and your streak.
- **Follow your AI coding sessions (optional)** — turn on the observer and the companion reacts to whichever CLI you're using. 24 tools supported, one click to set up.
- **Focus the right window** — click the companion to jump straight to the window that is currently working.
- **Squad mode (Pro)** — up to 5 companions on screen, each tracking a different tool.
- **Keep it quiet** — one click puts it in silent mode (0 FPS, zero CPU).

---

## Free, Pro and Supporter

| | **Free** | **Pro v1** | **Supporter** |
| --- | :---: | :---: | :---: |
| Price | Free forever | **$5 / 5 €** one-time | **$10 / 10 €** one-time |
| 2 companions (Susu & Kodama) | ✅ | ✅ | ✅ |
| Focus timer, Today cockpit, 30-level progression | ✅ | ✅ | ✅ |
| Click-to-Focus & break alerts | ✅ | ✅ | ✅ |
| 3 more companions (Kitsune, Flamme, Kuro) | — | ✅ | ✅ |
| 5 outfits per companion, 4 sound packs, 5 colour palettes | — | ✅ | ✅ |
| Squad mode (up to 5 companions), custom sprite import, 90-day history | — | ✅ | ✅ |
| 3 extra companions (Mochi, Pengu, Kinoko) | — | — | ✅ |
| Every future major release | — | — | ✅ |

Licence keys work **completely offline** — you paste the key once, nothing checks the internet.

---

## Your privacy

- **No account, no telemetry, no servers.** The app makes zero calls to us.
- **Read-only observation.** When the CLI observer is on, it only sees *whether* a tool is running and busy. It never reads prompts, answers, source code, terminal output or secrets, and it never runs a command for you.
- **Everything stays on your machine.** Settings, focus history and progress are local files you can delete at any time.
- **Open about local links.** The optional hook helper only listens on `127.0.0.1` with a one-time random token.

---

## Good to know

- **Where are my settings?** In the app's `data` folder (portable) or your user settings folder — the Settings screen tells you the exact path, next to an "Open folder" button.
- **How do I uninstall?** Delete the app folder (portable) or run the normal uninstaller (installer/`.msi`), then remove that data folder if you want to start fresh.
- **Does it need an internet connection?** No. Only the optional "check for updates" feature reaches out, and only to `monority.dev`.
- **It uses almost nothing.** No background process when quiet; the pixel engine is carefully capped (CPU and memory).

---

## Something wrong? An idea?

Open an issue on the [GitHub repository](https://github.com/monority/monority-companion/issues). There is also a small feedback button in the app that sends an anonymous message through our own worker — completely optional.

---

## License

Copyright © 2026 Monority. All Rights Reserved.

The compiled application is free for personal or internal professional use. Copying, modifying, reusing source code or visual assets, or redistributing without written permission is prohibited. See [`LICENSE`](./LICENSE) for full terms.

---

See [`CHANGELOG.md`](./CHANGELOG.md) for the full **Release 1.0.0** notes.
