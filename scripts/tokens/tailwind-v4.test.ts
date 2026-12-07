import assert from "node:assert/strict";
import { test } from "node:test";

import { cssVarName, formatValue, renderTailwindV4, type FlatToken, type TokensConfig } from "./tailwind-v4.js";

const config: TokensConfig = {
  output: "out.css",
  collections: {
    primitives: { title: "Primitive", prefix: "primitive" },
    semantic: { title: "Semantic" },
    layout: { title: "Layout" },
    typography: { title: "Typography" },
    shadcn: { title: "shadcn", layer: "base" },
  },
  modeSelector: '[data-theme="{mode}"]',
  theme: {
    groups: { spacing: "spacing", breakpoint: "breakpoint", "font-family": "font" },
    aliases: { "--font-sans": "font-family-primary" },
  },
  typography: {
    group: "type",
    fontFamily: "font-family-primary",
    viewports: { mobile: null, desktop: "m" },
    scales: true,
  },
};

const px = (value: number) => ({ value, unit: "px" });

function token(path: string, type: string, value: unknown, original: unknown = value, modes?: FlatToken["modes"]): FlatToken {
  return { path: path.split("."), type, value, original, modes };
}

const tokens: FlatToken[] = [
  token("primitives.brand.500", "color", "#9629CC"),
  token("primitives.neutral.0", "color", "#FFFFFF"),
  token("semantic.background.brand.default", "color", "#9629CC", "{primitives.brand.500}", {
    dark: "{primitives.neutral.0}",
  }),
  token("layout.spacing.16", "dimension", px(16)),
  token("layout.breakpoint.m", "dimension", px(1024)),
  token("typography.font-family.primary", "fontFamily", ["Open Sans", "sans-serif"]),
  token("typography.type.mobile.heading.xl.semibold.size", "dimension", px(20)),
  token("typography.type.mobile.heading.xl.semibold.weight", "fontWeight", 600),
  token("typography.type.desktop.heading.xl.semibold.size", "dimension", px(28)),
  token("typography.type.mobile.text.m.regular.size", "dimension", px(14)),
  token("typography.type.mobile.text.m.bold.size", "dimension", px(14)),
  token("shadcn.primary", "color", "#9629CC", "{semantic.background.brand.default}"),
];

const css = renderTailwindV4(tokens, config);

test("cssVarName applies the collection prefix and drops the collection otherwise", () => {
  assert.equal(cssVarName(["primitives", "brand", "500"], config), "--primitive-brand-500");
  assert.equal(cssVarName(["semantic", "Background", "Brand Default"], config), "--background-brand-default");
});

test("formatValue handles DTCG dimension, color objects and font stacks", () => {
  assert.equal(formatValue(px(16)), "16px");
  assert.equal(formatValue({ colorSpace: "srgb", components: [1, 0, 0], hex: "#ff0000", alpha: 0.5 }), "#FF000080");
  assert.equal(formatValue(["Open Sans", "sans-serif"]), '"Open Sans", sans-serif');
});

test("aliases become var() references in :root", () => {
  assert.match(css, /:root \{[\s\S]*--background-brand-default: var\(--primitive-brand-500\);/);
  assert.match(css, /\/\* Semantic: background \/ brand \*\//);
});

test("non-default modes become selector overrides", () => {
  assert.match(css, /\[data-theme="dark"\] \{\n {2}--background-brand-default: var\(--primitive-neutral-0\);\n\}/);
});

test("layered collections are emitted inside @layer", () => {
  assert.match(css, /@layer base \{\n {2}:root \{[\s\S]*--primary: var\(--background-brand-default\);/);
});

test("@theme inline maps namespaces, keeps breakpoints literal and adds scales", () => {
  const theme = css.match(/@theme inline \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(theme, /--color-brand-500: var\(--primitive-brand-500\);/);
  assert.match(theme, /--color-primary: var\(--primary\);/);
  assert.match(theme, /--spacing-16: var\(--spacing-16\);/);
  assert.match(theme, /--breakpoint-m: 1024px;/);
  assert.match(theme, /--font-primary: var\(--font-family-primary\);/);
  assert.match(theme, /--font-sans: var\(--font-family-primary\);/);
  assert.match(theme, /--text-20: 20px;/);
  assert.doesNotMatch(theme, /--color-type|var\(--breakpoint/);
});

test("typography utilities are mobile-first with a desktop media query", () => {
  assert.match(
    css,
    /@utility text-heading-xl \{\n {2}font-family: var\(--font-family-primary\);\n {2}font-size: var\(--type-mobile-heading-xl-semibold-size\);\n {2}font-weight: var\(--type-mobile-heading-xl-semibold-weight\);\n\n {2}@media \(width >= 1024px\) \{\n {4}font-size: var\(--type-desktop-heading-xl-semibold-size\);\n {2}\}\n\}/,
  );
  // Two weights of text-m keep the weight in the name.
  assert.match(css, /@utility text-text-m-regular \{/);
  assert.match(css, /@utility text-text-m-bold \{/);
});

test("rejects tokens that collide on the same CSS variable", () => {
  assert.throws(
    () =>
      renderTailwindV4(
        [token("a.brand.500", "color", "#000"), token("b.brand.500", "color", "#fff")],
        { output: "x" },
      ),
    /both map to --brand-500/,
  );
});

test("rejects unknown references", () => {
  assert.throws(
    () => renderTailwindV4([token("a.x", "color", "#000", "{a.missing}")], { output: "x" }),
    /Unknown token reference \{a\.missing\}/,
  );
});

test("an empty token set renders a stub that says how to sync", () => {
  const css = renderTailwindV4([], { output: "out.css", collections: {} });
  assert.match(css, /No tokens yet/);
  assert.doesNotMatch(css, /@theme|:root/);
});

test("deprecated tokens stay as aliases of the new token, in :root and @theme", () => {
  const css = renderTailwindV4(tokens, {
    ...config,
    deprecated: { "semantic.background.brand.primary": "semantic.background.brand.default" },
  });
  assert.match(css, /--background-brand-primary: var\(--background-brand-default\); \/\* deprecated: use --background-brand-default \*\//);
  assert.match(css, /--color-background-brand-primary: var\(--background-brand-primary\);/);
  // the alias follows the new token's modes through var()
  assert.doesNotMatch(css, /\[data-theme="dark"\][^}]*--background-brand-primary/);
});

test("deprecated entries must point at an existing token and replace a removed one", () => {
  assert.throws(
    () => renderTailwindV4(tokens, { ...config, deprecated: { "semantic.old": "semantic.missing" } }),
    /points at unknown token semantic\.missing/,
  );
  assert.throws(
    () => renderTailwindV4(tokens, { ...config, deprecated: { "semantic.background.brand.default": "primitives.brand.500" } }),
    /still exists/,
  );
});
