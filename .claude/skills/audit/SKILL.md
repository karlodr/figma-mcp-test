---
name: audit
description: Audit the design system for token drift, invalid classes, missing files, accessibility gaps and Figma coverage. Use when the user asks for an audit, health check, review of components, or "what's left to build".
argument-hint: "[ComponentName …]"
---

# Design system audit

Run the deterministic checks first, then review what scripts can't judge.

## 1. Automated
```bash
pnpm ds:components
```
```bash
pnpm ds:audit $ARGUMENTS
```
```bash
pnpm check
```
- `ds:components` shows which components are planned in `design-system.components`, which are built, and which have a Figma spec.
- `ds:audit` reports: unknown classes, raw hex, default Tailwind palette, arbitrary values, inline styles, shadowed native attributes, missing files and barrel exports, test files without an axe check, components without usage docs (`<Name>.mdx`), and classes using deprecated tokens (with the new class to use).
- `pnpm ds:built --check` lists built components whose Figma spec changed since they were built.
- `pnpm ds:figma-report` lists what the designer should fix in Figma.

## 2. Manual review (per component, or the ones named in the arguments)
Read `<Name>.component.tsx`, `.stories.tsx` and `.test.tsx` and check:
- **Accessibility (WCAG 2.1 AA):** interactive widgets built on a Radix primitive rather than hand-rolled, semantic element, keyboard reachable, visible `focus-visible` style, accessible name for icon-only controls, `aria-*` used correctly, disabled state uses the native attribute, color pairs with enough contrast (estimate from the token hex values in `src/styles/tokens.css`).
- **Design fidelity:** if `design/components/<Name>.figma.json` exists, compare it with `pnpm ds:spec <Name>`: every Figma variant has a prop value, and tokens match.
- **API hygiene:** props are presentational only (no fetching, routing or global state), names are consistent across components (`variant`, `size`, `iconLeft`…), and `className` is merged with `cn()`.
- **Tests and stories:** every variant is covered, there is at least one interaction test for interactive components, and there's an "All variants" story.

## 3. Report
Group findings as **Must fix** (audit errors, a11y failures), **Should fix** (warnings, missing coverage), and **Next to build** (TODO entries from `ds:components`). Give file:line for each finding. Don't change code unless the user asks. Offer to fix the "Must fix" items.
