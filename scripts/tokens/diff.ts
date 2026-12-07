/**
 * pnpm tokens:diff                 → what the current tokens/ changes in tokens.css compared with git HEAD
 * pnpm tokens:diff <files…>        → preview: what new Figma exports would change, before copying them in
 *   [--json]
 *
 * Reports CSS variables and text-* utilities added, removed and changed, new
 * collections that tokens.config.json doesn't register yet, and component classes
 * that would stop working (checked with the same Tailwind setup as ds:audit).
 * Nothing is written.
 */
import { execFile } from "node:child_process";
import { copyFile, cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";

import { auditClasses, DOCS_ONLY, designSystemFromTokens, type TokenSystem } from "../ds/audit.js";
import { normalizeExportName } from "../figma/inbox.js";
import { buildTokensCss, loadConfig, ROOT } from "./build.js";

const run = promisify(execFile);

export type CssDiff = {
  added: string[];
  removed: string[];
  changed: { name: string; from: string; to: string }[];
  utilitiesAdded: string[];
  utilitiesRemoved: string[];
};

/** Declarations keyed by "<context> <--name>", where context is the enclosing selectors ("" for :root). */
export function cssDeclarations(css: string): { vars: Map<string, string>; utilities: Set<string> } {
  const vars = new Map<string, string>();
  const utilities = new Set<string>();
  const stack: string[] = [];
  for (const line of css.split("\n")) {
    const open = line.match(/^\s*(.+?)\s*\{\s*$/);
    if (open) {
      const selector = open[1] ?? "";
      stack.push(selector);
      const utility = selector.match(/^@utility\s+([\w-]+)/);
      if (utility?.[1]) utilities.add(utility[1]);
      continue;
    }
    if (/^\s*\}\s*$/.test(line)) {
      stack.pop();
      continue;
    }
    const decl = line.match(/^\s*(--[\w-]+)\s*:\s*(.+?);\s*(?:\/\*.*\*\/\s*)?$/);
    if (decl && !stack.some((s) => s.startsWith("@utility"))) {
      const context = stack.filter((s) => s !== ":root" && s !== "@layer base").join(" ");
      vars.set(`${context ? `${context} ` : ""}${decl[1]}`, decl[2] ?? "");
    }
  }
  return { vars, utilities };
}

export function diffCss(before: string, after: string): CssDiff {
  const a = cssDeclarations(before);
  const b = cssDeclarations(after);
  const diff: CssDiff = { added: [], removed: [], changed: [], utilitiesAdded: [], utilitiesRemoved: [] };
  for (const [name, value] of b.vars) {
    if (!a.vars.has(name)) diff.added.push(name);
    else if (a.vars.get(name) !== value) diff.changed.push({ name, from: a.vars.get(name) ?? "", to: value });
  }
  for (const name of a.vars.keys()) if (!b.vars.has(name)) diff.removed.push(name);
  for (const u of b.utilities) if (!a.utilities.has(u)) diff.utilitiesAdded.push(u);
  for (const u of a.utilities) if (!b.utilities.has(u)) diff.utilitiesRemoved.push(u);
  return diff;
}

/** Removed :root variables whose exact value reappears under one new name: probably renamed in Figma. */
export function suggestRenames(before: string, after: string): { from: string; to: string }[] {
  const a = cssDeclarations(before).vars;
  const b = cssDeclarations(after).vars;
  const root = (name: string) => !name.includes(" ");
  const added = [...b].filter(([name]) => root(name) && !a.has(name));
  const renames: { from: string; to: string }[] = [];
  for (const [name, value] of a) {
    if (!root(name) || b.has(name)) continue;
    const matches = added.filter(([, v]) => v === value);
    if (matches.length === 1) renames.push({ from: name, to: matches[0]![0] });
  }
  return renames;
}

export type Breakage = { component: string; file: string; line?: number; className: string };

/** Classes that work with the old tokens and fail with the new ones. */
export async function breakages(before: string, after: string, componentsDir = join(ROOT, "src/components")): Promise<Breakage[]> {
  const names = (await readdir(componentsDir, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !DOCS_ONLY.has(e.name))
    .map((e) => e.name);
  if (names.length === 0) return [];
  const [oldSystem, newSystem]: TokenSystem[] = await Promise.all([designSystemFromTokens(before), designSystemFromTokens(after)]);
  const failing = (findings: Awaited<ReturnType<typeof auditClasses>>) =>
    findings.filter((f) => f.rule === "unknown-class" || f.rule === "default-palette");
  const result: Breakage[] = [];
  for (const name of names) {
    const file = join(componentsDir, name, `${name}.component.tsx`);
    const code = await readFile(file, "utf8").catch(() => null);
    if (!code) continue;
    const rel = file.replace(`${ROOT}/`, "");
    const wasBroken = new Set(failing(await auditClasses(name, rel, code, oldSystem)).map((f) => f.message));
    for (const f of failing(await auditClasses(name, rel, code, newSystem))) {
      if (wasBroken.has(f.message)) continue;
      result.push({ component: name, file: rel, line: f.line, className: f.message.match(/"([^"]+)"/)?.[1] ?? f.message });
    }
  }
  return result;
}

async function headTokensCss(output: string): Promise<string> {
  try {
    return (await run("git", ["show", `HEAD:${output}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })).stdout;
  } catch {
    return "";
  }
}

/** Builds tokens.css as it would be with the given export files copied into tokens/. */
async function previewCss(files: string[]): Promise<{ css: string; unregistered: string[]; replaced: string[] }> {
  const dir = await mkdtemp(join(tmpdir(), "tokens-diff-"));
  try {
    await cp(join(ROOT, "tokens"), dir, { recursive: true });
    const config = await loadConfig(dir);
    const registered = new Set(Object.keys(config.collections ?? {}));
    const unregistered: string[] = [];
    const replaced: string[] = [];
    const existing = new Set(await readdir(dir));
    for (const file of files) {
      const name = normalizeExportName(basename(file))?.name ?? basename(file);
      if (!name.endsWith(".tokens.json")) throw new Error(`${file} isn't a *.tokens.json export.`);
      if (existing.has(name)) replaced.push(name);
      await copyFile(file, join(dir, name));
      const json = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
      for (const key of Object.keys(json).filter((k) => !k.startsWith("$"))) if (!registered.has(key)) unregistered.push(key);
    }
    return { css: await buildTokensCss(config, dir), unregistered, replaced };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const listLines = (title: string, items: string[], max = 25) =>
  items.length ? [`${title} (${items.length}):`, ...items.slice(0, max).map((i) => `  ${i}`), ...(items.length > max ? [`  … ${items.length - max} more`] : [])] : [];

async function main() {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith("--"));
  const config = await loadConfig();

  let before: string;
  let after: string;
  let unregistered: string[] = [];
  let replaced: string[] = [];
  let label: string;
  try {
    if (files.length) {
      before = await buildTokensCss(config);
      ({ css: after, unregistered, replaced } = await previewCss(files));
      label = `Preview of ${files.length} export file(s) against the current tokens/`;
    } else {
      before = await headTokensCss(config.output);
      after = await buildTokensCss(config);
      label = "tokens/ now, compared with tokens.css at git HEAD";
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" ");
    console.error(`✗ The tokens don't build with these files: ${message}`);
    console.error("  Usually a collection that needs registering (with a prefix) in tokens/tokens.config.json, or an alias to a collection that wasn't exported. /sync-tokens step 2.");
    process.exit(1);
  }

  const diff = diffCss(before, after);
  const broken = await breakages(before, after);
  const renames = suggestRenames(before, after);

  if (args.includes("--json")) {
    console.log(JSON.stringify({ label, unregistered, replaced, ...diff, renames, breakages: broken }, null, 2));
    return;
  }
  const firstSync = cssDeclarations(before).vars.size === 0;
  if (firstSync && cssDeclarations(after).vars.size === 0) {
    console.log("No tokens yet, nothing to compare. Export variables with the Figma plugin, then run pnpm tokens:diff <files> or /sync-tokens.");
    return;
  }
  const lines = [
    label,
    "",
    firstSync ? `First sync: ${diff.added.length} CSS variables, ${diff.utilitiesAdded.length} text utilities.` : `Variables: +${diff.added.length}  -${diff.removed.length}  ~${diff.changed.length}   Text utilities: +${diff.utilitiesAdded.length}  -${diff.utilitiesRemoved.length}`,
  ];
  if (replaced.length) lines.push(`Replaces: ${replaced.join(", ")}`);
  if (unregistered.length) lines.push("", `New collection(s) to register in tokens/tokens.config.json: ${unregistered.join(", ")}`);
  if (!firstSync) {
    lines.push(
      "",
      ...listLines("Removed (anything using these breaks)", [...diff.removed, ...diff.utilitiesRemoved.map((u) => `@utility ${u}`)]),
      ...listLines("Changed values", diff.changed.map((c) => `${c.name}: ${c.from} → ${c.to}`)),
      ...listLines("Added", [...diff.added, ...diff.utilitiesAdded.map((u) => `@utility ${u}`)], 10),
    );
  }
  if (renames.length) {
    lines.push(
      "",
      ...listLines("Probably renamed (same value, new name)", renames.map((r) => `${r.from} → ${r.to}`)),
      'To keep the old classes working one more sync, add them to "deprecated" in tokens/tokens.config.json (old token path → new token path).',
    );
  }
  lines.push("");
  if (broken.length) lines.push(...listLines("Component classes that stop working", broken.map((b) => `${b.file}:${b.line ?? "?"}  ${b.className}`)));
  else lines.push("No component classes break.");
  console.log(lines.join("\n").replace(/\n{3,}/g, "\n\n"));
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
