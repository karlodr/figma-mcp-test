/**
 * pnpm ds:components [--json]
 *
 * Lists the components in design-system.components and whether each is built,
 * has a Figma spec export (design/components/<Name>.figma.json), and passes ds:audit.
 */
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { parseFigmaUrl } from "../figma/client.js";
import { loadComponentMap } from "../figma/component-map.js";
import { auditComponent, DOCS_ONLY } from "./audit.js";

const ROOT = join(import.meta.dirname, "../..");

export type ComponentStatus = {
  name: string;
  figmaUrl?: string;
  built: boolean;
  spec: boolean;
  auditErrors: number;
  inManifest: boolean;
};

const exists = (path: string) => access(path).then(() => true, () => false);

export type ClientInfo = { client: string | null; figmaFile: string | null };

export async function clientInfo(): Promise<ClientInfo> {
  const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as { designSystem?: Partial<ClientInfo> };
  return { client: pkg.designSystem?.client ?? null, figmaFile: pkg.designSystem?.figmaFile ?? null };
}

export async function componentStatus(): Promise<{ components: ComponentStatus[]; errors: string[]; manifest: boolean }> {
  const map = await loadComponentMap(ROOT);
  const { figmaFile } = await clientInfo();
  if (figmaFile) {
    const fileKey = parseFigmaUrl(figmaFile).fileKey;
    for (const entry of map.entries) {
      if (entry.nodeUrl && parseFigmaUrl(entry.nodeUrl).fileKey !== fileKey) {
        map.errors.push(`${entry.name}: link points at another Figma file than package.json designSystem.figmaFile (${figmaFile}).`);
      }
    }
  }
  const componentsDir = join(ROOT, "src/components");
  const builtNames = (await readdir(componentsDir, { withFileTypes: true }))
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => !DOCS_ONLY.has(name));

  const names = [...new Set([...map.entries.map((e) => e.name), ...builtNames])];
  const components: ComponentStatus[] = [];

  for (const name of names) {
    const entry = map.entries.find((e) => e.name === name);
    const built = builtNames.includes(name);
    const findings = built ? await auditComponent(join(componentsDir, name)) : [];
    components.push({
      name,
      figmaUrl: entry?.nodeUrl,
      built,
      spec: await exists(join(ROOT, "design/components", `${name}.figma.json`)),
      auditErrors: findings.filter((f) => f.severity === "error").length,
      inManifest: Boolean(entry),
    });
  }
  return { components, errors: map.errors, manifest: map.exists };
}

async function main() {
  const { components, errors, manifest } = await componentStatus();
  const client = await clientInfo();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ components, errors, manifest }, null, 2));
    return;
  }
  if (!client.client) console.log("! Not set up for a client yet. Run: pnpm setup:client --name \"<Client>\" --figma <file url>\n");
  else console.log(`${client.client}  ${client.figmaFile ?? "(no Figma file set)"}\n`);
  if (!manifest) console.log("! design-system.components not found. Add entries to plan components from Figma.\n");
  for (const error of errors) console.log(`✗ design-system.components ${error}`);

  const rows = components.map((c) => [
    c.name,
    c.built ? (c.auditErrors ? `built, ${c.auditErrors} audit error(s)` : "built") : "TODO",
    c.spec ? "spec ✓" : "no spec",
    c.inManifest ? (c.figmaUrl ?? "") : "(not in design-system.components)",
  ]);
  const width = Math.max(4, ...rows.map((r) => r[0]?.length ?? 0));
  for (const [name, status, spec, url] of rows) {
    console.log(`${(name ?? "").padEnd(width)}  ${(status ?? "").padEnd(28)}  ${(spec ?? "").padEnd(8)}  ${url}`);
  }
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
