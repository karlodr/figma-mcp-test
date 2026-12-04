import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { applyPlan, formatPlan, mergePackageJson, planUpdate } from "./update.js";

const dirs: string[] = [];
after(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

const MANIFEST = JSON.stringify({ paths: ["scripts", "CLAUDE.md", "figma-plugin"], packageJson: ["scripts", "devDependencies"] });

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
}

async function write(root: string, files: Record<string, string | null>) {
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    if (content === null) await rm(full, { force: true });
    else {
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
    }
  }
}

function pkg(extra: Record<string, unknown> = {}) {
  return `${JSON.stringify({ name: "design-system-starter", scripts: { check: "a" }, devDependencies: { vitest: "^1.0.0" }, ...extra }, null, 2)}\n`;
}

/** Template repo at v1, a client copy made from v1 (fresh history), then template v2. */
async function setup() {
  const template = await mkdtemp(join(tmpdir(), "tpl-"));
  const client = await mkdtemp(join(tmpdir(), "client-"));
  dirs.push(template, client);
  git(template, "init", "-q", "-b", "main");
  await write(template, {
    "scripts/template/managed.json": MANIFEST,
    "scripts/build.ts": "export const build = 1;\n",
    "scripts/old.ts": "old\n",
    "CLAUDE.md": "# Rules\n\nline a\nline b\nline c\n",
    "figma-plugin/code.js": "v1\n",
    "src/app/page.tsx": "template page\n",
    "package.json": pkg({ template: { repo: template, ref: "main", commit: null } }),
  });
  git(template, "add", "-A");
  git(template, "commit", "-q", "-m", "v1");

  // "Use this template": same files, new history
  await cp(template, client, { recursive: true, filter: (src) => !src.includes(`${template}/.git`) });
  git(client, "init", "-q", "-b", "main");
  git(client, "add", "-A");
  git(client, "commit", "-q", "-m", "Initial commit");
  return { template, client };
}

test("first update detects the base and applies template changes, keeping client files", async () => {
  const { template, client } = await setup();

  // client work: own component + a local edit to a managed file + own script/dependency
  await write(client, {
    "src/app/page.tsx": "client page\n",
    "CLAUDE.md": "# Rules\n\nline a CLIENT\nline b\nline c\n",
    "scripts/client-only.ts": "mine\n",
    "package.json": pkg({ name: "acme", template: { repo: template, ref: "main", commit: null }, dependencies: { zod: "^3" } }).replace('"check": "a"', '"check": "a", "client:task": "x"'),
  });
  git(client, "add", "-A");
  git(client, "commit", "-q", "-m", "client work");

  // template v2: change build.ts, delete old.ts, add new file, edit another CLAUDE.md line, bump dep, add script
  await write(template, {
    "scripts/build.ts": "export const build = 2;\n",
    "scripts/old.ts": null,
    "scripts/new.ts": "new\n",
    "CLAUDE.md": "# Rules\n\nline a\nline b\nline c TEMPLATE\n",
    "package.json": pkg({ template: { repo: template, ref: "main", commit: null } })
      .replace('"vitest": "^1.0.0"', '"vitest": "^2.0.0"')
      .replace('"check": "a"', '"check": "a", "fonts:sync": "f"'),
  });
  git(template, "add", "-A");
  git(template, "commit", "-q", "-m", "v2: tooling fixes");

  const plan = await planUpdate(client);
  // CLAUDE.md was edited here before the first update, so the base is the closest commit (v1)
  assert.match(plan.baseNote, /detected: closest template commit \(1 managed file\(s\) differ/);
  assert.deepEqual(plan.log.map((l) => l.replace(/^\w+ /, "")), ["v2: tooling fixes"]);
  const actions = Object.fromEntries(plan.files.map((f) => [f.path, f.action]));
  assert.deepEqual(actions, {
    "CLAUDE.md": "merge",
    "scripts/build.ts": "update",
    "scripts/new.ts": "add",
    "scripts/old.ts": "delete",
  });

  await applyPlan(client, plan);
  assert.equal(await readFile(join(client, "CLAUDE.md"), "utf8"), "# Rules\n\nline a CLIENT\nline b\nline c TEMPLATE\n");
  assert.equal(await readFile(join(client, "scripts/build.ts"), "utf8"), "export const build = 2;\n");
  await assert.rejects(readFile(join(client, "scripts/old.ts")));
  assert.equal(await readFile(join(client, "scripts/client-only.ts"), "utf8"), "mine\n", "client's own files under managed paths stay");
  assert.equal(await readFile(join(client, "src/app/page.tsx"), "utf8"), "client page\n", "unmanaged files stay");

  const merged = JSON.parse(await readFile(join(client, "package.json"), "utf8"));
  assert.equal(merged.name, "acme");
  assert.deepEqual(merged.scripts, { check: "a", "fonts:sync": "f", "client:task": "x" });
  assert.deepEqual(merged.devDependencies, { vitest: "^2.0.0" });
  assert.deepEqual(merged.dependencies, { zod: "^3" });
  assert.equal(merged.template.commit, git(template, "rev-parse", "HEAD").trim());

  // second run: recorded base, nothing left to do
  git(client, "add", "-A");
  git(client, "commit", "-q", "-m", "template update");
  const again = await planUpdate(client);
  assert.equal(again.baseNote, "recorded in package.json");
  // the client's own CLAUDE.md line is still there: reported as kept, nothing to write
  assert.deepEqual(again.files.map((f) => [f.path, f.action]), [["CLAUDE.md", "keep-local"]]);
  assert.equal(again.packageJson.content, null);
});

test("overlapping edits become conflicts with markers; local-only edits are kept", async () => {
  const { template, client } = await setup();
  await write(client, { "CLAUDE.md": "# Rules\n\nline a\nline b CLIENT\nline c\n", "figma-plugin/code.js": "v1 patched here\n" });
  git(client, "commit", "-qam", "client edits");
  await write(template, { "CLAUDE.md": "# Rules\n\nline a\nline b TEMPLATE\nline c\n" });
  git(template, "commit", "-qam", "v2");

  const plan = await planUpdate(client);
  const byPath = Object.fromEntries(plan.files.map((f) => [f.path, f]));
  assert.equal(byPath["CLAUDE.md"]?.action, "conflict");
  assert.match(String(byPath["CLAUDE.md"]?.content), /<<<<<<< this copy\nline b CLIENT\n=======\nline b TEMPLATE\n>>>>>>> template/);
  assert.equal(byPath["figma-plugin/code.js"]?.action, "keep-local");
});

test("mergePackageJson: three-way per entry", () => {
  const base = { scripts: { a: "1", b: "1" }, engines: { node: ">=20" } };
  const ours = { name: "acme", scripts: { a: "1", b: "mine", c: "client" }, engines: { node: ">=20" } };
  const theirs = { scripts: { a: "2", b: "2" }, engines: { node: ">=22" } };
  const { result, changes, conflicts } = mergePackageJson(ours, base, theirs, ["scripts", "engines"]);
  assert.deepEqual(result, { name: "acme", scripts: { a: "2", b: "mine", c: "client" }, engines: { node: ">=22" } });
  assert.deepEqual(changes, ["~ scripts.a", "~ engines.node"]);
  assert.equal(conflicts.length, 1);
  assert.match(conflicts[0] ?? "", /scripts\.b/);
});

test("a pristine copy finds its exact base, and an update of nothing only records it", async () => {
  const { template, client } = await setup();
  const plan = await planUpdate(client);
  assert.equal(plan.baseNote, "detected: template commit matching this copy's files");
  assert.deepEqual(plan.files, []);
  assert.match(plan.packageJson.content ?? "", new RegExp(`"commit": "${git(template, "rev-parse", "HEAD").trim()}"`));
});

test("executable bits follow the template: new hook scripts land executable, mode-only changes apply", async () => {
  const { template, client } = await setup();
  await write(template, { "scripts/hooks/new.sh": "#!/usr/bin/env bash\necho hi\n", "scripts/tokens/gen.ts": "gen\n" });
  await chmod(join(template, "scripts/hooks/new.sh"), 0o755);
  await chmod(join(template, "scripts/build.ts"), 0o755); // content unchanged, mode only
  git(template, "add", "-A");
  git(template, "commit", "-q", "-m", "v2: new hook");

  const plan = await planUpdate(client);
  const byPath = Object.fromEntries(plan.files.map((f) => [f.path, f]));
  assert.equal(byPath["scripts/hooks/new.sh"]?.action, "add");
  assert.equal(byPath["scripts/build.ts"]?.action, "update");
  assert.equal(byPath["scripts/build.ts"]?.note, "now executable");

  await applyPlan(client, plan);
  assert.ok((await stat(join(client, "scripts/hooks/new.sh"))).mode & 0o100, "new hook is executable");
  assert.ok((await stat(join(client, "scripts/build.ts"))).mode & 0o100, "mode-only change applied");
  assert.equal((await stat(join(client, "scripts/tokens/gen.ts"))).mode & 0o111, 0, "regular files stay non-executable");
  assert.match(formatPlan(plan, true), /pnpm tokens:build && pnpm fonts:sync/, "generator change asks to regenerate the CSS");

  git(client, "add", "-A");
  git(client, "commit", "-q", "-m", "template update");
  const again = await planUpdate(client);
  assert.deepEqual(again.files, [], "nothing left once modes match");
});
