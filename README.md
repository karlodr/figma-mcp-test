# Figma → Design System Scaffolder

Bootstrap a design system from Figma using **Figma MCP + Cursor AI**. Token sync runs automatically during setup.

## First time from zero

```bash
npm install
cp .env.example .env.local   # add CURSOR_API_KEY
npm run ds:init              # scaffold → token sync → guided component builder
```

### Required once

1. **`CURSOR_API_KEY`** in `.env.local` — [Cursor Settings → API Keys](https://cursor.com/settings)
2. **Figma MCP connected** — Cursor Settings → Tools & MCP → Connect **figma**
3. **Figma file URL** — prompted by `ds:init`, saved as `FIGMA_FILE_KEY`

`ds:init` automatically syncs design tokens to `src/styles/tokens.css` via Figma MCP — no manual copy-paste.

### Optional

- **`FIGMA_ACCESS_TOKEN`** — enables REST auto-discovery of components (not required)

---

## Reset for a fresh test

```bash
npm run ds:clean    # removes src/, .cache/figma/, .env.local
npm run ds:init
```

---

## After setup

Re-run `npm run ds:init` to continue building components — already-built items are skipped automatically.

Or paste a prompt from `.cache/figma/prompts/<Component>.md` into Cursor chat (Agent mode).

---

## Commands

| Command | Purpose |
|---------|---------|
| `npm run ds:init` | Full wizard + **automatic token sync** |
| `npm run ds:clean` | Wipe generated files for fresh test |
| `npm run figma:sync-tokens-mcp` | Re-sync all 8 variable collections via MCP |
| `npm run figma:apply-tokens` | Generate `tokens.css` from `.cache/figma/variables.json` |
| `npm run figma:run-getting-started` | Legacy: build first component via `_getting-started.md` |
| `npm run figma:test-mapper` | Run token mapper unit tests |
| `npm run figma:generate-prompts -- Button` | Generate more component prompts |
| `npm run figma:test` | Test optional REST token |
| `npm run figma:sync-tokens` | REST sync (Enterprise only) |

---

## Troubleshooting

### Token sync failed — missing CURSOR_API_KEY

Add `CURSOR_API_KEY` to `.env.local` and re-run `npm run ds:init` or `npm run figma:sync-tokens-mcp`.

### Figma MCP not connected

Cursor Settings → Tools & MCP → Connect **figma** (OAuth once per machine).

### 0 components discovered

The wizard suggests common small components (Button, Badge, Link…). Add `FIGMA_ACCESS_TOKEN` or publish components in Figma for auto-discovery.

---

## Further reading

- Design system rules: `.cursorrules` or `CLAUDE.md`
- [Figma MCP Server Guide](https://developers.figma.com/docs/figma-mcp-server/)
