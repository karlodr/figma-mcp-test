/**
 * pnpm ds:doctor          → check the machine and the project setup, explain each problem
 * pnpm ds:doctor --json   → the same, for the agent (/doctor)
 * pnpm ds:doctor --fix    → also apply the safe fixes: make hook scripts executable,
 *                           regenerate tokens.css / fonts.css when they're stale
 *
 * Exit 1 when a check fails (warnings don't fail).
 */
import { execFile } from "node:child_process";
import { access, chmod, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { parseFigmaUrl } from "../figma/url.js";
import { buildTokensCss, loadConfig, loadTokens } from "../tokens/build.js";
import { fontNeeds, fontReports, renderFontsCss } from "../tokens/fonts.js";

const ROOT = join(import.meta.dirname, "../..");
const run = promisify(execFile);

export type CheckStatus = "ok" | "warn" | "fail";
export type Check = { id: string; label: string; status: CheckStatus; detail: string; fix?: string; fixed?: boolean };

// --- pure checks (unit tested) ---------------------------------------------------------

const major = (version: string) => Number(version.replace(/^v/, "").split(".")[0]);

export function checkNode(current: string, engines: string | undefined, nvmrc: string | undefined): Check {
  const required = Number(engines?.match(/(\d+)/)?.[1] ?? 0);
  const pinned = nvmrc ? major(nvmrc.trim()) : undefined;
  const have = major(current);
  if (have < required) {
    return {
      id: "node", label: "Node.js", status: "fail",
      detail: `Node ${current} is older than the required ${engines}. pnpm refuses to run scripts.`,
      fix: pinned ? `nvm install ${pinned} && nvm alias default ${pinned}, then restart the terminal and Claude Code` : `Install Node ${required}+`,
    };
  }
  if (pinned && have !== pinned) {
    return {
      id: "node", label: "Node.js", status: "warn",
      detail: `Node ${current} works, but .nvmrc pins ${pinned}. Hooks use the .nvmrc version through nvm.`,
      fix: `nvm alias default ${pinned}`,
    };
  }
  return { id: "node", label: "Node.js", status: "ok", detail: current };
}

export function checkPnpm(current: string | null, packageManager: string | undefined): Check {
  const wanted = packageManager?.match(/^pnpm@(.+)$/)?.[1];
  if (!current) return { id: "pnpm", label: "pnpm", status: "fail", detail: "pnpm isn't installed.", fix: "corepack enable (pnpm comes with Node through corepack)" };
  if (wanted && major(current) !== major(wanted)) {
    return { id: "pnpm", label: "pnpm", status: "warn", detail: `pnpm ${current}, the project uses ${wanted}.`, fix: "corepack enable, so the packageManager version is used" };
  }
  return { id: "pnpm", label: "pnpm", status: "ok", detail: current };
}

export function checkHookModes(files: { name: string; mode: number }[]): Check {
  const notExecutable = files.filter((f) => f.name.endsWith(".sh") && !(f.mode & 0o100)).map((f) => f.name);
  if (notExecutable.length) {
    return {
      id: "hooks", label: "Claude Code hooks", status: "fail",
      detail: `Not executable, so the hooks fail: ${notExecutable.join(", ")}.`,
      fix: "chmod +x scripts/hooks/*.sh (ds:doctor --fix does it)",
    };
  }
  return { id: "hooks", label: "Claude Code hooks", status: "ok", detail: `${files.filter((f) => f.name.endsWith(".sh")).length} hook scripts executable` };
}

export function checkEnv(env: string | null, figmaFile: string | null): Check {
  if (!figmaFile) return { id: "env", label: ".env.local", status: "ok", detail: "No Figma file set yet (set by /setup-client)." };
  const expected = parseFigmaUrl(figmaFile).fileKey;
  const key = env?.match(/^FIGMA_FILE_KEY=(.*)$/m)?.[1]?.trim();
  if (!env) return { id: "env", label: ".env.local", status: "warn", detail: ".env.local is missing (it's per machine, git-ignored).", fix: "Re-run /setup-client with the same name and Figma URL; it recreates .env.local" };
  if (key !== expected) return { id: "env", label: ".env.local", status: "warn", detail: `FIGMA_FILE_KEY is "${key ?? ""}", package.json's Figma file is ${expected}.`, fix: `Set FIGMA_FILE_KEY=${expected} in .env.local` };
  return { id: "env", label: ".env.local", status: "ok", detail: `FIGMA_FILE_KEY=${expected}` };
}

export function summarize(checks: Check[]): { fails: number; warns: number } {
  return {
    fails: checks.filter((c) => c.status === "fail" && !c.fixed).length,
    warns: checks.filter((c) => c.status === "warn" && !c.fixed).length,
  };
}

// --- environment probes ----------------------------------------------------------------

const exists = (path: string) => access(path).then(() => true, () => false);
const read = (path: string) => readFile(join(ROOT, path), "utf8").catch(() => null);

async function pnpmVersion(): Promise<string | null> {
  try {
    return (await run("pnpm", ["--version"], { cwd: ROOT })).stdout.trim();
  } catch {
    return null;
  }
}

async function checkDependencies(): Promise<Check> {
  const installed = await stat(join(ROOT, "node_modules/.modules.yaml")).catch(() => null);
  if (!installed) return { id: "deps", label: "Dependencies", status: "fail", detail: "node_modules is missing.", fix: "pnpm install" };
  const lock = await stat(join(ROOT, "pnpm-lock.yaml")).catch(() => null);
  if (lock && lock.mtimeMs > installed.mtimeMs + 1000) {
    return { id: "deps", label: "Dependencies", status: "warn", detail: "pnpm-lock.yaml changed since the last install (e.g. after a template update or git pull).", fix: "pnpm install" };
  }
  return { id: "deps", label: "Dependencies", status: "ok", detail: "installed" };
}

async function checkGenerated(fix: boolean): Promise<Check[]> {
  const checks: Check[] = [];
  try {
    const config = await loadConfig();
    const css = await buildTokensCss(config);
    const path = join(ROOT, config.output);
    const stale = (await readFile(path, "utf8").catch(() => "")) !== css;
    const check: Check = stale
      ? { id: "tokens", label: "tokens.css", status: "fail", detail: "Out of date with tokens/*.tokens.json, so pnpm check fails.", fix: "pnpm tokens:build (ds:doctor --fix does it)" }
      : { id: "tokens", label: "tokens.css", status: "ok", detail: "up to date" };
    if (stale && fix) {
      await writeFile(path, css);
      check.fixed = true;
    }
    checks.push(check);

    const fontsPath = join(ROOT, "src/styles/fonts.css");
    const fontsCss = renderFontsCss(await fontReports(fontNeeds(await loadTokens(config))));
    const fontsStale = (await readFile(fontsPath, "utf8").catch(() => "")) !== fontsCss;
    const fontsCheck: Check = fontsStale
      ? { id: "fonts", label: "fonts.css", status: "fail", detail: "Out of date with the tokens or public/fonts/.", fix: "pnpm fonts:sync (ds:doctor --fix does it)" }
      : { id: "fonts", label: "fonts.css", status: "ok", detail: "up to date" };
    if (fontsStale && fix) {
      await writeFile(fontsPath, fontsCss);
      fontsCheck.fixed = true;
    }
    checks.push(fontsCheck);
  } catch (error) {
    checks.push({
      id: "tokens", label: "Tokens", status: "fail",
      detail: `The tokens don't build: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
      fix: "/sync-tokens (fix the reference or register the collection in tokens/tokens.config.json)",
    });
  }
  return checks;
}

async function checkChromium(): Promise<Check> {
  try {
    const { chromium } = await import("playwright");
    if (await exists(chromium.executablePath())) return { id: "chromium", label: "Chromium (ds:visual)", status: "ok", detail: "installed" };
  } catch {
    // playwright not installed: covered by the dependency check
  }
  return {
    id: "chromium", label: "Chromium (ds:visual)", status: "warn",
    detail: "Not installed. Only needed to compare components with Figma.",
    fix: "pnpm exec playwright install chromium",
  };
}

async function checkGit(): Promise<Check> {
  try {
    const { stdout } = await run("git", ["status", "--porcelain"], { cwd: ROOT });
    const changed = stdout.split("\n").filter(Boolean).length;
    return { id: "git", label: "Git", status: "ok", detail: changed ? `${changed} uncommitted change(s)` : "clean" };
  } catch {
    return { id: "git", label: "Git", status: "warn", detail: "Not a git repository. /update-template and the Stop hook need git.", fix: "git init && git add -A && git commit -m \"Initial commit\"" };
  }
}

async function checkTemplate(pkg: { template?: { repo?: string; commit?: string | null }; designSystem?: { client?: string | null } }): Promise<Check> {
  if (!pkg.template?.repo) return { id: "template", label: "Template link", status: "warn", detail: 'package.json has no "template.repo", so /update-template can\'t pull fixes.' };
  if (pkg.designSystem?.client && !pkg.template.commit) {
    return { id: "template", label: "Template link", status: "warn", detail: "The template commit this copy came from isn't recorded.", fix: "pnpm template:update --apply, then commit" };
  }
  return { id: "template", label: "Template link", status: "ok", detail: pkg.template.commit ? `at ${pkg.template.commit.slice(0, 7)}` : pkg.template.repo };
}

export async function runChecks(fix = false): Promise<Check[]> {
  const pkg = JSON.parse((await read("package.json")) ?? "{}") as {
    engines?: { node?: string };
    packageManager?: string;
    designSystem?: { client?: string | null; figmaFile?: string | null };
    template?: { repo?: string; commit?: string | null };
  };
  const checks: Check[] = [
    checkNode(process.version, pkg.engines?.node, (await read(".nvmrc")) ?? undefined),
    checkPnpm(await pnpmVersion(), pkg.packageManager),
    await checkDependencies(),
  ];

  const hooksDir = join(ROOT, "scripts/hooks");
  const hookFiles = await Promise.all(
    (await readdir(hooksDir)).map(async (name) => ({ name, mode: (await stat(join(hooksDir, name))).mode })),
  );
  const hooks = checkHookModes(hookFiles);
  if (hooks.status === "fail" && fix) {
    for (const f of hookFiles.filter((h) => h.name.endsWith(".sh"))) await chmod(join(hooksDir, f.name), 0o755);
    hooks.fixed = true;
  }
  checks.push(hooks);

  checks.push(...(await checkGenerated(fix)));
  checks.push(checkEnv(await read(".env.local"), pkg.designSystem?.figmaFile ?? null));
  checks.push(await checkChromium());
  checks.push(await checkGit());
  checks.push(await checkTemplate(pkg));
  checks.push(
    (await exists(join(ROOT, "figma-plugin/manifest.json")))
      ? { id: "plugin", label: "Figma plugin", status: "ok", detail: "figma-plugin/manifest.json (import it once per machine in Figma desktop)" }
      : { id: "plugin", label: "Figma plugin", status: "fail", detail: "figma-plugin/manifest.json is missing.", fix: "pnpm template:update --apply restores it" },
  );
  return checks;
}

async function main() {
  const fix = process.argv.includes("--fix");
  const checks = await runChecks(fix);
  const { fails, warns } = summarize(checks);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ checks, fails, warns }, null, 2));
  } else {
    const icon = { ok: "✓", warn: "!", fail: "✗" } as const;
    for (const c of checks) {
      console.log(`${c.fixed ? "✓" : icon[c.status]} ${c.label.padEnd(22)} ${c.fixed ? `fixed (${c.detail})` : c.detail}`);
      if (c.fix && !c.fixed && c.status !== "ok") console.log(`  ${"".padEnd(22)} fix: ${c.fix}`);
    }
    console.log(`\n${fails ? `${fails} problem(s)` : "No problems"}${warns ? `, ${warns} warning(s)` : ""}.`);
  }
  if (fails) process.exit(1);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
