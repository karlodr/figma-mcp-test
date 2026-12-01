# Design System Starter: Agent Rules

## 1. What this repo is
A **template repository** for client projects. Each new client gets their own copy (GitHub "Use this template"). It is an empty Next.js app plus:

- a **design token pipeline**: Figma variables → `src/styles/tokens.css` (Tailwind v4 `@theme`)
- a **presentational component library** in `src/components/`, documented in Storybook and tested with Vitest

The work is driven from the agent (Claude Code), not from an interactive wizard. Scripts must be deterministic and non-interactive so the agent can run them.

## 2. Core stack
- **Package manager:** pnpm only. Never use npm or yarn, and never commit `package-lock.json` or `yarn.lock`.
- **Framework:** Next.js 16 (App Router), React 19, TypeScript strict
- **Styling:** Tailwind CSS v4, CSS-first (`@theme`), no `tailwind.config.js`
- **Variants:** `class-variance-authority` + `tailwind-merge` + `clsx` via `cn()` in `src/utils/cn.ts`
- **Tests:** Vitest + React Testing Library + `@testing-library/jest-dom` + `@testing-library/user-event`
- **Docs:** Storybook 10 (`@storybook/nextjs-vite`), CSF 3. Import story types from `@storybook/nextjs-vite`.
- **Icons:** `lucide-react`

## 3. Commands
| Command | Purpose |
|---|---|
| `pnpm dev` | Next.js dev server |
| `pnpm build` | Production build (also validates `tokens.css` compiles) |
| `pnpm storybook` | Component docs on :6006 |
| `pnpm test` | Component tests (Vitest) |
| `pnpm test:scripts` | Token mapper and Figma URL parser tests (`node:test`) |
| `pnpm typecheck` / `pnpm lint` | Type and lint checks |
| `pnpm check` | All of the above except builds. Run before saying work is done. |

## 4. Directory layout
```text
src/
├── app/                  # Next.js routes. globals.css imports tokens.css
├── styles/tokens.css     # GENERATED design tokens. Do not hand-edit except for agreed fixes
├── utils/cn.ts
└── components/
    ├── index.ts          # Barrel. Only app-safe components (no `?raw` imports)
    └── <ComponentName>/
        ├── <ComponentName>.component.tsx   # component, props type, cva variants
        ├── <ComponentName>.stories.tsx     # CSF 3
        ├── <ComponentName>.test.tsx        # Vitest + RTL
        └── index.ts
scripts/figma/            # Deterministic token mapper + Figma URL helpers (with tests)
```
`src/components/DesignTokens/` is a Storybook-only showcase of every token. It is not exported from the barrel.

## 5. Component rules
- Components are **presentational only**: no data fetching, routing, global state or business logic. Data and callbacks come in through props.
- Style only with token utilities generated from `tokens.css` (`bg-background-brand-default`, `text-content-default-default`, `rounded-md`…). No raw hex values and no arbitrary values when a token exists.
- Must be **WCAG 2.1 AA**: semantic elements, keyboard support, visible focus, labels for icon-only controls, `aria-*` only where native semantics don't cover it.
- Don't shadow native HTML attributes with variant props (e.g. use `variant`, not `type`, on a button).
- Every component ships its stories, tests and `index.ts`, and is added to `src/components/index.ts`.

## 6. Design tokens
`src/styles/tokens.css` follows this pattern (proven in production):
1. `:root`: raw values. Primitives (`--primitive-*`), then semantic groups (`--background-*`, `--border-*`, `--content-*`, `--type-*`), spacing, border, breakpoints, grid.
2. `@layer base :root`: shadcn bridge aliases (`--primary`, `--card`, `--ring`…).
3. `@theme`: maps raw values to Tailwind namespaces (`--color-*`, `--spacing-*`, `--radius-*`, `--font-*`, `--text-*`, `--leading-*`, `--tracking-*`, `--breakpoint-*`).
4. `@utility text-*`: composite typography utilities (mobile values, desktop at the breakpoint).

Rule: `--breakpoint-*` values in `@theme` must be **literal** (e.g. `1024px`), never `var()`, because they are used in `@media` queries.

The generator lives in `scripts/figma/map-tokens.ts`. Phase 1 replaces the input side with committed DTCG token files and a Style Dictionary build (`pnpm tokens:build`).

## 7. Figma constraints
- The Figma account is on the **Starter plan**: no Variables REST API, and Figma MCP is limited to about 20 calls per month. **Ask before spending an MCP call.** Prefer plugin exports and deterministic scripts.
- Component work is driven by `design-system.components` (component name plus Figma "Copy link to selection" URL, parsed by `scripts/figma/component-map.ts`).
- Secrets live in `.env.local` (git-ignored). `.env.example` lists the keys.
