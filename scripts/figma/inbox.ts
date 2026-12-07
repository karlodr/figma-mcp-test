/**
 * pnpm figma:inbox                    → list Figma plugin exports waiting in ~/Downloads
 * pnpm figma:inbox --apply            → copy them into the project (Downloads is left as is)
 *   [--dir <folder>] [--hours 72] [--json]
 *
 * Recognised files (from the plugin in figma-plugin/):
 *   <collection>.tokens.json   → tokens/                 (then /sync-tokens)
 *   <Name>.figma.json + .png   → design/components/      (then /component <Name>)
 * Browser duplicate names ("colors.tokens (1).json") are understood; the newest copy wins.
 * Only files changed in the last --hours (default 72) are considered.
 */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");

export type ExportKind = "tokens" | "spec" | "image";
export type InboxState = "new" | "changed" | "same" | "invalid";

export type InboxItem = {
  kind: ExportKind;
  /** Normalised file name, as it will be saved. */
  name: string;
  source: string;
  destination: string;
  state: InboxState;
  /** Collections (tokens) or component name (spec), or why the file is invalid. */
  detail: string;
};

/** "colors.tokens (1).json" / "colors (2).tokens.json" → "colors.tokens.json". Null for other files. */
export function normalizeExportName(file: string): { name: string; kind: ExportKind } | null {
  const clean = file.replace(/\s\(\d+\)(?=\.)/g, "").replace(/\s\(\d+\)$/, "");
  if (/^[^/]+\.tokens\.json$/.test(clean)) return { name: clean, kind: "tokens" };
  if (/^[^/]+\.figma\.json$/.test(clean)) return { name: clean, kind: "spec" };
  if (/^[^/]+\.figma\.png$/.test(clean)) return { name: clean, kind: "image" };
  return null;
}

export function destinationFor(root: string, kind: ExportKind, name: string): string {
  return kind === "tokens" ? join(root, "tokens", name) : join(root, "design/components", name);
}

/** Checks the content looks like a plugin export and says what's in it. */
export function describeExport(kind: ExportKind, content: Buffer): { ok: boolean; detail: string } {
  if (kind === "image") {
    const png = content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    return png ? { ok: true, detail: "component image" } : { ok: false, detail: "not a PNG" };
  }
  try {
    const json = JSON.parse(content.toString("utf8")) as Record<string, unknown>;
    if (kind === "tokens") {
      const collections = Object.keys(json).filter((k) => !k.startsWith("$"));
      return collections.length ? { ok: true, detail: `collection ${collections.join(", ")}` } : { ok: false, detail: "no token collection in it" };
    }
    const spec = json as { name?: string; sets?: unknown[] };
    return Array.isArray(spec.sets) ? { ok: true, detail: `component ${spec.name ?? "?"}, ${spec.sets.length} set(s)` } : { ok: false, detail: "not a component spec (no sets)" };
  } catch {
    return { ok: false, detail: "invalid JSON" };
  }
}

const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export async function scanInbox(dir: string, options: { hours?: number; root?: string; now?: number } = {}): Promise<InboxItem[]> {
  const root = options.root ?? ROOT;
  const since = (options.now ?? Date.now()) - (options.hours ?? 72) * 3600_000;
  const newest = new Map<string, { file: string; mtime: number; kind: ExportKind }>();

  for (const file of await readdir(dir).catch(() => [] as string[])) {
    const parsed = normalizeExportName(file);
    if (!parsed) continue;
    const info = await stat(join(dir, file)).catch(() => null);
    if (!info?.isFile() || info.mtimeMs < since) continue;
    const current = newest.get(parsed.name);
    if (!current || info.mtimeMs > current.mtime) newest.set(parsed.name, { file, mtime: info.mtimeMs, kind: parsed.kind });
  }

  const items: InboxItem[] = [];
  for (const [name, { file, kind }] of [...newest].sort(([a], [b]) => a.localeCompare(b))) {
    const source = join(dir, file);
    const content = await readFile(source);
    const destination = destinationFor(root, kind, name);
    const { ok, detail } = describeExport(kind, content);
    const existing = await readFile(destination).catch(() => null);
    const state: InboxState = !ok ? "invalid" : !existing ? "new" : hash(existing) === hash(content) ? "same" : "changed";
    items.push({ kind, name, source, destination, state, detail });
  }
  return items;
}

export async function applyInbox(items: InboxItem[]): Promise<InboxItem[]> {
  const copied: InboxItem[] = [];
  for (const item of items.filter((i) => i.state === "new" || i.state === "changed")) {
    await mkdir(join(item.destination, ".."), { recursive: true });
    await copyFile(item.source, item.destination);
    copied.push(item);
  }
  return copied;
}

function option(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const dir = (option(args, "--dir") ?? join(homedir(), "Downloads")).replace(/^~(?=\/|$)/, homedir());
  const hours = Number(option(args, "--hours") ?? 72);
  const items = await scanInbox(dir, { hours });
  const apply = args.includes("--apply");
  const copied = apply ? await applyInbox(items) : [];

  if (args.includes("--json")) {
    console.log(JSON.stringify({ dir, hours, items, copied: copied.map((c) => c.name) }, null, 2));
    return;
  }
  if (items.length === 0) {
    console.log(`No Figma plugin exports in ${dir} from the last ${hours}h (*.tokens.json, *.figma.json, *.figma.png).`);
    return;
  }
  const icon = { new: "+", changed: "~", same: "=", invalid: "✗" } as const;
  for (const item of items) {
    const where = item.destination.replace(`${ROOT}/`, "");
    console.log(`${icon[item.state]} ${item.name.padEnd(34)} → ${where}  (${item.detail}${item.state === "same" ? ", already there" : ""})`);
  }
  const pending = items.filter((i) => i.state === "new" || i.state === "changed");
  const tokens = (apply ? copied : pending).some((i) => i.kind === "tokens");
  const specs = [...new Set((apply ? copied : pending).filter((i) => i.kind !== "tokens").map((i) => i.name.replace(/\.figma\.(json|png)$/, "")))];
  console.log("");
  if (!apply) console.log(pending.length ? `${pending.length} file(s) to copy. Apply with: pnpm figma:inbox --apply` : "Nothing new to copy.");
  else console.log(`✓ Copied ${copied.length} file(s). ${downloadsNote(dir)}`);
  if (tokens) console.log(`Tokens: preview with pnpm tokens:diff, then /sync-tokens.`);
  if (specs.length) console.log(`Components: ${specs.map((s) => `/component ${s}`).join(", ")}`);
}

const downloadsNote = (dir: string) => `The originals stay in ${dir}.`;

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
