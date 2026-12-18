# Monority UI

[![npm version](https://img.shields.io/npm/v/@monority/ui.svg)](https://www.npmjs.com/package/@monority/ui)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A React 19 component library built for clarity, speed, and instant theming — with 133 accessible components, 10 built-in themes, and zero style conflicts.

**[Documentation](https://ui.monority.dev/docs)** · **[Playground](https://ui.monority.dev/playground)** · **[Moodboard](https://ui.monority.dev/moodboard)** · **[npm Package](https://www.npmjs.com/package/@monority/ui)** · **[Monority](https://monority.dev)**

## Component Showcase

### Button

<img src=".github/assets/component-button.png" width="560" alt="Button variants" />

Nine visual variants (`primary`, `secondary`, `outline`, `translucent`, `muted`, `subtle`, `ghost`, `danger`, `warning`), semantic tones, loading state, and icon slots. [View Button docs](https://ui.monority.dev/docs/button)

### CardStack

<img src=".github/assets/component-card-stack.png" width="560" alt="CardStack component" />

Interactive stacked card deck that animates any clicked background card smoothly to the front with full keyboard support. [View CardStack docs](https://ui.monority.dev/docs/card-stack)

### Calendar

<img src=".github/assets/component-calendar.png" width="560" alt="Calendar component" />

Month-grid date selector with month/year dropdowns, range support, and full keyboard navigation. [View Calendar docs](https://ui.monority.dev/docs/calendar)

### Tabs

<img src=".github/assets/component-tabs.png" width="560" alt="Tabs component" />

Accessible tabbed panels with animated active indicator and arrow-key navigation. [View Tabs docs](https://ui.monority.dev/docs/tabs)

### StatCard

<img src=".github/assets/component-stat-card.png" width="560" alt="StatCard component" />

Metric card combining headline values, trend badges, icons, and supporting context for dashboards. [View StatCard docs](https://ui.monority.dev/docs/stat-card)

## Highlights

- **133 Components**: Actions, forms, navigation, overlays, data display, feedback, layout, and typography.
- **10 Built-in Themes**: `light`, `sand`, `dark`, `slate`, `ocean`, `night`, `copper`, `iron`, `oled`, and `high-contrast`, switchable at runtime.
- **Zero Style Conflicts**: Library styles stay cleanly isolated so your own CSS always keeps priority without `!important`.
- **Accessible by Default**: Semantic HTML, keyboard navigation, visible focus states, and reduced-motion support.
- **Import Your Way**: Import from `@monority/ui` to move fast, or `@monority/ui/<component>` to keep bundles lean.
- **React 19 & TypeScript**: Native `ref` prop support and strict TypeScript types out of the box.

## Installation

```bash
npm install @monority/ui
# or
pnpm add @monority/ui
```

Import the stylesheet once at your app entry point, wrap with `ThemeProvider`, and use any component:

```tsx
import '@monority/ui/styles.css'
import { Button, Card, Stack, ThemeProvider } from '@monority/ui'

export function App() {
  return (
    <ThemeProvider>
      <Card padding="md">
        <Stack gap="sm">
          <Button variant="primary">Get started</Button>
        </Stack>
      </Card>
    </ThemeProvider>
  )
}
```

Or import individual components directly:

```tsx
import { Button } from '@monority/ui/button'
import { Modal } from '@monority/ui/modal'
```

## Development

```bash
pnpm install
pnpm dev          # Start documentation site
pnpm build        # Build all packages
pnpm test         # Run test suites
pnpm lint         # Lint JS/TS
pnpm lint:css     # Lint CSS
pnpm verify       # Full verification pipeline
```

## Project Structure

```text
monority-library/
├── apps/
│   └── web/          # Documentation & showcase site (ui.monority.dev, EN / FR)
├── packages/
│   ├── styles/       # Design tokens, themes, and component CSS
│   └── ui/           # Core React component library (@monority/ui)
└── tooling/
    ├── generators/   # Component scaffolding scripts
    ├── rendered/     # Browser contrast & geometry checks
    ├── scripts/      # Utility scripts
    └── stylelint/    # Custom Stylelint rules
```

## Requirements

- Node.js >= 20
- pnpm >= 9.0.0
- React >= 19

## License & Brand Protection

- **`@monority/ui` and `@monority/styles`** (`packages/ui`, `packages/styles`): licensed under the **MIT License** — see [packages/ui/LICENSE](packages/ui/LICENSE).
- **Website, Brand, 3D Assets & Editorial Content** (`apps/web`, `monority.dev`, `ui.monority.dev`, logos, and the 3D Monolith scene): **Copyright (c) 2026 Ronan Chenu — All Rights Reserved** — see [apps/web/LICENSE](apps/web/LICENSE) and [LICENSE](LICENSE). They may not be copied, cloned, or redistributed without prior written permission.
