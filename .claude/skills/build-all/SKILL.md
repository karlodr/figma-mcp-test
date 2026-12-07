---
name: build-all
description: Build every planned component that is still missing, one after another. Use when the user asks to "build everything", "build all components", "do the rest", "build the remaining ones" or works through design-system.components in bulk.
argument-hint: "[Name …] (default: every planned component with a spec and no code)"
---

# Build all remaining components

## 1. Make the list
```bash
pnpm ds:status --json
```
From `facts.components`:
- **Ready:** `inManifest` and `spec` and not `built`.
- **Blocked:** planned, not built, no spec. These need a Figma export first (`/figma-handoff`).

With arguments, build only the named components. Show the user both lists and the order before starting. Build simple, widely reused pieces first (Icon, Button, Badge) so later components can use them, then composites (Card, Dialog).

If more than about five are ready, confirm before starting: each one takes a while.

## 2. Build each, one at a time
For each ready component, follow `/component <Name>` completely, including the visual check and `pnpm check`. Don't start the next one until the current one passes `pnpm ds:audit <Name>` and its tests.

- If one gets stuck (a design question, a missing token, a Figma value that needs a decision), add it to `design/decisions.md` with `**Status:** open`, leave the component unfinished, and move on. Don't make up design decisions to keep going.
- Read `design/decisions.md` before starting: answers given for one component (e.g. how hover colors without tokens are handled) usually apply to the next.
- Reuse components already built (e.g. a Dialog uses Button) instead of restyling.
- Keep the APIs consistent across components (`variant`, `size`, `iconLeft`…).

## 3. Report
A table: component, result (built / stuck / blocked), the visual check result, open questions. Then:
```bash
pnpm ds:status
```
and offer the next step it gives. If there are open questions or hard-coded Figma values, offer `pnpm ds:figma-report` for the designer. Don't commit unless the user asks.
