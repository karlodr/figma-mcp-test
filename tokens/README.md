# Design tokens

These `*.tokens.json` files are the **source of truth** for all design tokens. They use the [DTCG format](https://www.designtokens.org/). `src/styles/tokens.css` is generated from them, so never edit the CSS by hand.

```
Figma variables ──(figma-plugin)──► tokens/*.tokens.json ──(pnpm tokens:build)──► src/styles/tokens.css
```

| Command | What it does |
|---|---|
| `pnpm tokens:build` | Regenerate `src/styles/tokens.css` |
| `pnpm tokens:check` | Fail if `tokens.css` is out of date (part of `pnpm check`) |

## Files

| File | Source |
|---|---|
| `primitives`, `semantic`, `typography`, `layout` `.tokens.json` | Seeded from the old `tokens.css`. **Replace with the Figma export** (see `figma-plugin/README.md`) |
| `styles.tokens.json` | Figma **text styles** and **effect styles**, exported by the plugin next to the variables. Not in the template; it appears after the first export |
| `shadcn.tokens.json` | Hand-maintained bridge to shadcn/ui names (`--primary`, `--card`…). Point values at semantic tokens |
| `tokens.config.json` | How tokens become CSS (see below) |

## `tokens.config.json`

| Key | Meaning |
|---|---|
| `collections.<name>.prefix` | CSS variable prefix. `primitives` + `"primitive"` → `--primitive-brand-500`. Without a prefix the collection name is dropped: `--background-brand-default` |
| `collections.<name>.layer` | Emit inside `@layer <layer> { :root {…} }` (used for the shadcn bridge) |
| `collections.<name>.modeSelector` | Selector for this collection's extra modes (default: top-level `modeSelector`) |
| `modeSelector` | Selector for non-default modes, e.g. `[data-theme="{mode}"]` → `[data-theme="dark"]` |
| `theme.groups` | Token group → Tailwind namespace (`spacing` → `--spacing-*` → `p-16`). Colors are always mapped to `--color-*` |
| `theme.aliases` | Extra `@theme` keys, e.g. `--font-sans` |
| `typography.group` | Group holding type styles as `<viewport>/<style…>/<size\|line-height\|letter-spacing\|weight>` |
| `typography.viewports` | Viewport → breakpoint token. `null` is the mobile-first base |
| `typography.scales` | Also emit `--text-N`, `--leading-N`, `--tracking-N` from the type values |

## What gets generated

1. `:root`: every token. Aliases stay as `var(--…)` chains.
2. `[data-theme="…"]`: overrides for non-default Figma modes (dark, brand B…).
3. `@layer base`: the shadcn bridge.
4. `@theme inline`: Tailwind utilities (`bg-background-brand-default`, `p-16`, `rounded-md`, `font-primary`, `m:` …). Breakpoints are fixed values because `@media` can't read variables.
5. `@utility text-*`: one class per type style (`text-heading-xl`), switching to desktop values at the configured breakpoint.

## Text and effect styles (`styles.tokens.json`)

| Figma | Token | CSS |
|---|---|---|
| Text style `Label/Caps` | `styles.text.label.caps` (`$type: typography`) | `--text-label-caps-font-size` … and `@utility text-label-caps` |
| Text styles `Mobile/Heading/XL` + `Desktop/Heading/XL` | one token per viewport | one responsive `text-heading-xl` (viewport names come from `typography.viewports`) |
| Effect style with drop or inner shadows | `styles.shadow.<name>` (`$type: shadow`) | `--shadow-<name>` → `shadow-<name>` |
| Effect style with a layer or background blur | `styles.blur.<name>` | `--blur-<name>` → `blur-<name>`, `backdrop-blur-<name>` |

- Values bound to variables stay `var()` references, so modes still apply.
- Line height in % becomes a unitless multiplier; letter spacing in % becomes `em`.
- If variable-based type groups and text styles both define the same `text-*` name, the build fails. Keep one source.

To use a mode, set the attribute on any element: `<html data-theme="dark">`.
