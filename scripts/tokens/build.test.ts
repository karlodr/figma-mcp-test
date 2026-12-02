import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";

import { __unstable__loadDesignSystem } from "@tailwindcss/node";

import { ROOT, buildTokensCss, loadConfig } from "./build.js";
import type { TokensConfig } from "./tailwind-v4.js";

test("committed tokens.css matches tokens/*.tokens.json (run pnpm tokens:build)", async () => {
  const config = await loadConfig();
  const expected = await buildTokensCss(config);
  const actual = await readFile(join(ROOT, config.output), "utf8");
  assert.equal(actual, expected);
});

// --- Figma plugin contract -------------------------------------------------
// Runs figma-plugin/code.js against a mocked Plugin API and feeds its output
// through the real Style Dictionary build.

type MockVariable = {
  id: string;
  name: string;
  resolvedType: "COLOR" | "FLOAT" | "STRING" | "BOOLEAN";
  scopes: string[];
  description: string;
  variableCollectionId: string;
  valuesByMode: Record<string, unknown>;
};

type MockStyles = { text?: unknown[]; effect?: unknown[] };

function mockFigma(styles: MockStyles = {}) {
  const collections = [
    {
      id: "c1",
      name: "Primitives",
      defaultModeId: "m1",
      modes: [{ modeId: "m1", name: "Value" }],
      variableIds: ["v1", "v2", "v3"],
    },
    {
      id: "c2",
      name: "Semantic Colors",
      defaultModeId: "m2",
      modes: [
        { modeId: "m2", name: "Light" },
        { modeId: "m3", name: "Dark" },
      ],
      variableIds: ["v4", "v5"],
    },
  ];
  const variables: Record<string, MockVariable> = {
    v1: { id: "v1", name: "Brand/500", resolvedType: "COLOR", scopes: ["ALL_SCOPES"], description: "", variableCollectionId: "c1", valuesByMode: { m1: { r: 0.588, g: 0.161, b: 0.8, a: 1 } } },
    v2: { id: "v2", name: "Neutral/0", resolvedType: "COLOR", scopes: ["ALL_SCOPES"], description: "", variableCollectionId: "c1", valuesByMode: { m1: { r: 1, g: 1, b: 1, a: 1 } } },
    v3: { id: "v3", name: "Spacing/16", resolvedType: "FLOAT", scopes: ["GAP"], description: "", variableCollectionId: "c1", valuesByMode: { m1: 16 } },
    v4: { id: "v4", name: "Background/Brand/Default", resolvedType: "COLOR", scopes: ["FRAME_FILL"], description: "Primary CTA", variableCollectionId: "c2", valuesByMode: { m2: { type: "VARIABLE_ALIAS", id: "v1" }, m3: { type: "VARIABLE_ALIAS", id: "v2" } } },
    v5: { id: "v5", name: "Overlay/Scrim", resolvedType: "COLOR", scopes: ["FRAME_FILL"], description: "", variableCollectionId: "c2", valuesByMode: { m2: { r: 0, g: 0, b: 0, a: 0.5 }, m3: { r: 0, g: 0, b: 0, a: 0.8 } } },
  };

  const sent: unknown[] = [];
  const figma = {
    root: { name: "Client DS" },
    getLocalTextStylesAsync: async () => styles.text ?? [],
    getLocalEffectStylesAsync: async () => styles.effect ?? [],
    showUI: () => {},
    on: () => {},
    currentPage: { selection: [] },
    closePlugin: () => {},
    ui: {
      onmessage: undefined as undefined | ((msg: unknown) => Promise<void>),
      postMessage: (msg: unknown) => sent.push(msg),
    },
    variables: {
      getLocalVariableCollectionsAsync: async () => collections,
      getVariableCollectionByIdAsync: async (id: string) => collections.find((c) => c.id === id) ?? null,
      getVariableByIdAsync: async (id: string) => variables[id] ?? null,
    },
  };
  return { figma, sent };
}

type PluginFile = { name: string; content: string; warnings: string[] };

test("Figma plugin export builds into Tailwind CSS with modes and aliases", async () => {
  const { figma, sent } = mockFigma();
  const code = await readFile(join(ROOT, "figma-plugin/code.js"), "utf8");
  vm.runInNewContext(code, { figma, __html__: "", console });
  await figma.ui.onmessage?.({ type: "export" });

  // JSON round-trip: values created inside the vm sandbox have a different Array prototype.
  const message = JSON.parse(JSON.stringify(sent.find((m) => (m as { type: string }).type === "files"))) as { type: string; files: PluginFile[] };
  assert.equal(message.type, "files");
  assert.deepEqual(
    message.files.map((f) => f.name),
    ["primitives.tokens.json", "semantic-colors.tokens.json"],
  );
  assert.deepEqual(message.files.flatMap((f) => f.warnings), []);

  const dir = await mkdtemp(join(tmpdir(), "tokens-"));
  try {
    for (const file of message.files) await writeFile(join(dir, file.name), file.content);
    const config: TokensConfig = {
      output: "unused.css",
      collections: { primitives: { prefix: "primitive" }, "semantic-colors": {} },
      theme: { groups: { spacing: "spacing" } },
    };
    const css = await buildTokensCss(config, dir);

    assert.match(css, /Synced from Figma: Client DS/);
    assert.match(css, /--primitive-brand-500: #9629CC;/);
    assert.match(css, /--primitive-spacing-16: 16px;/);
    assert.match(css, /--background-brand-default: var\(--primitive-brand-500\);/);
    assert.match(css, /--overlay-scrim: #00000080;/);
    assert.match(css, /\[data-theme="dark"\] \{\n {2}--background-brand-default: var\(--primitive-neutral-0\);\n {2}--overlay-scrim: #000000CC;\n\}/);
    assert.match(css, /--color-background-brand-default: var\(--background-brand-default\);/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// --- Text and effect styles -------------------------------------------------

const TEXT_STYLES = [
  {
    name: "Mobile/Heading/XL", description: "",
    fontName: { family: "Montserrat", style: "Bold" }, fontSize: 28,
    lineHeight: { unit: "PIXELS", value: 36 }, letterSpacing: { unit: "PERCENT", value: -2 },
    textCase: "ORIGINAL", textDecoration: "NONE", boundVariables: {},
  },
  {
    name: "Desktop/Heading/XL", description: "",
    fontName: { family: "Montserrat", style: "Bold" }, fontSize: 40,
    lineHeight: { unit: "PIXELS", value: 48 }, letterSpacing: { unit: "PERCENT", value: -2 },
    textCase: "ORIGINAL", textDecoration: "NONE", boundVariables: {},
  },
  {
    name: "Label/Caps", description: "Overline",
    fontName: { family: "Open Sans", style: "Semi Bold Italic" }, fontSize: 12,
    lineHeight: { unit: "PERCENT", value: 150 }, letterSpacing: { unit: "PIXELS", value: 1 },
    textCase: "UPPER", textDecoration: "NONE",
    // font size bound to a variable → stays a reference
    boundVariables: { fontSize: { type: "VARIABLE_ALIAS", id: "v3" } },
  },
];

const EFFECT_STYLES = [
  {
    name: "Elevation/1", description: "",
    effects: [
      { type: "DROP_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 0.1 }, offset: { x: 0, y: 1 }, radius: 2, spread: 0 },
      { type: "DROP_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 0.06 }, offset: { x: 0, y: 4 }, radius: 8, spread: -2 },
    ],
  },
  {
    name: "Inset/Brand", description: "",
    effects: [{
      type: "INNER_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 1 }, offset: { x: 0, y: 0 }, radius: 0, spread: 2,
      boundVariables: { color: { type: "VARIABLE_ALIAS", id: "v1" } },
    }],
  },
  { name: "Glass", description: "", effects: [{ type: "BACKGROUND_BLUR", visible: true, radius: 12 }] },
];

test("plugin styles export builds text-*, shadow-* and blur-* utilities", async () => {
  const { figma, sent } = mockFigma({ text: TEXT_STYLES, effect: EFFECT_STYLES });
  const code = await readFile(join(ROOT, "figma-plugin/code.js"), "utf8");
  vm.runInNewContext(code, { figma, __html__: "", console });
  await figma.ui.onmessage?.({ type: "export" });

  const message = JSON.parse(JSON.stringify(sent.find((m) => (m as { type: string }).type === "files"))) as { files: PluginFile[] };
  const styles = message.files.find((f) => f.name === "styles.tokens.json");
  assert.ok(styles, "styles.tokens.json is exported");
  assert.deepEqual(styles.warnings, []);
  const json = JSON.parse(styles.content);
  assert.deepEqual(json.styles.text.label.caps.$value, {
    fontFamily: "Open Sans",
    fontSize: "{primitives.spacing.16}",
    fontWeight: 600,
    lineHeight: 1.5,
    letterSpacing: { value: 1, unit: "px" },
    fontStyle: "italic",
    textTransform: "uppercase",
  });

  const dir = await mkdtemp(join(tmpdir(), "tokens-"));
  try {
    for (const file of message.files) await writeFile(join(dir, file.name), file.content);
    await writeFile(join(dir, "layout.tokens.json"), JSON.stringify({
      layout: { breakpoint: { m: { $type: "dimension", $value: { value: 1024, unit: "px" } } } },
    }));
    const config: TokensConfig = {
      output: "unused.css",
      collections: { primitives: { prefix: "primitive" }, "semantic-colors": {}, layout: {}, styles: { title: "Styles" } },
      theme: { groups: { breakpoint: "breakpoint" } },
      typography: { group: "type", viewports: { mobile: null, desktop: "m" } },
    };
    const css = await buildTokensCss(config, dir);

    // :root holds the raw values; references stay var()
    assert.match(css, /--text-label-caps-font-size: var\(--primitive-spacing-16\);/);
    assert.match(css, /--text-label-caps-letter-spacing: 1px;/);
    assert.match(css, /--text-mobile-heading-xl-letter-spacing: -0.02em;/);
    assert.match(css, /--shadow-elevation-1: 0px 1px 2px 0px #0000001A, 0px 4px 8px -2px #0000000F;/);
    assert.match(css, /--shadow-inset-brand: inset 0px 0px 0px 2px var\(--primitive-brand-500\);/);
    assert.match(css, /--blur-glass: 12px;/);

    // one responsive utility for Mobile/ + Desktop/
    assert.match(css, /@utility text-heading-xl \{\n {2}font-family: var\(--text-mobile-heading-xl-font-family\);[\s\S]*?@media \(width >= 1024px\) \{\n {4}font-family: var\(--text-desktop-heading-xl-font-family\);/);
    assert.match(css, /@utility text-label-caps \{[\s\S]*?text-transform: var\(--text-label-caps-text-transform\);/);
    assert.match(css, /--shadow-elevation-1: var\(--shadow-elevation-1\);/);

    // Tailwind accepts the generated utilities
    const ds = await __unstable__loadDesignSystem(`@import "tailwindcss";\n${css}`, { base: ROOT });
    const [heading, shadow, inset, blur, backdrop] = ds.candidatesToCss([
      "text-heading-xl", "shadow-elevation-1", "shadow-inset-brand", "blur-glass", "backdrop-blur-glass",
    ]);
    assert.match(heading ?? "", /font-size: var\(--text-mobile-heading-xl-font-size\)/);
    assert.match(shadow ?? "", /--shadow-elevation-1|0px 1px 2px/);
    assert.ok(inset, "shadow-inset-brand compiles");
    assert.match(blur ?? "", /blur\(/);
    assert.match(backdrop ?? "", /blur\(/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("two typography sources for the same utility are rejected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tokens-"));
  try {
    await writeFile(join(dir, "styles.tokens.json"), JSON.stringify({
      styles: { text: { body: { $type: "typography", $value: { fontFamily: "Inter", fontSize: { value: 16, unit: "px" }, fontWeight: 400, lineHeight: 1.5, letterSpacing: { value: 0, unit: "px" } } } } },
    }));
    await writeFile(join(dir, "typography.tokens.json"), JSON.stringify({
      typography: { type: { mobile: { body: { size: { $type: "dimension", $value: { value: 16, unit: "px" } } } } } },
    }));
    const config: TokensConfig = { output: "x", typography: { group: "type", viewports: { mobile: null } } };
    await assert.rejects(buildTokensCss(config, dir), /Two typography sources define text-body/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
