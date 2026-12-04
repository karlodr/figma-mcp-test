/**
 * pnpm template:update            → show what would change (dry run)
 * pnpm template:update --apply    → update the files the template owns
 *   [--ref main] [--allow-dirty]
 *
 * Pulls tooling fixes from the template repository into a client copy.
 * package.json "template": { repo, ref, commit } says where the template lives
 * and which template commit this copy is in sync with (the "base").
 *
 * Only paths in the template's scripts/template/managed.json are touched, plus
 * the managed package.json keys (scripts, dependencies…). Tokens, components,
 * the app and design/ belong to the client and are never changed.
 *
 * Per file, three-way:
 *   client unchanged since base  → take the template's new version (add/update/delete)
 *   template unchanged since base → keep the client's version
 *   both changed                  → git merge-file; conflict markers when they overlap
 * Without a recorded base (first update), the base is the newest template commit
 * whose managed files match this copy exactly, else the closest one.
 */
import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export type TemplateLink = { repo: string; ref?: string; commit?: string | null };
export type Manifest = { paths: string[]; packageJson: string[] };

export type FileAction =
  | "add"
  | "update"
  | "delete"
  | "merge"
  | "conflict"
  | "keep-local";

export type PlannedFile = {
  path: string;
  action: FileAction;
  content?: Buffer | null;
  note?: string;
  /** The template's version is executable (git mode 100755). */
  executable?: boolean;
};

export type UpdatePlan = {
  repo: string;
  ref: string;
  base: string | null;
  baseNote: string;
  target: string;
  files: PlannedFile[];
  packageJson: { content: string | null; changes: string[]; conflicts: string[] };
  log: string[];
};

async function git(cwd: string, args: string[], input?: { allowFail?: boolean }): Promise<{ stdout: string; code: number }> {
  try {
    const { stdout } = await exec("git", args, { cwd, maxBuffer: 256 * 1024 * 1024, encoding: "utf8" });
    return { stdout, code: 0 };
  } catch (error) {
    const e = error as { stdout?: string; code?: number; stderr?: string };
    if (input?.allowFail) return { stdout: e.stdout ?? "", code: typeof e.code === "number" ? e.code : 1 };
    throw new Error(`git ${args.join(" ")} failed: ${e.stderr ?? String(error)}`);
  }
}

async function gitBuffer(cwd: string, args: string[]): Promise<Buffer | null> {
  try {
    const { stdout } = await exec("git", args, { cwd, maxBuffer: 256 * 1024 * 1024, encoding: "buffer" });
    return stdout;
  } catch {
    return null;
  }
}

/**
 * A file's identity is "<mode>:<blob sha>", so an executable-bit change counts as a
 * change and new hook scripts land executable. Modes: 100644 regular, 100755 executable.
 */
const fileKey = (mode: string, sha: string) => `${mode}:${sha}`;
const shaOf = (key: string) => key.slice(key.indexOf(":") + 1);
const isExecutable = (key: string | null) => key?.startsWith("100755:") ?? false;

/** path → "<mode>:<sha>" for the managed paths at a commit. */
async function treeBlobs(cwd: string, commit: string, paths: string[]): Promise<Map<string, string>> {
  const { stdout } = await git(cwd, ["ls-tree", "-r", commit, "--", ...paths]);
  const blobs = new Map<string, string>();
  for (const line of stdout.split("\n").filter(Boolean)) {
    const [meta = "", path = ""] = line.split("\t");
    const [mode = "", type, sha] = meta.split(" ");
    if (type === "blob" && sha) blobs.set(path, fileKey(mode, sha));
  }
  return blobs;
}

/** "<mode>:<sha>" of the working copy files (hash-object, so they compare with tree blobs). */
async function workingBlobs(cwd: string, paths: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const existing: { path: string; mode: string }[] = [];
  for (const path of paths) {
    const info = await stat(join(cwd, path)).catch(() => null);
    if (info?.isFile()) existing.push({ path, mode: info.mode & 0o111 ? "100755" : "100644" });
  }
  if (existing.length === 0) return result;
  const { stdout } = await git(cwd, ["hash-object", "--", ...existing.map((e) => e.path)]);
  stdout
    .split("\n")
    .filter(Boolean)
    .forEach((sha, i) => {
      const entry = existing[i];
      if (entry) result.set(entry.path, fileKey(entry.mode, sha));
    });
  return result;
}

/** Files under the managed paths in the working copy that git knows about or that exist untracked. */
async function workingFiles(cwd: string, paths: string[]): Promise<string[]> {
  const { stdout } = await git(cwd, ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...paths]);
  return stdout.split("\n").filter(Boolean);
}

/** Newest template commit whose managed files equal this copy's (or the closest one). */
export async function detectBase(cwd: string, target: string, paths: string[]): Promise<{ commit: string; exact: boolean; differing: number }> {
  const { stdout } = await git(cwd, ["rev-list", "--max-count=300", target]);
  const commits = stdout.split("\n").filter(Boolean);
  let best: { commit: string; exact: boolean; differing: number } | null = null;
  for (const commit of commits) {
    const blobs = await treeBlobs(cwd, commit, paths);
    const ours = await workingBlobs(cwd, [...blobs.keys()]);
    let differing = 0;
    for (const [path, sha] of blobs) if (ours.get(path) !== sha) differing++;
    if (differing === 0) return { commit, exact: true, differing: 0 };
    // Ties go to the older commit: a too-new base would make template changes look
    // like local edits and silently skip them; a too-old one only causes merges.
    if (!best || differing <= best.differing) best = { commit, exact: false, differing };
  }
  if (!best) throw new Error("The template has no commits.");
  return best;
}

async function mergeFile(ours: Buffer, base: Buffer, theirs: Buffer): Promise<{ content: Buffer; conflict: boolean } | null> {
  if ([ours, base, theirs].some((b) => b.includes(0))) return null; // binary
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "template-merge-"));
  try {
    const [o, b, t] = ["ours", "base", "theirs"].map((n) => join(dir, n));
    await writeFile(o!, ours);
    await writeFile(b!, base);
    await writeFile(t!, theirs);
    try {
      const { stdout } = await exec("git", ["merge-file", "-p", "-L", "this copy", "-L", "base", "-L", "template", o!, b!, t!], {
        encoding: "buffer",
        maxBuffer: 64 * 1024 * 1024,
      });
      return { content: stdout, conflict: false };
    } catch (error) {
      const e = error as { stdout?: Buffer; code?: number };
      if (typeof e.code === "number" && e.code > 0 && e.stdout) return { content: e.stdout, conflict: true };
      throw error;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type Json = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Three-way merge of the managed package.json keys (per entry for objects like scripts). */
export function mergePackageJson(
  ours: Json,
  base: Json | null,
  theirs: Json,
  keys: string[],
): { result: Json; changes: string[]; conflicts: string[] } {
  const result: Json = structuredClone(ours);
  const changes: string[] = [];
  const conflicts: string[] = [];

  const decide = (label: string, o: unknown, b: unknown, t: unknown, set: (v: unknown) => void) => {
    if (same(o, t)) return;
    if (base === null || same(o, b)) {
      set(t);
      changes.push(t === undefined ? `- ${label}` : o === undefined ? `+ ${label}` : `~ ${label}`);
    } else if (!same(t, b)) {
      conflicts.push(`${label} (this copy: ${JSON.stringify(o)}, template: ${JSON.stringify(t)})`);
    }
  };

  for (const key of keys) {
    const o = ours[key];
    const b = base?.[key];
    const t = theirs[key];
    const isMap = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);
    if (isMap(o) || isMap(t)) {
      const oMap = (isMap(o) ? o : {}) as Json;
      const bMap = (isMap(b) ? b : {}) as Json;
      const tMap = (isMap(t) ? t : {}) as Json;
      const merged: Json = { ...oMap };
      for (const entry of new Set([...Object.keys(oMap), ...Object.keys(tMap), ...Object.keys(bMap)])) {
        // Without a base, entries only this copy has are the client's own: keep them.
        if (base === null && tMap[entry] === undefined) continue;
        decide(`${key}.${entry}`, oMap[entry], base === null ? undefined : bMap[entry], tMap[entry], (v) => {
          if (v === undefined) delete merged[entry];
          else merged[entry] = v;
        });
      }
      // keep the template's key order, client-only entries after
      const ordered: Json = {};
      for (const entry of Object.keys(tMap)) if (entry in merged) ordered[entry] = merged[entry];
      for (const entry of Object.keys(merged)) if (!(entry in ordered)) ordered[entry] = merged[entry];
      result[key] = ordered;
    } else {
      decide(key, o, b, t, (v) => {
        if (v === undefined) delete result[key];
        else result[key] = v;
      });
    }
  }
  return { result, changes, conflicts };
}

export async function planUpdate(cwd: string, options: { ref?: string; repo?: string } = {}): Promise<UpdatePlan> {
  const pkgText = await readFile(join(cwd, "package.json"), "utf8");
  const pkg = JSON.parse(pkgText) as Json & { template?: TemplateLink };
  const link = pkg.template;
  const repo = options.repo ?? link?.repo;
  if (!repo) throw new Error('package.json has no "template": { "repo": … } link to the template repository.');
  const ref = options.ref ?? link?.ref ?? "main";
  const localRef = `refs/template/${ref}`;

  await git(cwd, ["fetch", "--quiet", "--no-tags", repo, `+refs/heads/${ref}:${localRef}`]);
  const target = (await git(cwd, ["rev-parse", localRef])).stdout.trim();

  const manifestText = (await git(cwd, ["show", `${target}:scripts/template/managed.json`], { allowFail: true })).stdout;
  if (!manifestText) throw new Error("The template has no scripts/template/managed.json.");
  const manifest = JSON.parse(manifestText) as Manifest;

  let base: string | null = null;
  let baseNote: string;
  const recorded = link?.commit ?? null;
  if (recorded && (await git(cwd, ["cat-file", "-e", `${recorded}^{commit}`], { allowFail: true })).code === 0) {
    base = recorded;
    baseNote = "recorded in package.json";
  } else {
    const detected = await detectBase(cwd, target, manifest.paths);
    base = detected.commit;
    baseNote = detected.exact
      ? "detected: template commit matching this copy's files"
      : `detected: closest template commit (${detected.differing} managed file(s) differ, treated as local changes)`;
    if (recorded) baseNote = `recorded commit ${recorded.slice(0, 7)} not found in the template; ${baseNote}`;
  }

  const baseBlobs = await treeBlobs(cwd, base, manifest.paths);
  const targetBlobs = await treeBlobs(cwd, target, manifest.paths);
  const ourFiles = new Set(await workingFiles(cwd, manifest.paths));
  const candidates = [...new Set([...baseBlobs.keys(), ...targetBlobs.keys()])].sort();
  const ourBlobs = await workingBlobs(cwd, candidates.filter((p) => ourFiles.has(p)));

  const files: PlannedFile[] = [];
  for (const path of candidates) {
    const b = baseBlobs.get(path) ?? null;
    const t = targetBlobs.get(path) ?? null;
    const o = ourBlobs.get(path) ?? null;
    if (o === t) continue; // already the template's version (or both deleted)
    const executable = isExecutable(t);
    if (o === b) {
      // untouched here since base → follow the template
      if (t === null) files.push({ path, action: "delete", content: null });
      else {
        const note = o !== null && shaOf(o) === shaOf(t) ? (executable ? "now executable" : "no longer executable") : undefined;
        files.push({ path, action: b === null ? "add" : "update", content: await gitBuffer(cwd, ["cat-file", "blob", shaOf(t)]), executable, note });
      }
      continue;
    }
    if (t === b) {
      files.push({ path, action: "keep-local", note: "changed in this copy, unchanged in the template" });
      continue;
    }
    // both sides changed
    if (o === null || t === null || b === null) {
      files.push({
        path,
        action: "conflict",
        note: o === null ? "deleted here, changed in the template" : t === null ? "changed here, deleted in the template" : "added on both sides",
      });
      continue;
    }
    const [ours, baseContent, theirs] = await Promise.all([
      readFile(join(cwd, path)),
      gitBuffer(cwd, ["cat-file", "blob", shaOf(b)]),
      gitBuffer(cwd, ["cat-file", "blob", shaOf(t)]),
    ]);
    const merged = await mergeFile(ours, baseContent!, theirs!);
    if (!merged) files.push({ path, action: "conflict", note: "binary file changed on both sides" });
    else
      files.push({
        path,
        action: merged.conflict ? "conflict" : "merge",
        content: merged.content,
        executable,
        note: merged.conflict ? "conflict markers written" : undefined,
      });
  }

  // package.json: managed keys only, plus the new base commit
  const baseText = (await git(cwd, ["show", `${base}:package.json`], { allowFail: true })).stdout;
  const targetPkg = JSON.parse((await git(cwd, ["show", `${target}:package.json`])).stdout) as Json;
  const merged = mergePackageJson(pkg, baseText ? (JSON.parse(baseText) as Json) : null, targetPkg, manifest.packageJson);
  merged.result.template = { repo, ref, commit: target };
  const pkgOut = `${JSON.stringify(merged.result, null, 2)}\n`;

  const log = base === target ? [] : (await git(cwd, ["log", "--oneline", "--no-decorate", `${base}..${target}`])).stdout.split("\n").filter(Boolean);

  return {
    repo, ref, base, baseNote, target, files,
    packageJson: { content: pkgOut === pkgText ? null : pkgOut, changes: merged.changes, conflicts: merged.conflicts },
    log,
  };
}

export async function applyPlan(cwd: string, plan: UpdatePlan): Promise<void> {
  for (const file of plan.files) {
    const path = join(cwd, file.path);
    if (file.action === "delete") await rm(path, { force: true });
    else if (file.content && file.action !== "keep-local") {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.content);
      await chmod(path, file.executable ? 0o755 : 0o644);
    }
  }
  if (plan.packageJson.content) await writeFile(join(cwd, "package.json"), plan.packageJson.content);
}

export function formatPlan(plan: UpdatePlan, applied: boolean): string {
  const lines = [
    `Template ${plan.repo} (${plan.ref}) ${plan.target.slice(0, 7)}`,
    `Base ${plan.base?.slice(0, 7) ?? "none"}: ${plan.baseNote}`,
  ];
  if (plan.log.length > 0) lines.push("", `Template changes since base (${plan.log.length}):`, ...plan.log.slice(0, 30).map((l) => `  ${l}`));
  const icon: Record<FileAction, string> = {
    add: "+", update: "~", delete: "-", merge: "M", conflict: "!", "keep-local": "=",
  };
  const changed = plan.files.filter((f) => f.action !== "keep-local");
  lines.push("", changed.length || plan.packageJson.content ? `Files${applied ? "" : " (dry run)"}:` : "Files: nothing to update.");
  for (const file of plan.files) lines.push(`  ${icon[file.action]} ${file.path}${file.note ? `  (${file.note})` : ""}`);
  if (plan.packageJson.changes.length) lines.push("  ~ package.json", ...plan.packageJson.changes.map((c) => `      ${c}`));
  for (const conflict of plan.packageJson.conflicts) lines.push(`  ! package.json ${conflict}  (kept this copy's value)`);

  const conflicts = plan.files.filter((f) => f.action === "conflict").length + plan.packageJson.conflicts.length;
  lines.push("");
  if (!applied) lines.push("Dry run. Apply with: pnpm template:update --apply");
  else {
    const regenerate = changed.some((f) => f.path.startsWith("scripts/tokens/"))
      ? ", then pnpm tokens:build && pnpm fonts:sync (the token generator changed; commit the regenerated CSS with the update)"
      : "";
    lines.push(`Applied. Next: pnpm install${regenerate}, then pnpm check. Review with git diff before committing.`);
    if (conflicts) lines.push(`${conflicts} conflict(s): resolve the <<<<<<< markers / listed entries, then pnpm check.`);
  }
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const refIndex = args.indexOf("--ref");
  const cwd = join(import.meta.dirname, "../..");

  if (apply && !args.includes("--allow-dirty")) {
    const { stdout } = await git(cwd, ["status", "--porcelain"]);
    if (stdout.trim()) throw new Error("Commit or stash your changes first, so the update can be reviewed and undone with git. (--allow-dirty skips this check.)");
  }

  const plan = await planUpdate(cwd, { ref: refIndex >= 0 ? args[refIndex + 1] : undefined });
  const nothing = plan.files.every((f) => f.action === "keep-local") && !plan.packageJson.content;
  if (nothing) {
    console.log(`✓ Up to date with the template (${plan.target.slice(0, 7)}).`);
    for (const f of plan.files) console.log(`  = ${f.path}  (${f.note})`);
    return;
  }
  if (apply) await applyPlan(cwd, plan);
  console.log(formatPlan(plan, apply));
  const conflicts = plan.files.some((f) => f.action === "conflict") || plan.packageJson.conflicts.length > 0;
  if (apply && conflicts) process.exit(1);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
