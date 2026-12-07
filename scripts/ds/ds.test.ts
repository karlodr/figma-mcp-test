import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";

import { fixtureConfig, fixtureTokensCss } from "../test/fixtures.js";
import { auditClasses, designSystemFromTokens, extractClassUses } from "./audit.js";
import { addToBarrel, scaffoldFiles } from "./new-component.js";
import { TokenResolver, renderSpec, type ComponentSpec } from "./spec.js";

const ROOT = join(import.meta.dirname, "../..");

// --- ds:audit ----------------------------------------------------------------

test("extractClassUses reads cva/cn/className and skips variant names", () => {
  const code = `
    const v = cva("inline-flex p-16", {
      variants: { tone: { brand: "bg-background-brand-default", mono: ["text-content-default-default"] } },
      compoundVariants: [{ tone: "brand", size: "lg", class: "rounded-md" }],
      defaultVariants: { tone: "brand" },
    });
    export const X = ({ on }: { on: boolean }) => (
      <div className={cn("gap-8", on && "opacity-50", on ? "block" : "hidden")}>
        <span className="sr-only" />
      </div>
    );`;
  const values = extractClassUses(code).map((u) => u.value);
  assert.deepEqual(values.sort(), [
    "bg-background-brand-default", "block", "gap-8", "hidden", "inline-flex p-16",
    "opacity-50", "rounded-md", "sr-only", "text-content-default-default",
  ]);
});

test("auditClasses flags unknown classes, raw colors, default palette and arbitrary values", async () => {
  const code = `const v = cva("bg-background-brand-default bg-neutral-900 hover:bg-backgrond-brand-default bg-[#ff0000] bg-red-500 w-[13px] group", {});`;
  const system = await designSystemFromTokens(await fixtureTokensCss());
  const findings = await auditClasses("X", "X.component.tsx", code, system);
  const byRule = Object.fromEntries(findings.map((f) => [f.message.match(/"([^"]+)"/)?.[1], f.rule]));
  assert.deepEqual(byRule, {
    "hover:bg-backgrond-brand-default": "unknown-class",
    "bg-[#ff0000]": "no-raw-color",
    "bg-red-500": "default-palette",
    "w-[13px]": "arbitrary-value",
  });
});

// --- ds:new ------------------------------------------------------------------

test("scaffoldFiles creates the component files, usage docs and a native-safe button", async () => {
  const files = scaffoldFiles("IconButton", "button");
  assert.deepEqual(files.map((f) => f.path), [
    "src/components/IconButton/IconButton.component.tsx",
    "src/components/IconButton/IconButton.stories.tsx",
    "src/components/IconButton/IconButton.test.tsx",
    "src/components/IconButton/IconButton.mdx",
    "src/components/IconButton/index.ts",
  ]);
  const docs = files[3]!.content;
  assert.match(docs, /<Meta of=\{Stories\} \/>/);
  assert.match(docs, /## Do and don't/);
  const component = files[0]!.content;
  assert.match(component, /type = "button"/);
  assert.match(component, /ButtonHTMLAttributes<HTMLButtonElement>/);
  assert.deepEqual(await auditClasses("IconButton", "x.tsx", component), []);
  assert.throws(() => scaffoldFiles("icon-button"), /PascalCase/);
});

test("addToBarrel adds a sorted export once", () => {
  const barrel = `// Barrel\nexport { Button } from "./Button";\nexport * from "./Tag";\n`;
  const next = addToBarrel(barrel, "Badge");
  assert.equal(next, `// Barrel\nexport * from "./Badge";\nexport { Button } from "./Button";\nexport * from "./Tag";\n`);
  assert.equal(addToBarrel(`// Barrel\nexport {};\n`, "Badge"), `// Barrel\nexport * from "./Badge";\n`);
  assert.equal(addToBarrel(next, "Badge"), next);
});

// --- Figma plugin: component spec export → ds:spec --------------------------

function mockFigma() {
  const collections: Record<string, { id: string; name: string }> = {
    c1: { id: "c1", name: "Semantic" },
    c2: { id: "c2", name: "Layout" },
    c3: { id: "c3", name: "Typography" },
  };
  const variables: Record<string, { id: string; name: string; variableCollectionId: string }> = {
    bg: { id: "bg", name: "background/brand/default", variableCollectionId: "c1" },
    fg: { id: "fg", name: "content/default/default", variableCollectionId: "c1" },
    gap: { id: "gap", name: "spacing/8", variableCollectionId: "c2" },
    pad: { id: "pad", name: "spacing/16", variableCollectionId: "c2" },
    radius: { id: "radius", name: "radius/md", variableCollectionId: "c2" },
    size: { id: "size", name: "type/mobile/label/l/semibold/size", variableCollectionId: "c3" },
  };
  const alias = (id: string) => ({ type: "VARIABLE_ALIAS", id });
  const solid = (r: number, g: number, b: number, id?: string) => ({
    type: "SOLID", visible: true, opacity: 1, color: { r, g, b }, boundVariables: id ? { color: alias(id) } : {},
  });

  const icon = { name: "Arrow", parent: { type: "COMPONENT_SET", name: "Icon" } };
  const variant = (size: string, padding: number, y: number) => ({
    type: "COMPONENT", id: `v-${size}`, name: `Type=Brand, Size=${size}`, visible: true,
    absoluteBoundingBox: { x: 1020, y: 2000 + y, width: 120, height: 48 },
    variantProperties: { Type: "Brand", Size: size },
    width: 120, height: 48, layoutMode: "HORIZONTAL", itemSpacing: 8, paddingTop: 12, paddingBottom: 12,
    paddingLeft: padding, paddingRight: padding, primaryAxisAlignItems: "CENTER", counterAxisAlignItems: "CENTER",
    layoutSizingHorizontal: "HUG", layoutSizingVertical: "FIXED", cornerRadius: 8, opacity: 1,
    fills: [solid(0.588, 0.161, 0.8, "bg")], strokes: [],
    boundVariables: { itemSpacing: alias("gap"), paddingLeft: alias("pad"), paddingRight: alias("pad"), topLeftRadius: alias("radius") },
    children: [
      {
        type: "TEXT", name: "Label", visible: true, width: 60, height: 24, characters: "Button", opacity: 1,
        textStyleId: "S:label", fontName: { family: "Montserrat", style: "SemiBold" }, fontWeight: 600, fontSize: 16,
        lineHeight: { unit: "PIXELS", value: 24 }, letterSpacing: { unit: "PIXELS", value: 0 },
        fills: [solid(1, 1, 1, "fg")], boundVariables: { fontSize: [alias("size")] },
      },
      { type: "INSTANCE", name: "Icon Right", visible: false, width: 16, height: 16, opacity: 1, getMainComponentAsync: async () => icon },
    ],
  });
  const set = {
    type: "COMPONENT_SET", id: "1:2", name: "Button",
    description: "Use for the main action.", descriptionMarkdown: "Use for the **main** action.\n\nDon't use for links.",
    documentationLinks: [{ uri: "https://example.com/button" }],
    componentPropertyDefinitions: {
      Type: { type: "VARIANT", defaultValue: "Brand", variantOptions: ["Brand"] },
      Size: { type: "VARIANT", defaultValue: "Lg", variantOptions: ["Md", "Lg"] },
      "Icon Right#12:0": { type: "BOOLEAN", defaultValue: false },
    },
    children: [variant("Md", 12, 20), variant("Lg", 16, 88)],
    absoluteBoundingBox: { x: 1000, y: 2000, width: 160, height: 156 },
    absoluteRenderBounds: { x: 1000, y: 2000, width: 160, height: 156 },
    exportAsync: async (settings: { format: string; constraint: { value: number } }) =>
      new Uint8Array([settings.format === "PNG" ? 137 : 0, settings.constraint.value]),
  };

  const sent: unknown[] = [];
  const figma = {
    root: { name: "Client DS" },
    fileKey: "ABC123",
    currentPage: { selection: [set] },
    showUI: () => {},
    on: () => {},
    closePlugin: () => {},
    getStyleByIdAsync: async (id: string) => (id === "S:label" ? { name: "Label/L" } : null),
    ui: { onmessage: undefined as undefined | ((m: unknown) => Promise<void>), postMessage: (m: unknown) => sent.push(m) },
    variables: {
      getLocalVariableCollectionsAsync: async () => [],
      getVariableCollectionByIdAsync: async (id: string) => collections[id] ?? null,
      getVariableByIdAsync: async (id: string) => variables[id] ?? null,
    },
  };
  return { figma, sent };
}

test("plugin component export resolves to token utilities in ds:spec", async () => {
  const { figma, sent } = mockFigma();
  const code = await readFile(join(ROOT, "figma-plugin/code.js"), "utf8");
  vm.runInNewContext(code, { figma, __html__: "", console });
  await figma.ui.onmessage?.({ type: "export-component", name: "" });

  const message = JSON.parse(JSON.stringify(sent.find((m) => (m as { type: string }).type === "component"))) as {
    file: { name: string; content: string; warnings: string[] };
  };
  assert.equal(message.file.name, "Button.figma.json");
  assert.deepEqual(message.file.warnings, []);

  const spec = JSON.parse(message.file.content) as ComponentSpec;
  assert.equal(spec.url, "https://www.figma.com/design/ABC123/?node-id=1-2");
  assert.deepEqual(spec.image, { file: "Button.figma.png", scale: 2, width: 160, height: 156 });
  assert.deepEqual(spec.sets[0]!.variants.map((v) => v.bounds), [
    { x: 20, y: 20, width: 120, height: 48 },
    { x: 20, y: 88, width: 120, height: 48 },
  ]);
  const image = (message.file as unknown as { image: { name: string; bytes: Record<string, number> } }).image;
  assert.equal(image.name, "Button.figma.png");
  assert.deepEqual(Object.values(image.bytes), [137, 2]);
  assert.deepEqual(Object.keys(spec.sets[0]!.properties), ["Type", "Size", "Icon Right"]);
  assert.equal(spec.sets[0]!.description, "Use for the **main** action.\n\nDon't use for links.");
  assert.deepEqual(spec.sets[0]!.links, ["https://example.com/button"]);

  const summary = renderSpec(spec, new TokenResolver(await fixtureConfig(), await fixtureTokensCss()), "Size=Lg");
  assert.match(summary, /Variants: 1 of 2 matching Size=Lg/);
  assert.match(summary, /Description:\n {2}Use for the \*\*main\*\* action\./);
  assert.match(summary, /background: #9629CC \{semantic\.background\.brand\.default\} → bg-background-brand-default/);
  assert.match(summary, /gap: 8px \{layout\.spacing\.8\} → gap-8/);
  assert.match(summary, /padding-x: 16px \{layout\.spacing\.16\} → px-16/);
  assert.match(summary, /padding-y: 12px \(no token\)/);
  assert.match(summary, /radius: 8px \{layout\.radius\.md\} → rounded-md/);
  assert.match(summary, /color: #FFFFFF \{semantic\.content\.default\.default\} → text-content-default-default/);
  assert.match(summary, /type: → text-label-l {2}style "Label\/L"/);
  assert.match(summary, /\[INSTANCE\] Icon Right {2}\(hidden\) {2}→ Icon \/ Arrow/);
});

test("auditClasses warns about deprecated tokens and suggests the new class", async () => {
  const { deprecatedVars, designSystemFromTokens, replacementClass } = await import("./audit.js");
  const base = await fixtureTokensCss();
  const css = base.replace(
    /^}$/m,
    "  --background-brand-primary: var(--background-brand-default); /* deprecated: use --background-brand-default */\n}",
  ).replace("@theme inline {", "@theme inline {\n  --color-background-brand-primary: var(--background-brand-primary);");
  assert.deepEqual([...deprecatedVars(css)], [["--background-brand-primary", "--background-brand-default"]]);
  assert.equal(replacementClass("hover:bg-background-brand-primary", "--background-brand-primary", "--background-brand-default"), "hover:bg-background-brand-default");

  const findings = await auditClasses("X", "x.tsx", 'export const X = () => <div className="bg-background-brand-primary p-4" />;', await designSystemFromTokens(css));
  assert.deepEqual(findings.map((f) => [f.rule, f.message]), [
    ["deprecated-token", '"bg-background-brand-primary" uses deprecated --background-brand-primary. Use "bg-background-brand-default".'],
  ]);
});
