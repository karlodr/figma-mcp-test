---
name: sync-tokens
description: Sync design tokens from Figma into this project. Use when the user has exported (or wants to export) Figma variables, drops *.tokens.json files into tokens/, or asks to update colors, spacing, typography or themes from Figma.
argument-hint: "[path to exported *.tokens.json files]"
---

# Sync design tokens from Figma

Source of truth: `tokens/*.tokens.json` (DTCG). `src/styles/tokens.css` is generated; never edit it by hand (a hook blocks it).

## 1. Get the export (no MCP calls)
- Read `design/decisions.md` for earlier token decisions (main font, which breakpoint is "desktop", known Figma quirks) so they aren't asked again.
- If the user gave file paths (e.g. `~/Downloads/*.tokens.json`), copy them into `tokens/`, overwriting the old file of the same collection.
- If they just say they exported, run `pnpm figma:inbox` to find the files in `~/Downloads` (handles browser duplicates like `colors.tokens (1).json`), and `pnpm figma:inbox --apply` to copy them.
- On an existing token set, preview first: `pnpm tokens:diff <files…>` lists removed/renamed variables and the component classes that would break. Share that with the user before copying.
- If not, tell them how to export: Figma desktop → **Plugins → Development → Design Tokens Export (DTCG)** → **Export variables** → save the files into `tokens/`. First-time install steps are in `figma-plugin/README.md`.
- **Don't** use Figma MCP `get_variable_defs` unless the user explicitly asks. The Starter plan allows about 20 MCP calls a month.

## 2. Configure `tokens/tokens.config.json`
The template ships with no tokens and an empty config (`"collections": {}`). Everything below comes from the client's export, so read the files first: collection names, top-level groups, modes, and how type is defined.

**Collections.** Each file's root key is a collection slug. Register every new one under `collections`:
- In output order: raw palettes first, then the collections that alias them. Give each a `title`.
- Add a `prefix` only when names would collide with another collection (the build fails with "both map to --x"). A raw palette that semantic colors alias usually gets one (e.g. `"prefix": "primitive"`).
- `styles` (from `styles.tokens.json`, text and effect styles) is registered like any other collection.
- A collection removed from Figma: delete its file and its config entry.

**Tailwind namespaces (first sync).** Colors always map to `--color-*`. For other groups, add `theme.groups` entries from group name to namespace, using the client's group names, e.g. `"spacing": "spacing"` (→ `p-16`), `"radius": "radius"` (→ `rounded-md`), `"breakpoint": "breakpoint"` (→ `md:`), `"font-family": "font"`. Point `theme.aliases["--font-sans"]` at the main font family token so `font-sans` and the app body use it.

**Typography.** Pick one source of `text-*` utilities:
- **Figma text styles** (`styles.text.*`): nothing to configure. If they come in pairs per viewport (`Mobile/…`, `Desktop/…`), add `typography.viewports` (`{"mobile": null, "desktop": "<breakpoint token name>"}`) so each pair becomes one responsive utility.
- **Variables** (a group like `type/<viewport>/<style>/<size|line-height|…>`): set `typography.group`, `typography.viewports`, optional `typography.fontFamily` and `typography.scales`.
- If both define the same `text-*` name, the build fails. Keep one.

**Extras the client asks for**, e.g. a shadcn/ui bridge (`--primary`, `--card`…): a hand-written `tokens/<name>.tokens.json` whose values reference the client's tokens, registered with `"layer": "base"`.

`tokens/README.md` documents every key. Ask the user when the export leaves a choice open (which font is the main one, which breakpoint is "desktop").

## 3. Build and review
```bash
pnpm tokens:build
```
Then review the impact before anything else:
1. `git diff --stat src/styles/tokens.css` and skim `git diff src/styles/tokens.css` for removed or renamed variables.
2. For each removed CSS variable or utility, run `grep -rn "<utility-or-var>" src/` to find usages and list them for the user.
3. Repoint references in hand-written token files (e.g. a shadcn bridge) that no longer resolve. The build names the broken reference.
4. Run `pnpm ds:audit`. Unknown-class errors show components that use removed tokens.
5. **Renamed tokens:** `pnpm tokens:diff` lists *Probably renamed* pairs (same value, new name). Don't break components on the same day: add each rename to `"deprecated"` in `tokens/tokens.config.json` (old token path → new token path, e.g. `"semantic.background.brand.primary": "semantic.background.brand.default"`) and rebuild. The old CSS variable and classes keep working, and `ds:audit` warns about each use with the new class name. Switch the components over (tell the user), then remove the entries at the next sync once `ds:audit` shows no `deprecated-token` warnings. A token removed for good (no new name) can't be deprecated: fix its uses now.
6. Record the decisions taken (font choice, renames, anything odd in the data) in `design/decisions.md`.

## 4. Verify
```bash
pnpm check
```
Then run `pnpm fonts:sync` (see step 5).

## 5. Fonts
`pnpm fonts:sync` writes `src/styles/fonts.css` with `@font-face` rules for every font family the tokens use, from files in `public/fonts/<family>/`. Families it reports as missing need font files:
- **Google Fonts:** ask the user, then run `pnpm fonts:sync --google` (downloads the woff2 files into `public/fonts/`).
- **Licensed fonts:** ask the user to put the `.woff2` files in `public/fonts/<family-slug>/`, named like `Brand-SemiBoldItalic.woff2`, then run `pnpm fonts:sync`.

On the first sync, also open Storybook's *Foundations / Variables* page (`pnpm storybook`) or read `src/styles/tokens.css` to sanity-check the result.

Report to the user: which collections and modes were synced, how many tokens were added, removed or renamed, any component changes, and anything that looked wrong in the data (e.g. an "inverse" color identical to its normal color).
