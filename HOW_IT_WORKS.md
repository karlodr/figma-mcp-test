# How the Figma → Code Wizard Works

This document explains the flow of `npm run ds:init` — what happens at each step, what runs automatically, and what you need configured beforehand.

---

## Overview

The wizard scaffolds a design-system codebase from a Figma file, **syncs design tokens first**, then guides you through building components one at a time (or fully automated) — all from the terminal.

```
npm run ds:init
     │
     ├─ Prerequisites (you set up once)
     │    • CURSOR_API_KEY in .env.local
     │    • FIGMA_FILE_KEY in .env.local (or paste URL when prompted)
     │    • Figma MCP connected in Cursor Settings
     │
     ├─ Step 1 — Scaffold project folders + starter tokens.css
     ├─ Step 2 — Sync design tokens (Figma variables → src/styles/tokens.css)
     ├─ Step 3 — Scan Figma file for components (REST) or suggest small defaults
     ├─ Step 4 — Build components (guided loop or fully automated)
     └─ Summary
```

**Design tokens always come before component selection.** Components depend on semantic tokens from `tokens.css`.

---

## Before you run the wizard

### Required

| Item | Where | Why |
|------|-------|-----|
| `CURSOR_API_KEY` | `.env.local` | Powers automated token sync and component generation via Cursor SDK |
| Figma MCP connected | Cursor Settings → Tools & MCP → **figma** | Agent needs MCP to read variables and design context |

### Optional but useful

| Item | Where | Why |
|------|-------|-----|
| `FIGMA_FILE_KEY` | `.env.local` | Skips the Figma URL prompt on re-runs |
| `FIGMA_ACCESS_TOKEN` | `.env.local` | Enables REST API component auto-discovery (Enterprise not required for this) |

### Resetting for a clean test

```bash
npm run ds:clean    # removes src/, .cache/, .env.local
cp .env.example .env.local   # restore and fill in your keys
npm run ds:init
```

---

## Step-by-step flow

### Step 1/4 — Scaffold

**Script:** `scripts/scaffold.ts`

Creates the project skeleton if missing:

- `src/app/` — Next.js App Router entry (`layout.tsx`, `globals.css`)
- `src/styles/tokens.css` — starter placeholder tokens (replaced in Step 2)
- `src/utils/cn.ts` — Tailwind class merge utility
- `src/components/index.ts` — barrel export
- `.cache/figma/` — cache for prompts, variable JSON, wizard state

If folders already exist from a prior run, they are skipped.

---

### Step 2/4 — Sync design tokens (first)

**Script:** `scripts/ds-init.ts` → `stepPrepareTokens`  
**Engine:** `scripts/figma/sync-tokens-mcp.ts`

This runs **before** any component questions. Tokens are the foundation — components map to semantic utilities from `tokens.css`.

#### Path A: REST Variables API (Enterprise only)

If REST mode and Figma Enterprise:

1. `GET /v1/files/:key/variables/local`
2. `mapFigmaVariablesToTokens()` maps all collections
3. `generateTokensCss()` writes `src/styles/tokens.css`

#### Path B: Figma MCP + Cursor Agent (default)

Used when REST Variables API is unavailable (most accounts):

1. Wizard launches a **Cursor Agent** via `@cursor/sdk` with a token-sync prompt
2. Agent uses **Figma MCP** tools:
   - `get_metadata` — find FOUNDATIONS pages (Colors, Typography, Spacing, etc.)
   - `get_variable_defs` — pull variables from each foundations frame
3. Agent writes merged defs to `.cache/figma/variables.json`
4. Post-processing runs `figma:apply-tokens` logic:
   - `mapMcpVariableDefsToTokens()` parses the JSON
   - `generateTokensCss()` writes `src/styles/tokens.css`

#### How to tell sync worked

Open `src/styles/tokens.css` — it should say:

```css
/* Synced from Figma: Your Design System (ABC123xyz) */
```

If it still says `Starter tokens`, sync failed.

After a successful sync, the wizard also scaffolds a **Design Tokens Storybook showcase** (`Foundations → Variables`) so you can preview every synced variable immediately:

```bash
npm run storybook
```

---

### Step 3/4 — Scan components (background)

**Script:** `scripts/ds-init.ts` → `stepDiscoverComponents`

Runs **after** tokens are synced. No manual component entry at this stage.

#### REST mode (if `FIGMA_ACCESS_TOKEN` is in `.env.local`)

- Calls Figma REST API `GET /v1/files/:key`
- Builds a component catalog from published components in the file
- Classifies by tier: Small (Button, Badge, Link…), Medium (Input, Card…), Large (Form, Table…)

#### MCP-only mode (no REST token) or empty catalog

- Uses a suggested list of common **small** components: Button, Badge, Link, Icon, Checkbox, Tag, Avatar, Divider, Label, Spinner
- These are inferred as `small` tier via pattern matching in `component-catalog.ts`

---

### Step 4/4 — Build components

**Script:** `scripts/ds-init.ts` → `stepComponentGeneration`

After tokens are synced, the wizard asks how you want to build components.

#### Mode choice

| Mode | Behavior |
|------|----------|
| **Guide me (recommended)** | Interactive loop — you pick one component at a time |
| **Fully automated** | Builds every remaining catalog component without review (warns about token usage and missed edge cases) |

#### Guided loop

1. Shows a **progress bar**: `[████░░░░░░] 2/10 (20%) — Small 1/6 · Medium 0/3 · Large 0/1`
2. Lists **remaining small components first** (Button, Badge, Link, etc.)
3. Options per round:
   - Pick a single component → builds it → returns to the same question (built items disappear from the list)
   - **Build all remaining** for the current tier (e.g. all small)
   - **Skip for now** — finish wizard
4. When the small tier is complete, the loop moves to medium, then large
5. Each build includes a **complete package**:
   - `Component.component.tsx` — presentational React component with cva variants
   - `Component.stories.tsx` — Storybook CSF 3
   - `Component.test.tsx` — Vitest + React Testing Library unit tests
   - `index.ts` — barrel export

Re-run `npm run ds:init` to continue where you left off — already-built components are detected from disk and excluded from the list.

#### Fully automated

- Confirms before starting (high token usage warning)
- Builds all remaining components in tier order: small → medium → large
- Same file package as guided mode (component + stories + tests)

---

## Architecture diagram

```
┌─────────────────────────────────────────────────────────────┐
│  npm run ds:init  (scripts/ds-init.ts)                      │
│  Interactive wizard — runs in your terminal                   │
└──────────────────────────┬──────────────────────────────────┘
                           │
         ┌─────────────────┼─────────────────┐
         ▼                 ▼                 ▼
   ┌───────────┐   ┌─────────────┐   ┌──────────────────┐
   │ Scaffold  │   │ REST API    │   │ Cursor Agent     │
   │ (local)   │   │ (optional)  │   │ (@cursor/sdk)    │
   └───────────┘   └─────────────┘   └────────┬─────────┘
                                               │
                                               ▼
                                    ┌──────────────────────┐
                                    │ Figma MCP            │
                                    │ (Cursor Settings)    │
                                    │                      │
                                    │ • get_variable_defs  │
                                    │ • get_design_context │
                                    │ • get_metadata       │
                                    └──────────────────────┘
                                               │
                                               ▼
                                    ┌──────────────────────┐
                                    │ Output on disk         │
                                    │                        │
                                    │ • src/styles/tokens.css│
                                    │ • .cache/figma/*.json  │
                                    │ • src/components/*     │
                                    └──────────────────────┘
```

---

## Key files reference

| File | Role |
|------|------|
| `scripts/ds-init.ts` | Main wizard orchestrator |
| `scripts/ds-clean.ts` | Wipes `src/`, `.cache/`, `.env.local` |
| `scripts/figma/sync-tokens-mcp.ts` | Token sync via Cursor Agent |
| `scripts/figma/run-component-mcp.ts` | Single component build via Cursor Agent |
| `scripts/figma/built-components.ts` | Detects already-built components on disk |
| `scripts/figma/mcp-agent.ts` | Shared Cursor SDK + MCP runner |
| `scripts/figma/map-tokens.ts` | Figma variables → CSS + @theme mapper |
| `scripts/figma/component-catalog.ts` | Tier classification (small/medium/large) |
| `.cache/figma/prompts/<Component>.md` | Per-component generation instructions |
| `.cache/figma/variables.json` | Raw merged Figma variable defs (cache) |
| `src/styles/tokens.css` | Synced design tokens (source of truth) |

---

## Standalone commands (outside the wizard)

| Command | When to use |
|---------|-------------|
| `npm run ds:clean` | Reset generated files for a fresh test |
| `npm run ds:init` | Full wizard (re-run to continue building) |
| `npm run figma:sync-tokens-mcp` | Re-sync tokens only |
| `npm run figma:apply-tokens` | Regenerate `tokens.css` from existing `variables.json` |
| `npm run figma:generate-prompts -- Button Badge` | Generate component prompt files manually |

---

## What's automated vs manual

| Task | Automated in wizard? |
|------|----------------------|
| Scaffold folders | Yes (Step 1) |
| Token sync | Yes (Step 2) — always before components |
| Component discovery | Partial — REST auto-discovers if token + published components exist; otherwise suggested small defaults |
| Build components | Guided loop or fully automated (Step 4) |
| Unit tests | Included in every component build |

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `Token expired` (403) | `FIGMA_ACCESS_TOKEN` in `.env.local` is stale | Remove the line or generate a new token at Figma Settings → Security (optional — MCP works without it) |
| Token sync failed | Missing `CURSOR_API_KEY` or Figma MCP not connected | Add key to `.env.local`; connect MCP in Cursor Settings |
| `tokens.css` still says "Starter tokens" | Agent didn't finish or couldn't reach Figma | Re-run `npm run figma:sync-tokens-mcp` |
| Suggested defaults instead of real catalog | No published components in Figma file | Publish components in Figma, or add `FIGMA_ACCESS_TOKEN` for REST discovery |
| Component build failed | MCP not connected or no node-id for component | Connect MCP; ensure component exists in Figma with a shareable node URL |

---

## Typical happy-path timeline

1. `npm run ds:clean`
2. Restore `.env.local` with keys
3. Connect Figma MCP in Cursor
4. `npm run ds:init`
5. Step 1: scaffold created
6. Step 2: tokens synced — takes 1–3 minutes
7. Step 3: catalog scanned (or small defaults suggested)
8. Step 4: choose **Guide me** → pick **Button** → built with tests — takes several minutes
9. Loop returns → pick **Badge** → built
10. Review `src/styles/tokens.css` and `src/components/Button/`, `src/components/Badge/`
