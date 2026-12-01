# How the Figma → Code Wizard Works

This document explains the flow of `npm run ds:init` — what happens at each step, what runs automatically, and what you need configured beforehand.

---

## Overview

The wizard scaffolds a design-system codebase from a Figma file, **syncs design tokens first**, then builds components one at a time from a name + component-set link — all from the terminal.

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
     ├─ Step 4 — Build components (design-system.components, or manual name + link fallback)
     └─ Summary
```

**Design tokens always come before components.** Components depend on semantic tokens from `tokens.css`.

Starter/default tokens and fixtures are placeholders only. A real scaffold run should use Figma MCP or REST variables to write `.cache/figma/variables.json`, then generate `src/styles/tokens.css` from that cache.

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

The starter `tokens.css` is only there so the app and Storybook can boot before Figma sync. Do not treat starter or fixture values as final design tokens.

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

If `.cache/figma/variables.json` is missing or empty, `figma:apply-tokens` has not performed a real sync. Re-run MCP token sync before generating production components.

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

Runs **after** tokens are synced. Names are optional hints for Step 4 — you still type the name and paste a set link.

#### REST mode (if `FIGMA_ACCESS_TOKEN` is in `.env.local`)

- Calls Figma REST API `GET /v1/files/:key`
- Builds a component catalog from published components in the file
- Classifies by tier: Small (Button, Badge, Link…), Medium (Input, Card…), Large (Form, Table…)

#### MCP-only mode (no REST token) or empty catalog

- Uses a suggested list of common **small** components: Button, Badge, Link, Icon, Checkbox, Tag, Avatar, Divider, Label, Spinner
- These are inferred as `small` tier via pattern matching in `component-catalog.ts`

---

### Step 4/4 — Build components

**Script:** `scripts/ds-init.ts` → `stepNameAndLinkLoop`

After tokens are synced, the wizard first looks for a root-level `design-system.components` file. This is the preferred path when you already know which Figma nodes map to code components.

```txt
component_name: Button
figma_node_url: https://www.figma.com/design/ABC123/File?node-id=12-34

component_name: Link
figma_node_url: https://www.figma.com/design/ABC123/File?node-id=56-78
```

The file is intentionally user-maintained. MCP/REST do not scan or decide which components to generate in this path, because Figma files can be organized differently across teams.

For each entry:

1. `component_name` becomes `src/components/<Name>/`
2. `figma_node_url` must be a Figma **Copy link to selection** URL with `?node-id=`
3. The wizard extracts the node id and validates it belongs to the token file
4. Components build sequentially with progress and a final built/failed/skipped summary

If `design-system.components` is missing or empty, the wizard falls back to the manual flow: type a **name** and paste **one component-set link**.

1. **Component name** — becomes `src/components/<Name>/` (e.g. `Chip`)
2. **Figma node link** — one set diamond, or the **parent page/frame** when Figma splits a family into several diamonds (Chip, Small Chip, Chiplink), even across sibling sections. Those become variants of the typed name, not extra folders. Not a single Default pill. `Chips with states` alone is only Chiplink.
3. Agent builds `.component.tsx`, stories, tests, `index.ts`
4. **Build another?** — repeat or finish

The URL must include `?node-id=` and belong to the same file used for tokens. A file-only URL is rejected. If `<Name>` already exists, the wizard asks whether to rebuild.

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
| `scripts/figma/component-map.ts` | Parses `design-system.components` into component names + Figma node URLs |
| `.cache/figma/prompts/<Component>.md` | Per-component generation instructions |
| `.cache/figma/variables.json` | Raw merged Figma variable defs (cache) |
| `src/styles/tokens.css` | Synced design tokens (source of truth) |

---

## Standalone commands (outside the wizard)

| Command | When to use |
|---------|-------------|
| `npm run ds:clean` | Reset generated files for a fresh test |
| `npm run ds:init` | Full wizard (re-run to continue building) |
| `npm run ds:check-prereqs` | Quick required key + Figma MCP config check with ✓/✗ output |
| `npm run ds:doctor` | Check env, Figma MCP config, token cache, generated CSS, Storybook, and generated components |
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
| Build components | Step 4: type name + paste one component-set link |
| Unit tests | Included in every component build |

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `Token expired` (403) | `FIGMA_ACCESS_TOKEN` in `.env.local` is stale | Remove the line or generate a new token at Figma Settings → Security (optional — MCP works without it) |
| Token sync failed | Missing `CURSOR_API_KEY`, or the local SDK agent could not see Figma MCP tools | Add key to `.env.local`; connect the Figma **plugin** in Cursor Settings → Tools & MCP; re-run. The wizard inherits that login — it must not pass a bare unauthenticated MCP URL. |
| Unsure if required keys are ready | `.env.local`, `CURSOR_API_KEY`, `FIGMA_FILE_KEY`, or Figma MCP config may be missing | Run `npm run ds:check-prereqs` |
| Unsure if Figma MCP is configured | Missing `.cursor/mcp.json` or no `figma` MCP server entry | Run `npm run ds:doctor`; connect Figma in Cursor Settings → Tools & MCP if it reports a failure |
| `tokens.css` still says "Starter tokens" | Agent didn't finish or couldn't reach Figma | Re-run `npm run figma:sync-tokens-mcp` |
| `tokens.css` says "Fixture variables" | Test fixture data was generated instead of real Figma variables | Run `npm run figma:sync-tokens-mcp`, then confirm `.cache/figma/variables.json` exists |
| Unsure if scaffold is healthy | Env, cache, or generated files may be incomplete | Run `npm run ds:doctor` |
| Suggested defaults instead of real catalog | No published components in Figma file | Publish components in Figma, or add `FIGMA_ACCESS_TOKEN` for REST discovery |
| Component build failed | File link or a single variant pasted instead of the set/family | Select the diamond set, or the parent frame of related sets → Copy link to selection (`?node-id=` required) |
| Family split into 3 folders | Each diamond was treated as its own component | Type one name (e.g. Chip) and paste the parent frame around Chip + Small Chip + Chiplink |
| Component map ignored | `design-system.components` is missing, empty, or invalid | Run `npm run ds:doctor` and fix the reported manifest issue |

---

## Typical happy-path timeline

1. `npm run ds:clean`
2. Restore `.env.local` with keys
3. Connect Figma MCP in Cursor
4. `npm run ds:init`
5. Step 1: scaffold created
6. Step 2: tokens synced — takes 1–3 minutes
7. Step 3: catalog scanned (or small defaults suggested)
8. Step 4: type **Button** → paste the Button set (or family frame) link → built with tests
9. Build another? type **Chip** + the Chips parent-frame link, or finish
10. Review `src/styles/tokens.css` and `src/components/Button/`, `src/components/Badge/`
