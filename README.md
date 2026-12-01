# Figma → Design System Scaffolder

Bootstrap a design system from Figma using **Figma MCP + Cursor AI**. Token sync runs automatically during setup.

## First time from zero

```bash
npm install
cp .env.example .env.local   # add CURSOR_API_KEY
npm run ds:init              # scaffold → token sync → name + node-link builder
```

### Required once

1. **`CURSOR_API_KEY`** in `.env.local` — [Cursor Settings → API Keys](https://cursor.com/settings)
2. **Figma MCP connected** — Cursor Settings → Tools & MCP → Connect **figma**
3. **Figma file URL** — prompted by `ds:init`, saved as `FIGMA_FILE_KEY`

`ds:init` automatically syncs design tokens to `src/styles/tokens.css` via Figma MCP — no manual copy-paste.

Starter tokens and fixtures are placeholders only. Real project colors, spacing, typography, and shadcn aliases should come from Figma variables written to `.cache/figma/variables.json` and then generated into `src/styles/tokens.css`.

### Optional component map

To avoid typing each component name and node link during `ds:init`, add a root-level `design-system.components` file:

```txt
component_name: Button
figma_node_url: https://www.figma.com/design/ABC123/File?node-id=12-34

component_name: Link
figma_node_url: https://www.figma.com/design/ABC123/File?node-id=56-78
```

Paste full Figma **Copy link to selection** URLs. `ds:init` extracts the node IDs, validates the file, syncs tokens first, then builds mapped components sequentially with progress. No MCP/REST component auto-discovery is used for this path.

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

Re-run `npm run ds:init` to build more components (type a name + paste a set or family-frame link). Already-built names ask before overwrite.

Or paste a prompt from `.cache/figma/prompts/<Component>.md` into Cursor chat (Agent mode).

---

## Commands

| Command | Purpose |
|---------|---------|
| `npm run ds:init` | Full wizard + **automatic token sync** |
| `npm run ds:check-prereqs` | Check required keys and Figma MCP config with ✓/✗ output |
| `npm run ds:doctor` | Check env, Figma MCP config, Figma cache, generated tokens, Storybook, and generated component health |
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

Run `npm run ds:check-prereqs` for a quick key/config check before running the full wizard.

If the message mentions Figma MCP tools being unavailable, the local wizard agent could not see the Figma plugin you connected in Cursor chat. Re-run after updating — the wizard now inherits Cursor's connected Figma MCP instead of replacing it with a bare URL.

### Figma MCP not connected

Cursor Settings → Tools & MCP → Connect **figma** (OAuth once per machine).

Run `npm run ds:doctor` to verify this project has a Figma MCP entry in `.cursor/mcp.json`. OAuth/live access is still confirmed when Cursor runs Figma MCP tools.

### tokens.css still looks like sample data

`scripts/figma/default-tokens.css` and `scripts/figma/fixtures/*` are scaffold/test data only. If `src/styles/tokens.css` says `Starter tokens`, `Fixture variables`, or `.cache/figma/variables.json` is missing, run `npm run figma:sync-tokens-mcp` before using the scaffold for real component work.

Run `npm run ds:doctor` to check the current scaffold state.

### 0 components discovered

The wizard suggests common small components (Button, Badge, Link…). Add `FIGMA_ACCESS_TOKEN` or publish components in Figma for auto-discovery.

### Component build needs a name + node link

Step 4 asks for a component **name** (folder name) and one Figma URL. A file link is not enough.

If `design-system.components` exists, Step 4 reads that file and skips the manual name/link prompts.

In Figma, paste either:
- the **component set** (diamond, full variant matrix), or
- the **parent frame** when one family is split into several diamonds (Chip, Small Chip, Chiplink). Those become variants of the typed name, not extra folders.

**Copy link to selection.** The URL must include `?node-id=`. Do not copy a single Default instance.

---

## Further reading

- Design system rules: `.cursorrules` or `CLAUDE.md`
- [Figma MCP Server Guide](https://developers.figma.com/docs/figma-mcp-server/)
