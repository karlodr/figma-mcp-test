import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COMPONENT_MAP_TEMPLATE,
  parseArgs,
  planSetup,
  setEnvValue,
  toSlug,
  type ProjectFiles,
} from "./client.js";

const FIGMA = "https://www.figma.com/design/AbC123xyz/Acme-DS?node-id=1-2&t=x";

// Fixtures shaped like the template, so these tests stay green in client repos
// after setup:client has changed the real files.
async function templateFiles(): Promise<ProjectFiles> {
  return {
    "package.json": `${JSON.stringify(
      { name: "design-system-starter", designSystem: { client: null, figmaFile: null }, scripts: { "setup:client": "tsx scripts/setup/client.ts" } },
      null,
      2,
    )}\n`,
    "README.md": "# Design System Starter\n\nA template for client projects.\n",
    "src/app/layout.tsx": `export const metadata: Metadata = {\n  title: "Design System Starter",\n  description: "Starter.",\n};\n`,
    "src/app/page.tsx": `import { Button } from "@/components";\n\nexport default function HomePage() {\n  return <main><h1 className="text-heading-3xl">Design System Starter</h1><Button>Go</Button></main>;\n}\n`,
    "src/components/index.ts": `export { Button } from "./Button";\nexport { Checkbox } from "./Checkbox";\n`,
    ".env.example": "# Figma file key\nFIGMA_FILE_KEY=\n\nFIGMA_ACCESS_TOKEN=\n",
    ".env.local": undefined,
    "design-system.components": COMPONENT_MAP_TEMPLATE,
  };
}

function apply(files: ProjectFiles, changes: Record<string, string | null>): ProjectFiles {
  const next = { ...files };
  for (const [path, content] of Object.entries(changes)) next[path] = content ?? undefined;
  return next;
}

test("toSlug makes npm-safe package names", () => {
  assert.equal(toSlug("Acme Corp"), "acme-corp");
  assert.equal(toSlug("  Café & Co. 2026 "), "cafe-co-2026");
  assert.throws(() => toSlug("***"), /--slug/);
});

test("setEnvValue replaces or appends one key and keeps the rest", () => {
  assert.equal(setEnvValue("A=1\nFIGMA_FILE_KEY=\nB=2\n", "FIGMA_FILE_KEY", "k"), "A=1\nFIGMA_FILE_KEY=k\nB=2\n");
  assert.equal(setEnvValue("A=1", "FIGMA_FILE_KEY", "k"), "A=1\nFIGMA_FILE_KEY=k\n");
});

test("parseArgs requires --name and rejects unknown flags", () => {
  assert.throws(() => parseArgs([]), /Usage/);
  assert.throws(() => parseArgs(["--name", "A", "--force"]), /Unknown option/);
  assert.throws(() => parseArgs(["--name", "--figma", FIGMA]), /--name needs a value/);
  assert.deepEqual(parseArgs(["--name", "Acme", "--figma", FIGMA, "--dry-run"]), {
    name: "Acme", slug: undefined, figma: FIGMA, removeExamples: false, dryRun: true,
  });
});

test("planSetup personalises the template and records the Figma file", async () => {
  const files = await templateFiles();
  const changes = planSetup(files, { name: "Acme Corp", figma: FIGMA });

  const pkg = JSON.parse(changes["package.json"] ?? "{}");
  assert.equal(pkg.name, "acme-corp");
  assert.deepEqual(pkg.designSystem, { client: "Acme Corp", figmaFile: "https://www.figma.com/design/AbC123xyz" });
  assert.ok(pkg.scripts["setup:client"], "keeps the other package.json fields");

  assert.match(changes["src/app/layout.tsx"] ?? "", /title: "Acme Corp Design System"/);
  assert.match(changes["src/app/page.tsx"] ?? "", /<h1 className="text-heading-3xl">Acme Corp Design System<\/h1>/);
  assert.match(changes["README.md"] ?? "", /^# Acme Corp Design System$/m);
  assert.match(changes[".env.local"] ?? "", /^FIGMA_FILE_KEY=AbC123xyz$/m);
  assert.match(changes[".env.local"] ?? "", /FIGMA_ACCESS_TOKEN=/, ".env.local starts from .env.example");
  assert.ok(!Object.values(changes).includes(null), "examples are kept by default");
});

test("planSetup is idempotent and can rename the client later", async () => {
  const files = apply(await templateFiles(), planSetup(await templateFiles(), { name: "Acme Corp", figma: FIGMA }));
  assert.deepEqual(planSetup(files, { name: "Acme Corp", figma: FIGMA }), {});

  const renamed = planSetup(files, { name: "Acme Group" });
  assert.match(renamed["src/app/layout.tsx"] ?? "", /Acme Group Design System/);
  assert.equal(JSON.parse(renamed["package.json"] ?? "{}").designSystem.figmaFile, "https://www.figma.com/design/AbC123xyz");
});

test("--remove-examples deletes example components and leaves a buildable app", async () => {
  const changes = planSetup(await templateFiles(), { name: "Acme", removeExamples: true });
  assert.equal(changes["src/components/Button"], null);
  assert.equal(changes["src/components/Checkbox"], null);
  assert.match(changes["src/components/index.ts"] ?? "", /^export \{\};$/m);
  assert.doesNotMatch(changes["src/app/page.tsx"] ?? "", /@\/components/);
});

test("component list from another Figma file is reset, a matching one is kept", async () => {
  const other = `component_name: Button\nfigma_node_url: https://www.figma.com/design/OTHER999/X?node-id=1-2\n`;
  const same = `component_name: Button\nfigma_node_url: https://www.figma.com/design/AbC123xyz/X?node-id=1-2\n`;
  const base = await templateFiles();
  assert.equal(planSetup({ ...base, "design-system.components": other }, { name: "A", figma: FIGMA })["design-system.components"], COMPONENT_MAP_TEMPLATE);
  assert.equal(planSetup({ ...base, "design-system.components": same }, { name: "A", figma: FIGMA })["design-system.components"], undefined);
});

test("rejects a URL that is not a Figma file", async () => {
  assert.throws(() => planSetup({ "package.json": "{}" }, { name: "A", figma: "https://example.com" }), /Invalid Figma URL/);
});
