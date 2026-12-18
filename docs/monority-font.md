# Monolithy

**Architectural neo-grotesk variable typeface by [Monority Studio](https://monority.dev).**

[![Version](https://img.shields.io/badge/version-v1.0.0--beta.3-ff5500?style=flat-square)](https://github.com/monority/monority-font/releases)
[![License](https://img.shields.io/badge/license-SIL%20OFL%201.1-18181b?style=flat-square)](./LICENSE)
[![Variable Axis](https://img.shields.io/badge/wght-100%E2%80%93900-18181b?style=flat-square)](https://font.monority.dev)
[![Glyphs](https://img.shields.io/badge/glyphs-975%20%C2%B7%20FR%20L1%2FL2-18181b?style=flat-square)](https://font.monority.dev/#glyphs)
[![FontBakery](https://img.shields.io/badge/FontBakery-238%20PASS%20%C2%B7%200%20FAIL-16a34a?style=flat-square)](#quality-assurance)

**Live Specimen & Type Tester** → [font.monority.dev](https://font.monority.dev) · **Design System** → [ui.monority.dev](https://ui.monority.dev)

---

## Overview

**Monolithy** is a clean, futuristic, high-density variable sans-serif (`wght 100..900`) engineered for modern interfaces, telemetry dashboards, design systems, and monumental display typography.

### Design Signature
- **Architectural Vertical Proportions (`-5%` width)** — tighter, taller silhouette tailored for dense UIs without losing editorial breathing room.
- **Taut Superellipse Curves (`+22%` tension)** — C1-continuous squared curve tension across round glyphs (`O o e c S 0 8`) without optical inflation.
- **Proportional UI Spacing** — `+8u` tracking on standard glyphs and `+4u` on narrow glyphs (`i l I . ,`), with full `GPOS` kerning and mark-anchor scaling.
- **42 Signature Alternates Baked by Default (`cmap`)** — zero CSS `font-feature-settings` required:
  - `a` tailless architectural double-storey (`ss01`, including `à â ä á`)
  - `R` straight geometric diagonal leg (`ss04`)
  - `G` spurless circular-taut silhouette (`ss06`)
  - `0` slashed technical zero (`ss09`) + sub-pixel aligned tabular figures (`tnum`)
  - `← ↑ → ↓ ↖ ↗ ↘ ↙` sharp weight-matched UI arrows (`ss07`)
- **Full French L1/L2 & Extended Latin (975 glyphs)** — `À Â Ä É È Ê Ë Î Ï Ô Ö Ù Û Ü Ÿ Ç Œ Æ`, `« » ’ … ° €`.

---

## Quick Start

### Web (`WOFF2` Variable Font — 60 KB Latin/FR)

```css
@font-face {
  font-family: 'Monolithy';
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src:
    url('/fonts/Monolithy-VF-latin.woff2') format('woff2'),
    url('/fonts/Monolithy-VF.woff2') format('woff2');
}

:root {
  --font-sans: 'Monolithy', ui-sans-serif, system-ui, -apple-system, sans-serif;
}
```

### HTML Preload

```html
<link
  rel="preload"
  href="/fonts/Monolithy-VF-latin.woff2"
  as="font"
  type="font/woff2"
  crossorigin
/>
```

### With `@monority/ui`

```tsx
import { ThemeProvider } from '@monority/ui'

export function App() {
  return (
    <ThemeProvider defaultFont="monolithy">
      {/* Monolithy active across all @monority/ui components */}
    </ThemeProvider>
  )
}
```

---

## Repository Structure

```text
monority-font/
├── fonts/                         # Ready-to-use compiled release binaries (VF WOFF2/TTF + CSS)
│   ├── Monolithy-VF-latin.woff2   # Web-optimized Latin + French L1/L2 + UI arrows (60 KB)
│   ├── Monolithy-VF.woff2         # Full 975-glyph variable font (67 KB)
│   ├── Monolithy-VF.ttf           # Desktop variable font (162 KB)
│   └── monolithy.css              # Ready-to-import @font-face stylesheet
├── font/
│   ├── scripts/
│   │   ├── build.sh               # Reproducible build entrypoint (`pnpm build`)
│   │   ├── build_monolithy_ofl.py # SIL OFL 1.1 derivation, superellipse tension, GPOS & subset pipeline
│   │   ├── proof_microscope.py    # Curvature combs & Gaussian blur-test diagnostic generator
│   │   └── qa.sh                  # FontBakery Universal QA runner (`pnpm qa`)
│   └── sources/
│       └── upstream/              # Upstream SIL OFL 1.1 source & license
├── docs/                          # Art direction, design decisions (DECISION-LOG.md), QA & roadmap
├── assets/                        # Concept board & visual direction references
├── CHANGELOG.md                   # Release history
└── LICENSE                        # SIL Open Font License 1.1
```

---

## Building from Source

Requires Python 3 with `fontTools` (`brotli` / `zopfli` for WOFF2) and `fontbakery` for QA.

```bash
# Build Variable Font (TTF + WOFF2 + Latin WOFF2 subset) and 5 static weights (400–800)
pnpm build

# Run FontBakery Universal QA
pnpm qa
```

### Quality Assurance

Verified with `fontbakery check-universal` across `Monolithy-VF.ttf`, `Monolithy-Regular.ttf`, and `Monolithy-Bold.ttf`:
- **`238 PASS · 0 FAIL · 0 ERROR · 0 FATAL`**
- Sub-pixel verified `tnum` alignment across `0–9` at `400`, `700`, and `900`.
- Zero composite accent shift across French diacritics (`MarkArray` & `BaseArray` scaled cleanly).

---

## License & Attribution

**Monolithy** is licensed under the **[SIL Open Font License 1.1](./LICENSE)** — free for personal, open-source, and commercial use.

> Copyright 2026 Monority Studio (Monolithy).  
> Derived from [Geist](https://github.com/vercel/geist-font) (Copyright 2024 The Geist Project Authors) under the SIL Open Font License 1.1.
