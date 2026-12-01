---
name: component
description: Build or update a presentational React component from a Figma component (set). Use when the user asks to create, generate, rebuild or update a component from Figma, gives a component name from design-system.components, or pastes a Figma node link for a component.
argument-hint: "<Name> [figma-node-url]"
---

# Build a component from Figma

Follow CLAUDE.md §5 (presentational, token utilities only, WCAG 2.1 AA, no native-attribute shadowing).

## 1. Resolve the target
- `pnpm ds:components` lists planned and built components. Take the name and Figma link from the arguments, or else from `design-system.components`.
- If the link isn't in `design-system.components`, add a block there (`component_name:` / `figma_node_url:`).
- If `src/components/<Name>/` already exists, this is an **update**: read the current files and keep the public API unless the design requires a change. Call out breaking changes.

## 2. Get the design, cheapest source first
1. **Spec export, free (preferred):** `design/components/<Name>.figma.json`. If it's missing, ask the user to export it: select the component set in Figma → plugin **Design Tokens Export (DTCG)** → **Export component** → save into `design/components/`. Then run:
   ```bash
   pnpm ds:spec <Name>
   ```
   Add `--variant "Size=Lg"` to focus on part of a large set. Every bound token is already mapped to its utility (e.g. `→ bg-background-brand-default`), so use those utilities exactly. Values marked `(no token)` are hard-coded in Figma: use the closest token and list them for the user.
2. **Screenshot or Dev Mode CSS from the user:** acceptable when no spec exists. Map each value to a token yourself and say which mappings are guesses.
3. **Figma MCP, last resort:** each call uses part of about 20 a month on the Starter plan. **Ask the user before calling.** One `get_design_context` call on the set's node ID is usually enough. Never call it per variant.

## 3. Design the API
- Figma variant properties → cva `variants` with camelCase values (`Type=Outline Rounded` → `variant: "outlineRounded"`). Rename props that clash with native attributes: `type` → `variant`, `size` stays only on non-input elements.
- `State=Hover/Pressed/Focused/Disabled` variants are **not** props. They become `hover:`, `active:`, `focus-visible:` and `disabled:` classes.
- BOOLEAN props (e.g. "Icon Left") become slot props (`iconLeft?: ReactNode`). TEXT props become `children` or a named prop. INSTANCE_SWAP becomes a `ReactNode` slot.
- Pick the semantic element: `button`, `a`, `label`, `input`… Extend its `*HTMLAttributes`.
- **Interactive widget?** (checkbox, switch, radio group, select, tabs, dialog, popover, tooltip, menu, accordion…) Build it on the matching Radix primitive from `radix-ui` and extend `ComponentProps<typeof Primitive.Root>`. Copy the structure of [reference/radix-checkbox.md](reference/radix-checkbox.md): `"use client"`, Radix for behaviour and ARIA, cva + tokens for looks, states styled with `aria-*:` / `data-[state=…]:` variants, and `enabled:` in front of interactive colours so disabled stays disabled.

## 4. Write the code
- For a new component, run `pnpm ds:new <Name> --element <tag>` first, then fill in the four generated files.
- Styling: only utilities that exist for our tokens (`ds:spec` output, `src/styles/tokens.css`). Typography uses the `text-<style>` utilities (e.g. `text-label-m`). No hex values, no default palette, no arbitrary values unless no token fits.
- Accessibility: visible `focus-visible` ring, `aria-label` required for icon-only controls, `aria-hidden` on decorative icons, `disabled` forwarded natively, sufficient contrast. If the token pair looks low-contrast, say so.
- Stories: one story per meaningful variant plus an "All variants" grid. Tests: role and name, every variant applies its classes, keyboard interaction where relevant, a native attribute passthrough, `className` merge, and an axe check (`await expectNoA11yViolations(container)` from `@/test/a11y`).
- The post-edit hook runs `ds:audit` on every save. Fix what it reports right away.

## 5. Verify and report
```bash
pnpm check
```
Optionally run `pnpm storybook` and check the story visually against the spec, and look at its **Accessibility** panel (color contrast is only checked there). Report: the props API, the variant mapping table (Figma → prop value), values that had no token, and accessibility notes.
