# Design System Starter: Agent Rules

## 1. What this repo is
A **template repository** for client projects. Each new client gets their own copy (GitHub "Use this template"). It is an empty Next.js app plus:

- a **design token pipeline**: Figma variables → `src/styles/tokens.css` (Tailwind v4 `@theme`)
- a **presentational component library** in `src/components/`, documented in Storybook and tested with Vitest

The work is driven from the agent (Claude Code), not from an interactive wizard. Scripts must be deterministic and non-interactive so the agent can run them.

**Template vs client files.** Files listed in `scripts/template/managed.json` (scripts, plugin, skills, hooks, configs, this file) belong to the template and are updated in client copies by `pnpm template:update`. Fix tooling bugs in the template repository, not only in a client copy, or the next update reports them as local edits. Tokens, components, `src/app`, `design/` and the README belong to each client.

## 2. Core stack
- **Runtime:** Node 22+ (`.nvmrc` pins 24 LTS).
- **Package manager:** pnpm only. Never use npm or yarn, and never commit `package-lock.json` or `yarn.lock`.
- **Framework:** Next.js 16 (App Router), React 19, TypeScript strict
- **Styling:** Tailwind CSS v4, CSS-first (`@theme`), no `tailwind.config.js`
- **Variants:** `class-variance-authority` + `tailwind-merge` + `clsx` via `cn()` in `src/utils/cn.ts`
- **Interactive behaviour:** Radix primitives from the `radix-ui` package (`import { Checkbox as CheckboxPrimitive } from "radix-ui"`)
- **Tests:** Vitest + React Testing Library + `@testing-library/jest-dom` + `@testing-library/user-event`, axe-core via `expectNoA11yViolations` in `src/test/a11y.ts`
- **Docs:** Storybook 10 (`@storybook/nextjs-vite`), CSF 3, with `@storybook/addon-a11y`. Import story types from `@storybook/nextjs-vite`.
- **Lint:** Next's ESLint config plus the full `jsx-a11y` recommended rules for `src/**/*.tsx`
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
| `pnpm tokens:build` / `pnpm tokens:check` | Regenerate / verify `src/styles/tokens.css` from `tokens/` |
| `pnpm fonts:sync [--google]` / `pnpm fonts:check` | Regenerate / verify `src/styles/fonts.css` (`@font-face` for the fonts the tokens use, from `public/fonts/`). `--google` downloads missing families first: **ask the user before running it** |
| `pnpm setup:client --name "<Client>" [--figma <url>] [--dry-run]` | One-time setup of a fresh copy for a client (name, Figma file) |
| `pnpm ds:status [--json\|--markdown]` | Workflow stage (setup → tokens → register → fonts → plan → build → fix → visual → done) and the one next step. `--markdown`: component inventory |
| `pnpm ds:doctor [--fix]` | Machine and project setup checks (Node, pnpm, deps, hooks, generated CSS, Chromium, .env.local, template link). `--fix` applies the safe fixes |
| `pnpm figma:inbox [--apply] [--dir <folder>]` | Plugin exports waiting in ~/Downloads and where they go. `--apply` copies them into `tokens/` and `design/components/` |
| `pnpm tokens:diff [<files…>]` | What new token exports would change (or the current tokens vs git HEAD): variables, utilities, unregistered collections, component classes that break |
| `pnpm ds:built <Name…> [--all\|--check]` | Record that components match their Figma spec export (`design/built.json`), so `ds:status` notices when the designer changes them. `--check` lists changed ones |
| `pnpm ds:figma-report [--out <file>]` | Report for the designer: values not bound to variables, text without styles, missing exports, open questions |
| `pnpm ds:components` | Client, planned (design-system.components) vs built components |
| `pnpm template:update [--apply]` | Pull template tooling updates into a client copy (three-way merge of the paths in `scripts/template/managed.json`). Dry run without `--apply` |
| `pnpm ds:new <Name> --element <tag>` | Scaffold a component folder (component, stories, tests, usage docs, index + barrel export) |
| `pnpm ds:spec <Name>` | Summarise `design/components/<Name>.figma.json` with token → utility mapping |
| `pnpm ds:visual <Name> [--init] [--threshold 2] [--rebuild]` | Screenshot each Figma variant's story and pixel-diff it against `<Name>.figma.png`. Mapping in `<Name>.visual.json` (optional `threshold`, per-variant `theme`); images in `.cache/visual/<Name>/`. Needs Chromium once: `pnpm exec playwright install chromium` |
| `pnpm ds:audit [Name]` | Check classes against tokens, raw colors, required files, barrel, native-attr shadowing |
| `pnpm check` | Token check, typecheck, lint, ds:audit and all tests. Run before saying work is done. |

## 4. Directory layout
```text
src/
├── app/                  # Next.js routes. globals.css imports tokens.css
├── styles/tokens.css     # GENERATED by pnpm tokens:build. Do not hand-edit
├── styles/fonts.css      # GENERATED by pnpm fonts:sync. Do not hand-edit
├── utils/cn.ts
├── test/a11y.ts          # expectNoA11yViolations (axe-core) for component tests
└── components/
    ├── index.ts          # Barrel. Only app-safe components (no `?raw` imports). Starts empty
    └── <ComponentName>/
        ├── <ComponentName>.component.tsx   # component, props type, cva variants
        ├── <ComponentName>.stories.tsx     # CSF 3
        ├── <ComponentName>.test.tsx        # Vitest + RTL
        ├── <ComponentName>.mdx             # Usage docs (when to use, do and don't, a11y), from the Figma description
        └── index.ts
tokens/                   # DTCG token JSON (source of truth) + tokens.config.json
figma-plugin/             # Private Figma plugin: variables → DTCG files, component → spec JSON
design/components/        # <Name>.figma.json + .figma.png (plugin export), <Name>.visual.json (variant → story args)
design/decisions.md       # Design decisions and open questions, so nothing is asked twice
design/built.json         # Spec fingerprint per built component (pnpm ds:built)
.claude/                  # Agent skills (/setup-client, /sync-tokens, /component, /audit) + hooks
.github/workflows/ci.yml  # CI: pnpm check + pnpm build on pushes to main and PRs
scripts/ds/               # ds:new, ds:audit, ds:spec, ds:components, ds:status, ds:doctor, ds:visual
scripts/hooks/            # Claude Code hook scripts
scripts/setup/            # setup:client (one-time client setup, with tests)
scripts/template/         # template:update + managed.json (files the template owns)
scripts/tokens/           # Style Dictionary build, Tailwind v4 format, fonts, tokens:diff (with tests)
scripts/figma/            # Figma URL parser, design-system.components reader, figma:inbox (with tests)
```
`src/components/DesignTokens/` is a Storybook-only showcase of every token. It is not exported from the barrel.

## 5. Component rules
- Components are **presentational only**: no data fetching, routing, global state or business logic. Data and callbacks come in through props.
- Style only with token utilities generated from `tokens.css` (the client's names, e.g. `bg-background-brand`, `text-content-default`, `rounded-md`; `pnpm ds:spec` lists them per component). No raw hex values and no arbitrary values when a token exists.
- Must be **WCAG 2.1 AA**: semantic elements, keyboard support, visible focus, labels for icon-only controls, `aria-*` only where native semantics don't cover it.
- **Interactive widgets use Radix.** Anything with non-trivial keyboard, focus or ARIA behaviour (checkbox, switch, radio group, select, tabs, dialog, popover, tooltip, dropdown menu, accordion…) wraps a primitive from `radix-ui` instead of hand-rolled behaviour. `.claude/skills/component/reference/radix-checkbox.md` is the reference: Radix part for behaviour, cva + token utilities for looks, Radix states styled with `aria-checked:`, `data-[state=open]:` and similar variants. Mark these files `"use client"`. shadcn/ui source is a fine starting point to read, but copy it into our folder layout and swap its classes for our tokens.
- Every test file includes an axe check: `await expectNoA11yViolations(container)` from `@/test/a11y`. `ds:audit` warns when it's missing. Color contrast can't be checked in jsdom; Storybook's Accessibility panel checks it in a real browser.
- Don't shadow native HTML attributes with variant props (e.g. use `variant`, not `type`, on a button). `ds:audit` warns about this.
- Every component ships its stories, tests, usage docs (`<Name>.mdx`) and `index.ts`, and is added to `src/components/index.ts`.
- Classes using a deprecated token (`ds:audit` warning `deprecated-token`) are switched to the new name it suggests.

## 6. Design tokens
- **Source of truth:** `tokens/*.tokens.json` (DTCG). `src/styles/tokens.css` is GENERATED by `pnpm tokens:build` (Style Dictionary + `scripts/tokens/tailwind-v4.ts`). Never hand-edit `tokens.css`. Change the JSON or `tokens/tokens.config.json`, then rebuild. `pnpm tokens:check` fails if they drift apart.
- **From Figma:** the private plugin in `figma-plugin/` exports variable collections as DTCG files, plus `styles.tokens.json` for text styles (→ `text-*` utilities) and effect styles (→ `shadow-*`, `blur-*`). No MCP calls. Each new collection must be registered in `tokens/tokens.config.json`.
- **Fonts:** `src/styles/fonts.css` is GENERATED by `pnpm fonts:sync` from the first family of each font stack in the tokens and the files in `public/fonts/<family-slug>/`. Never hand-edit it, and never add `next/font` or a Google Fonts `<link>`: the family names must match the tokens exactly.
- Generated CSS layout: `:root` raw tokens → `[data-theme="…"]` mode overrides → `@layer base` collections (e.g. a shadcn bridge) → `@theme inline` Tailwind mapping → `@utility text-*` typography.
- `--breakpoint-*` values in `@theme` must be **literal**, never `var()`, because `@media` queries can't read them. The generator enforces this.
- `tokens/README.md` documents the config keys.

## 7. Figma constraints
- The Figma account is on the **Starter plan**: no Variables REST API, and Figma MCP is limited to about 20 calls per month. **Ask before spending an MCP call.** Prefer plugin exports and deterministic scripts.
- Component work is driven by `design-system.components` (component name plus Figma "Copy link to selection" URL, parsed by `scripts/figma/component-map.ts`).
- Secrets live in `.env.local` (git-ignored). `.env.example` lists the keys.

## 8. Agent workflow
- **Skills** (`.claude/skills/`):
  - Getting around: `/start` (find the stage with `ds:status`, do the next step), `/guide` (explain the project and workflow), `/doctor` (diagnose and fix setup problems)
  - Workflow: `/setup-client` (new client copy → name, Figma file), `/figma-handoff` (plugin install, exports, pick-up from Downloads, change preview), `/sync-tokens` (Figma export → tokens → impact review), `/component <Name>` (spec → code), `/build-all` (every remaining component), `/audit` (health check and what's left to build), `/handoff` (demo Storybook + HANDOFF.md)
  - Maintenance: `/update-template` (pull template fixes into a client copy)
- **Decisions log:** read `design/decisions.md` before syncing tokens or building a component, and add an entry for every design decision the user makes (open questions get `**Status:** open`). Never ask a question it already answers.
- **Plain-language requests map to skills.** "How do I use this?" / "what can you do?" → `/guide`. "Let's start" / "what's next?" / "continue" → `/start`. "Where are we?" → `pnpm ds:status`. "I exported from Figma" → `/figma-handoff`. "It's broken" / a failing hook → `/doctor`. When unsure what the user wants next, run `pnpm ds:status` and offer its next step.
- **Hooks** (`.claude/settings.json`):
  - Editing `src/styles/tokens.css` or `src/styles/fonts.css` by hand is blocked.
  - Editing `tokens/*.json` rebuilds `tokens.css` and `fonts.css`.
  - Editing a component runs `ds:audit` on it; errors come back as feedback.
  - Before finishing a turn, the full check suite runs once per set of changes; failures block the turn from ending.
- **Design input, cheapest first:** plugin spec export (`design/components/*.figma.json`, free), then user screenshot or Dev Mode CSS, then Figma MCP (**ask first**).
- Hooks pick the Node version from `.nvmrc` through nvm. If they report an old Node, ask the user to run `nvm alias default 24`.
