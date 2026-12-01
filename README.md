# Design System Starter

A template for client projects: **Next.js 16 + Tailwind CSS v4**, with design tokens synced from Figma and a tested, documented component library. You drive it from an agent (Claude Code), not a wizard.

## Start a new client project

1. On GitHub, click **Use this template** → create the client's repository.
2. Clone it, use Node 24 (`nvm use`), then:

```bash
pnpm install
```

```bash
cp .env.example .env.local
```

3. Export the client's Figma variables with the plugin into `tokens/`, then run `pnpm tokens:build`.

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Run the Next.js app at http://localhost:3000 |
| `pnpm storybook` | Browse components and tokens at http://localhost:6006 |
| `pnpm test` | Component tests |
| `pnpm tokens:build` | Regenerate `tokens.css` from `tokens/*.tokens.json` |
| `pnpm test:scripts` | Token build, plugin contract and Figma URL tests |
| `pnpm check` | Typecheck, lint and all tests |
| `pnpm build` | Production build |

## How it fits together

```
Figma variables ──(figma-plugin)──► tokens/*.tokens.json ──(pnpm tokens:build)──► src/styles/tokens.css ──► src/components/*
                                     DTCG, committed          Style Dictionary          :root + @theme inline
```

- **Tokens:** see [tokens/README.md](tokens/README.md) and [figma-plugin/README.md](figma-plugin/README.md). Storybook → *Foundations / Variables* shows every token.
- **Components:** each one lives in `src/components/<Name>/` with its stories and tests. Rules are in [CLAUDE.md](CLAUDE.md).
- **Component list:** `design-system.components` maps component names to Figma node links.

## Roadmap

- [x] Phase 0: pnpm, Next.js app, Storybook 10, wizard and Cursor SDK removed
- [x] Phase 1: committed DTCG token files + Style Dictionary build (`pnpm tokens:build`) with theme modes, Figma export plugin
- [ ] Phase 2: Claude Code skills (`/sync-tokens`, `/component`, `/audit`) and check hooks
- [ ] Phase 3: accessible primitives (Radix via shadcn), Storybook a11y addon
- [ ] Phase 4: `pnpm setup:client` to reset example tokens and components for a new client
