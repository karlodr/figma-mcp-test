---
name: handoff
description: Prepare the design system for a demo, review or hand-off to the client or developers. Use when the user asks to "prepare a demo", "hand off", "share with the client", "write a summary", "what did we build", "release notes" or "changelog".
---

# Hand-off

## 1. Make sure it's healthy
```bash
pnpm check
```
Stop and report (or `/doctor`) if it fails. A hand-off with failing checks isn't one.

## 2. Collect the facts
```bash
pnpm ds:status
```
```bash
pnpm ds:status --markdown
```
The second prints the component inventory table. Also read:
- `tokens/tokens.config.json` and the `tokens/` file list: collections and modes
- `git log --oneline` since the last hand-off (ask, or since the last tag): what changed
- `design/decisions.md`: decisions worth telling the client, and open questions
- `pnpm ds:figma-report`: what the designer still needs to fix in Figma

## 3. Build the demo
```bash
pnpm build-storybook
```
It writes a static site to `storybook-static/` (git-ignored). The user can open `storybook-static/index.html`, zip the folder, or host it anywhere static (Netlify, Vercel, GitHub Pages, an S3 bucket). Don't upload or publish it without the user asking.

To show it now, start Storybook (`pnpm storybook`, or the `storybook` entry in `.claude/launch.json` in the preview pane) and open *Foundations / Variables* and the components.

## 4. Write the summary
Write `HANDOFF.md` at the project root (ask before overwriting an existing one) with:
1. **Client and Figma file** (from `package.json` → `designSystem`).
2. **Tokens:** collections, modes (e.g. light/dark), fonts, and how to use them (`bg-…`, `text-…` utilities; `data-theme` for modes).
3. **Components:** the inventory table from `ds:status --markdown`, plus each component's main props (read the `*.component.tsx` props type).
4. **Quality:** `pnpm check` passes; WCAG 2.1 AA practices; visual check results; known gaps and open design questions. Link each component's usage docs page in Storybook. Mention deprecated token names still in use, if any.
5. **How to run it:** `pnpm install`, `pnpm storybook`, `pnpm dev`.
6. **What changed since last time,** in plain language, when there was a previous hand-off.

Keep it readable for a non-developer client: no file paths in the opening section.

## 5. Report
Say where the Storybook build and `HANDOFF.md` are, and what's still open. Offer to save the designer report too (`pnpm ds:figma-report --out design/figma-report.md`). Offer to commit `HANDOFF.md`; don't push or publish unless asked.
