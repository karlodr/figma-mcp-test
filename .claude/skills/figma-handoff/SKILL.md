---
name: figma-handoff
description: Guide the Figma side of the workflow and pick up the plugin's exports. Use when the user asks how to install or use the Figma plugin, how to export variables, styles or components, says "I exported", "the files are in Downloads", "Figma changed", or asks what a Figma change would break.
argument-hint: "[install | tokens | component <Name> | pickup | preview]"
---

# Figma hand-off

The Figma account is on the Starter plan: everything goes through the private plugin in `figma-plugin/`, which needs no API and spends no MCP calls. Never call Figma MCP here.

Pick the part that matches the user's message.

## Install the plugin (once per machine)
Tell the user:
1. Open the **Figma desktop app** (the browser version can't import development plugins).
2. Menu → **Plugins → Development → Import plugin from manifest…**
3. Choose `figma-plugin/manifest.json` from this project folder (give the full path: run `pwd` to get it).

It then appears under **Plugins → Development → Design Tokens Export (DTCG)**.

## Export tokens (variables and styles)
1. Open the client's design-system file in Figma.
2. **Plugins → Development → Design Tokens Export (DTCG)** → **Export variables**.
3. Click **Download all**. One `<collection>.tokens.json` per variable collection, plus `styles.tokens.json` for text and effect styles.
4. Say *exported* when done.

## Export a component
1. Select the component set on the canvas (or an instance of it, or a frame around a family of sets).
2. In the plugin, check the name (it must match the name in `design-system.components`) and click **Export component**.
3. Download both files: `<Name>.figma.json` (the spec) and `<Name>.figma.png` (the image for the visual check).
Several components can be exported one after another before picking them up.

## Pick up the files
```bash
pnpm figma:inbox
```
It lists plugin exports in `~/Downloads` from the last 72 hours, with where each goes and whether it's new, changed or already there. `--dir <folder>` for another folder, `--hours 168` to look further back. Then:
- **Token files:** preview the impact before copying (next section), then copy and sync.
- **Component files:** copy them, then `/component <Name>` for each.
```bash
pnpm figma:inbox --apply
```
It copies (the originals stay in Downloads). Files marked ✗ aren't valid exports: ask the user to export again.

## Preview what a Figma change would do
Before copying new token files in:
```bash
pnpm tokens:diff ~/Downloads/<file>.tokens.json [more files…]
```
It builds the tokens as they would be and reports CSS variables and text utilities added, removed or changed, collections that still need registering, and **component classes that would stop working**. Removed or renamed tokens used by components are the thing to raise with the user: either rename in code after syncing, or ask the designer whether the rename was intended.

After a sync, `pnpm tokens:diff` with no files compares against the last commit.

Then continue with `/sync-tokens` (it copies, registers collections, rebuilds and reviews).

## Report for the designer
```bash
pnpm ds:figma-report
```
Lists what to fix in the Figma file: colors, spacing, radius and stroke widths not bound to variables, text without a text style, export warnings, planned components not exported yet, and open questions from `design/decisions.md`. Save it with `--out design/figma-report.md` to share it. Suggest it after exporting several components, or whenever `ds:spec` shows many `(no token)` values.

## Report
Say what was picked up, what changed, what breaks (if anything), and the next step (`/sync-tokens` or `/component <Name>`).
