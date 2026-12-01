import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";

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

function mockFigma() {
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
