import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  classifyCollection,
  generateTokensCss,
  mapMcpVariableDefsToTokens,
  toCssVarName,
  toThemeEntry,
} from "./map-tokens.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

test("classifyCollection maps standard design-system collection names", () => {
  assert.equal(classifyCollection("Primitive: Color"), "primitive-color");
  assert.equal(classifyCollection("Primitive: Type"), "primitive-type");
  assert.equal(classifyCollection("Semantic: Color"), "semantic-color");
  assert.equal(classifyCollection("Semantic: Type"), "semantic-type");
  assert.equal(classifyCollection("Spacing"), "spacing");
  assert.equal(classifyCollection("Border"), "border");
  assert.equal(classifyCollection("Breakpoints"), "breakpoints");
  assert.equal(classifyCollection("Grid"), "grid");
});

test("toCssVarName maps all collection kinds", () => {
  assert.equal(toCssVarName("Green/500", "Primitive: Color"), "--primitive-green-500");
  assert.equal(
    toCssVarName("Font family/Primary", "Primitive: Type"),
    "--font-family-primary",
  );
  assert.equal(
    toCssVarName("Content/Primary", "Semantic: Color"),
    "--content-primary",
  );
  assert.equal(
    toCssVarName("Body/Medium/Size", "Semantic: Type"),
    "--type-body-medium-size",
  );
  assert.equal(toCssVarName("4", "Spacing"), "--spacing-4");
  assert.equal(toCssVarName("Radius/sm", "Border"), "--radius-sm");
  assert.equal(toCssVarName("Width/thin", "Border"), "--border-width-thin");
  assert.equal(toCssVarName("md", "Breakpoints"), "--breakpoint-md");
  assert.equal(toCssVarName("Gutter", "Grid"), "--grid-gutter");
});

test("mapMcpVariableDefsToTokens covers all 8 collections", async () => {
  const fixturePath = join(__dirname, "fixtures/design-system-variables.fixture.json");
  const defs = JSON.parse(await readFile(fixturePath, "utf8")) as Record<
    string,
    string | number
  >;

  const tokens = mapMcpVariableDefsToTokens(defs);
  const kinds = new Set(tokens.map((token) => token.collectionKind));

  assert.equal(tokens.length, Object.keys(defs).length);
  assert.ok(kinds.has("primitive-color"));
  assert.ok(kinds.has("primitive-type"));
  assert.ok(kinds.has("semantic-color"));
  assert.ok(kinds.has("semantic-type"));
  assert.ok(kinds.has("spacing"));
  assert.ok(kinds.has("border"));
  assert.ok(kinds.has("breakpoints"));
  assert.ok(kinds.has("grid"));
});

test("toThemeEntry maps Tailwind v4 namespaces", () => {
  const tokens = mapMcpVariableDefsToTokens({
    "Primitive: Color/Green/500": "#4EA32D",
    "Semantic: Color/Content/Primary": "#1A1A1A",
    "Semantic: Type/Body/Medium/Size": 16,
    "Spacing/8": 8,
    "Border/Radius/sm": 4,
    "Border/Width/thin": 1,
    "Breakpoints/md": 768,
    "Grid/Gutter": 24,
  });

  const theme = new Map(
    tokens
      .map((token) => toThemeEntry(token))
      .filter(Boolean)
      .map((entry) => [entry!.themeKey, entry!.themeValue]),
  );

  assert.equal(theme.get("--color-brand-500"), "var(--primitive-green-500)");
  assert.equal(theme.get("--color-content-primary"), "var(--content-primary)");
  assert.equal(theme.has("--text-body-medium"), false);
  assert.equal(theme.get("--spacing-8"), "var(--spacing-8)");
  assert.equal(theme.get("--radius-sm"), "var(--radius-sm)");
  assert.equal(theme.get("--border-width-thin"), "var(--border-width-thin)");
  assert.equal(theme.has("--color-border-width-thin"), false);
  assert.equal(theme.get("--breakpoint-md"), "var(--breakpoint-md)");
  assert.equal(theme.get("--grid-gutter"), "var(--grid-gutter)");
});

test("generateTokensCss includes layout and typography sections", async () => {
  const fixturePath = join(__dirname, "fixtures/design-system-variables.fixture.json");
  const defs = JSON.parse(await readFile(fixturePath, "utf8")) as Record<
    string,
    string | number
  >;

  const css = generateTokensCss(mapMcpVariableDefsToTokens(defs), {
    fileKey: "ABC123xyz",
    fileName: "My Design System",
  });

  assert.match(css, /@import "tailwindcss";/);
  assert.match(css, /\/\* Primitive: Color \*\//);
  assert.match(css, /\/\* Primitive: Type \*\//);
  assert.match(css, /\/\* Semantic: Type/);
  assert.match(css, /\/\* Spacing \*\//);
  assert.match(css, /\/\* Border \*\//);
  assert.match(css, /\/\* Breakpoints \*\//);
  assert.match(css, /\/\* Grid \*\//);
  assert.match(css, /@layer base \{/);
  assert.match(css, /\/\* Shadcn UI default tokens, replace when design is ready \*\//);
  assert.match(css, /--background: #FFFFFF;/);
  assert.match(css, /@theme \{/);
  assert.match(css, /--color-background: var\(--background\);/);
  assert.match(css, /--font-sans: var\(--font-family-primary\);/);
  assert.match(css, /--text-16: 16px;/);
  assert.match(css, /--leading-24: 24px;/);
  assert.match(css, /--spacing-4: var\(--spacing-4\);/);
  assert.match(css, /--radius-sm: var\(--radius-sm\);/);
  assert.match(css, /--breakpoint-md: var\(--breakpoint-md\);/);
  assert.match(css, /@utility text-body \{/);
  assert.match(css, /@apply font-sans text-16 leading-24;/);
  assert.doesNotMatch(css, /--text-body-medium: var\(--type-body-medium-size\);/);
});

test("typography utilities omit weight-specific names and classes", () => {
  const css = generateTokensCss(mapMcpVariableDefsToTokens({
    "Semantic: Type/Mobile/Heading/2XL/Semibold/Size": 28,
    "Semantic: Type/Mobile/Heading/2XL/Semibold/Line height": 36,
    "Semantic: Type/Mobile/Heading/2XL/Semibold/Letter spacing": -1,
    "Semantic: Type/Mobile/Heading/2XL/Semibold/Weight": 600,
    "Semantic: Type/Desktop/Heading/2XL/Semibold/Size": 40,
    "Semantic: Type/Desktop/Heading/2XL/Semibold/Line height": 48,
    "Semantic: Type/Desktop/Heading/2XL/Semibold/Letter spacing": -1,
    "Semantic: Type/Desktop/Heading/2XL/Semibold/Weight": 600,
  }));

  assert.match(css, /@utility text-heading-2xl \{/);
  assert.match(css, /@apply font-sans text-28 leading-36 -tracking-1 lg:text-40 lg:leading-48 lg:-tracking-1;/);
  assert.doesNotMatch(css, /text-heading-2xl-semibold/);
  assert.doesNotMatch(css, /font-semibold/);
});

test("line-height tokens use px units not unitless multipliers", () => {
  const tokens = mapMcpVariableDefsToTokens({
    "Semantic: Type/Body/Medium/Line height": 24,
    "Semantic: Type/Heading/H1/Line height": 40,
  });

  const bodyLeading = tokens.find((token) =>
    token.cssVar.includes("body-medium-line-height"),
  );
  const headingLeading = tokens.find((token) =>
    token.cssVar.includes("heading-h1-line-height"),
  );

  assert.equal(bodyLeading?.value, "24px");
  assert.equal(headingLeading?.value, "40px");
});
