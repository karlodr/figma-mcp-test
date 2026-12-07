# Design System Starter

A template for client projects: **Next.js 16 + Tailwind CSS v4**, with design tokens synced from Figma and a tested, documented component library. It ships as a **clean slate**: no design tokens and no components. Each client's tokens come from their own Figma file with `/sync-tokens`, and their components with `/component`. You drive it from an agent (Claude Code), not a wizard.

## New here?

Open the project in Claude Code and say **"how do I use this?"** (`/guide`) or **"let's start"** (`/start`). Claude works out where the project is (`pnpm ds:status`) and walks you through the next step, telling you whenever something has to happen in Figma.

## Start a new client project

1. On GitHub, click **Use this template** → create the client's repository.
2. Clone it, use Node 24 (`nvm use`), then:

```bash
pnpm install
```

3. Name the project and link the client's Figma file. In Claude Code, type `/setup-client Acme Corp <figma-url>`, or run:

```bash
pnpm setup:client --name "Acme Corp" --figma "https://www.figma.com/design/<FILE_KEY>/…"
```

Add `--dry-run` to preview.

4. Export the client's Figma variables with the plugin, then `/sync-tokens ~/Downloads/*.tokens.json`.
5. List components in `design-system.components` and build them with `/component <Name>`.

### Getting template updates into a client copy

Template fixes (scripts, plugin, skills, hooks, configs, dependency bumps) don't reach existing copies by themselves. In the client repo, type `/update-template` in Claude Code, or run:

```bash
pnpm template:update
```

That shows what would change. Add `--apply` to write it. It only touches the files listed in `scripts/template/managed.json`, keeps the client's own edits (three-way merge), and never changes tokens, components or the app. The link to the template is `"template"` in `package.json`.

> **Maintainers:** this repository must have **Settings → General → Template repository** turned on for "Use this template" to appear.

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Run the Next.js app at http://localhost:3000 |
| `pnpm storybook` | Browse components and tokens at http://localhost:6006 |
| `pnpm test` | Component tests |
| `pnpm tokens:build` | Regenerate `tokens.css` from `tokens/*.tokens.json` |
| `pnpm fonts:sync` | Write `@font-face` rules for the fonts the tokens use (`--google` downloads them first) |
| `pnpm test:scripts` | Token build, plugin contract and Figma URL tests |
| `pnpm setup:client` | One-time client setup (see above) |
| `pnpm template:update` | Pull template updates into a client copy (`--apply` to write) |
| `pnpm ds:status` | Where the project is in the workflow, and the next step |
| `pnpm ds:doctor` | Check the machine and project setup (`--fix` for the safe fixes) |
| `pnpm figma:inbox` | Find Figma plugin exports in Downloads (`--apply` copies them in) |
| `pnpm tokens:diff` | Preview what new token exports change or break |
| `pnpm ds:figma-report` | What the designer should fix in Figma (unbound values, missing exports, open questions) |
| `pnpm ds:built <Name>` | Record that a component matches its Figma export, so later Figma changes are noticed |
| `pnpm ds:components` | Client, and what's planned vs built |
| `pnpm ds:new <Name>` | Scaffold a component |
| `pnpm ds:spec <Name>` | Read a Figma component spec with token mapping |
| `pnpm ds:audit` | Check components against the design tokens |
| `pnpm ds:visual <Name>` | Compare each component variant with the Figma image, pixel by pixel. Needs Chromium once: `pnpm exec playwright install chromium` |
| `pnpm check` | Token check, typecheck, lint, audit and all tests |
| `pnpm build` | Production build |

## Accessibility

- Interactive components are built on **Radix** primitives (`radix-ui`), so keyboard and ARIA behaviour is handled. The pattern lives in `.claude/skills/component/reference/radix-checkbox.md`.
- Every component test runs **axe-core** (`expectNoA11yViolations`), and ESLint runs the full **jsx-a11y** rule set.
- Storybook's **Accessibility** panel (`@storybook/addon-a11y`) checks each story in a real browser, including colour contrast.

## How it fits together

```
Figma variables ──(figma-plugin)──► tokens/*.tokens.json ──(pnpm tokens:build)──► src/styles/tokens.css ──► src/components/*
                                     DTCG, committed          Style Dictionary          :root + @theme inline
```

- **Tokens:** see [tokens/README.md](tokens/README.md) and [figma-plugin/README.md](figma-plugin/README.md). Storybook → *Foundations / Variables* shows every token.
- **Components:** each one lives in `src/components/<Name>/` with its stories and tests. Rules are in [CLAUDE.md](CLAUDE.md).
- **Component list:** `design-system.components` maps component names to Figma node links.

## Working with the agent (Claude Code)

| Say / type | What happens |
|---|---|
| "how do I use this?" / `/guide` | Explains the workflow, marking where this project is |
| "let's start" / "what's next?" / `/start` | Finds the current stage and does the next step |
| "it's broken" / `/doctor` | Checks Node, pnpm, dependencies, hooks, generated CSS, Chromium; fixes what's safe |
| "I exported from Figma" / `/figma-handoff` | Plugin install and export steps, picks files up from Downloads, previews what a change breaks |
| `/setup-client Acme <figma-url>` | Names the project for the client, links the Figma file, guides the first token sync |
| `/sync-tokens ~/Downloads/*.tokens.json` | Imports a Figma variables export, rebuilds `tokens.css`, reports what changed and which components are affected |
| `/component Button` | Builds or updates `src/components/Button` from `design/components/Button.figma.json` (exported with the plugin) |
| `/update-template` | Pulls template fixes into a client copy and helps resolve conflicts |
| `/build-all` | Builds every planned component that has a Figma spec, one at a time |
| `/audit` | Health check: token drift, invalid classes, a11y review, what's left to build |
| `/handoff` | Static Storybook build plus a `HANDOFF.md` summary for the client |

Hooks keep it honest: generated CSS can't be hand-edited, token edits rebuild automatically, component edits are audited, and the full check suite must pass before the agent finishes.

## Roadmap

- [x] Phase 0: pnpm, Next.js app, Storybook 10, wizard and Cursor SDK removed
- [x] Phase 1: committed DTCG token files + Style Dictionary build (`pnpm tokens:build`) with theme modes, Figma export plugin
- [x] Phase 2: Claude Code skills (`/sync-tokens`, `/component`, `/audit`), hooks, `ds:*` scripts, plugin component spec export
- [x] Phase 3: Radix primitives (Checkbox reference), axe checks in every component test, Storybook a11y addon, jsx-a11y lint
- [x] Phase 4: `pnpm setup:client` + `/setup-client` to set up a fresh copy for a client
