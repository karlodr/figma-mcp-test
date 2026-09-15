# Design System & Component Library Rules

## 1. Project Overview & Architecture
This project is an accessible, production-ready UI component library built from design tokens.
Every component generated must be strictly presentational ("dumb"), fully typed, accessible (WCAG 2.1 AA+ compliant), and tested.

### Core Stack
- **Framework:** Next.js 14+ / 15+ (App Router, React 18+/19, TypeScript strict mode)
- **Styling:** Tailwind CSS v4 (CSS-first configuration via `@theme`, no `tailwind.config.js`)
- **Variant Engine:** `class-variance-authority` (cva) + `tailwind-merge` + `clsx`
- **Testing Engine:** Vitest + React Testing Library + `@testing-library/jest-dom` + `@testing-library/user-event`
- **Documentation:** Storybook (Component Story Format 3)
- **Iconography:** Lucide React (`lucide-react`)

---

## 2. Directory & File Organization
All components are strictly **presentational (dumb/stateless) UI components**. They accept data and callbacks via props and contain **zero business logic, network calls, route handling, or global store access**.

Every component lives in its own directory under `src/components/<ComponentName>/`. No component code may reside in a monolithic file.

### Required File Structure:
```text
src/
├── app/
│   ├── globals.css                # Global styles importing Tailwind v4 & tokens
│   └── layout.tsx
├── styles/
│   └── tokens.css                 # 3-tier design tokens & @theme extensions
├── utils/
│   └── cn.ts                      # twMerge + clsx class merging utility
└── components/
    ├── index.ts                   # Master library barrel export
    └── <ComponentName>/
        ├── <ComponentName>.component.tsx  # Main component, props interface, cva variants
        ├── <ComponentName>.stories.tsx    # Storybook CSF 3 stories
        ├── <ComponentName>.test.tsx       # Vitest + React Testing Library test suite
        └── index.ts                       # Local folder barrel export
```

---

## 3. Design Tokens

### Reference Token Configuration (`src/styles/tokens.css`):
```css
@import "tailwindcss";

/* 1. Primitive Tokens */
:root {
  /* Primitive palette */
  --primitive-green-300: #8CC477;
  --primitive-green-500: #4EA32D;
  --primitive-green-700: #51833A;

  --primitive-blue-300: #5CC6F1;
  --primitive-blue-500: #129BD1;
  --primitive-blue-700: #0F7DA9;

  --primitive-pink-300: #DC5792;
  --primitive-pink-500: #E1699F;
  --primitive-pink-700: #D5347A;

  --primitive-neutral-100: #F2F2F2;
  --primitive-neutral-900: #1A1A1A;

  /* 2. Semantic Mappings */
  --surface-page: #FFFFFF;
  --surface-card: var(--primitive-neutral-100);
  --content-primary: var(--primitive-neutral-900);
  --content-inverse: #FFFFFF;
}

/* 3. Tailwind v4 Engine Extension */
@theme {
  /* Generates bg-brand-*, text-brand-*, border-brand-* utilities */
  --color-brand-300: var(--primitive-green-300);
  --color-brand-500: var(--primitive-green-500);
  --color-brand-700: var(--primitive-green-700);

  --color-accent-blue-300: var(--primitive-blue-300);
  --color-accent-blue-500: var(--primitive-blue-500);
  --color-accent-blue-700: var(--primitive-blue-700);

  --color-accent-pink-300: var(--primitive-pink-300);
  --color-accent-pink-500: var(--primitive-pink-500);
  --color-accent-pink-700: var(--primitive-pink-700);

  /* Semantic utilities: bg-surface-card, text-content-primary, etc. */
  --color-surface-page: var(--surface-page);
  --color-surface-card: var(--surface-card);
  --color-content-primary: var(--content-primary);
  --color-content-inverse: var(--content-inverse);
}
```

---

## 4. Figma Integration (MCP-first)

### Primary: Figma MCP + Cursor AI
1. Add `CURSOR_API_KEY` to `.env.local` and connect Figma MCP in Cursor Settings
2. Run `npm run ds:init` — tokens sync automatically to `src/styles/tokens.css`
3. Paste `.cache/figma/prompts/_getting-started.md` or `<Component>.md` into Cursor chat

| Command / file | Purpose |
|----------------|---------|
| `npm run ds:init` | Scaffold + **auto token sync** + prompts |
| `npm run figma:sync-tokens-mcp` | Re-sync tokens via MCP |
| `_getting-started.md` | First component |
| `<Component>.md` | Single component |

### Optional: REST API CLI
| Command | Purpose |
|---------|---------|
| `npm run figma:test` | Test optional REST token |
| `npm run figma:sync-tokens` | Sync tokens (Enterprise only) |
| `npm run figma:generate-prompts -- Button` | Generate MCP prompts |

REST token is optional. Variables API requires Enterprise; `ds:init` syncs tokens via Figma MCP when `CURSOR_API_KEY` is set.

### Component tiers (wizard order)
- **Small:** Button, Badge, Icon, Checkbox…
- **Medium:** Input, Card, Modal, Select…
- **Large:** Form, Table, Navigation…