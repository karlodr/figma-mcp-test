---
name: sync-tokens
description: Sync design tokens from Figma into this project. Use when the user has exported (or wants to export) Figma variables, drops *.tokens.json files into tokens/, or asks to update colors, spacing, typography or themes from Figma.
argument-hint: "[path to exported *.tokens.json files]"
---

# Sync design tokens from Figma

Source of truth: `tokens/*.tokens.json` (DTCG). `src/styles/tokens.css` is generated; never edit it by hand (a hook blocks it).

## 1. Get the export (no MCP calls)
- If the user gave file paths (e.g. `~/Downloads/*.tokens.json`), copy them into `tokens/`, overwriting the old file of the same collection.
- If not, tell them how to export: Figma desktop → **Plugins → Development → Design Tokens Export (DTCG)** → **Export variables** → save the files into `tokens/`. First-time install steps are in `figma-plugin/README.md`.
- **Don't** use Figma MCP `get_variable_defs` unless the user explicitly asks. The Starter plan allows about 20 MCP calls a month.

## 2. Register collections
Each file's root key is a collection slug. For every collection that isn't in `tokens/tokens.config.json` → `collections`:
- Add it in output order (primitives first). Give it a `title`.
- Add a `prefix` only when its names would collide with another collection (the build fails with "both map to --x" if they do). Primitive palettes normally get `"prefix": "primitive"`.
- Remove the seed collections (`primitives`, `semantic`, `typography`, `layout`) from the config **and** delete their files once the real export replaces them. Keep `shadcn.tokens.json`.
- If the type styles live under a different group or viewport names than `typography.group` / `typography.viewports`, update those keys. Breakpoint names must exist as tokens.
- `styles.tokens.json` (text and effect styles) is already registered as `styles`. If Figma defines typography as **text styles**, those become the `text-*` utilities. Remove the seed `typography` collection so the two don't both define `text-*` (the build fails if they do). Responsive pairs need text style names that start with a viewport name from `typography.viewports` (e.g. `Mobile/…`, `Desktop/…`).

## 3. Build and review
```bash
pnpm tokens:build
```
Then review the impact before anything else:
1. `git diff --stat src/styles/tokens.css` and skim `git diff src/styles/tokens.css` for removed or renamed variables.
2. For each removed CSS variable or utility, run `grep -rn "<utility-or-var>" src/` to find usages and list them for the user.
3. Repoint `tokens/shadcn.tokens.json` references that no longer resolve (the build names the broken reference).
4. Run `pnpm ds:audit`. Unknown-class errors show components that use removed tokens. Fix them by switching to the new token name, and only after telling the user.

## 4. Verify
```bash
pnpm check
```
Then run `pnpm fonts:sync` (see step 5).

## 5. Fonts
`pnpm fonts:sync` writes `src/styles/fonts.css` with `@font-face` rules for every font family the tokens use, from files in `public/fonts/<family>/`. Families it reports as missing need font files:
- **Google Fonts:** ask the user, then run `pnpm fonts:sync --google` (downloads the woff2 files into `public/fonts/`).
- **Licensed fonts:** ask the user to put the `.woff2` files in `public/fonts/<family-slug>/`, named like `Brand-SemiBoldItalic.woff2`, then run `pnpm fonts:sync`.

Report to the user: which collections and modes were synced, how many tokens were added, removed or renamed, any component changes, and anything that looked wrong in the data (e.g. an "inverse" color identical to its normal color).
