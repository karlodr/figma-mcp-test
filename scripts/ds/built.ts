/**
 * pnpm ds:built <Name …>    → record that these components match their current Figma spec export
 * pnpm ds:built --all       → record every built component that has a spec
 * pnpm ds:built --check     → list components whose spec changed since they were recorded (exit 1 if any)
 *
 * design/built.json keeps a fingerprint of design/components/<Name>.figma.json per
 * component. When the designer changes the component and it is re-exported, the
 * fingerprint no longer matches: ds:status reports it as an update to make, and
 * `git diff design/components/<Name>.figma.json` shows what changed in Figma.
 * /component runs this at the end of a build or update.
 */
import { createHash } from "node:crypto";
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { DOCS_ONLY } from "./audit.js";

const ROOT = join(import.meta.dirname, "../..");
export const BUILT_FILE = "design/built.json";

export type BuiltEntry = { spec: string; at: string };
export type BuiltRecord = Record<string, BuiltEntry>;

/** Fingerprint of a spec export, ignoring formatting and the plugin's warnings. */
export function specFingerprint(content: string): string {
  const spec = JSON.parse(content) as Record<string, unknown>;
  delete spec.warnings;
  return createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 16);
}

export type SpecState = "current" | "changed" | "unrecorded";

export function specState(record: BuiltRecord, name: string, fingerprint: string): SpecState {
  const entry = record[name];
  if (!entry) return "unrecorded";
  return entry.spec === fingerprint ? "current" : "changed";
}

export async function readBuilt(root = ROOT): Promise<BuiltRecord> {
  try {
    return JSON.parse(await readFile(join(root, BUILT_FILE), "utf8")) as BuiltRecord;
  } catch {
    return {};
  }
}

export async function currentFingerprint(name: string, root = ROOT): Promise<string | null> {
  const content = await readFile(join(root, "design/components", `${name}.figma.json`), "utf8").catch(() => null);
  return content ? specFingerprint(content) : null;
}

const exists = (path: string) => access(path).then(() => true, () => false);

async function builtWithSpec(): Promise<string[]> {
  const dirs = await readdir(join(ROOT, "src/components"), { withFileTypes: true });
  const names: string[] = [];
  for (const d of dirs) {
    if (!d.isDirectory() || DOCS_ONLY.has(d.name)) continue;
    if (await exists(join(ROOT, "design/components", `${d.name}.figma.json`))) names.push(d.name);
  }
  return names.sort();
}

async function main() {
  const args = process.argv.slice(2);
  const record = await readBuilt();

  if (args.includes("--check")) {
    const changed: string[] = [];
    for (const name of await builtWithSpec()) {
      const fingerprint = await currentFingerprint(name);
      const state = fingerprint ? specState(record, name, fingerprint) : "unrecorded";
      if (state === "changed") changed.push(name);
      console.log(`${state === "current" ? "✓" : state === "changed" ? "~" : "?"} ${name}  ${state === "changed" ? "Figma spec changed since it was built" : state}`);
    }
    if (changed.length) {
      console.log(`\nSee what changed: git diff design/components/<Name>.figma.json. Then /component <Name> to update.`);
      process.exit(1);
    }
    return;
  }

  const names = args.includes("--all") ? await builtWithSpec() : args.filter((a) => !a.startsWith("--"));
  if (names.length === 0) throw new Error("Usage: pnpm ds:built <Name …> | --all | --check");
  const today = new Date().toISOString().slice(0, 10);
  for (const name of names) {
    const fingerprint = await currentFingerprint(name);
    if (!fingerprint) throw new Error(`design/components/${name}.figma.json not found.`);
    if (!(await exists(join(ROOT, "src/components", name)))) throw new Error(`src/components/${name} doesn't exist yet.`);
    record[name] = { spec: fingerprint, at: today };
    console.log(`✓ ${name} recorded as matching its Figma spec`);
  }
  const sorted = Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(join(ROOT, BUILT_FILE), `${JSON.stringify(sorted, null, 2)}\n`);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
