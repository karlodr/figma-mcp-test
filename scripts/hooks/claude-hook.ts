/**
 * Claude Code hooks (wired in .claude/settings.json through scripts/hooks/*.sh).
 *
 *   post-edit  After Edit/Write: rebuild tokens.css when tokens/ changed;
 *              run ds:audit on the touched component. Exit 2 = feedback to Claude.
 *   stop       Before Claude finishes: run the full check suite once per change set.
 *              Exit 2 = Claude must fix the failures before stopping.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { auditComponent, formatFindings } from "../ds/audit.js";
import { buildTokensCss, loadConfig, loadTokens } from "../tokens/build.js";
import { fontNeeds, fontReports, renderFontsCss } from "../tokens/fonts.js";

const ROOT = join(import.meta.dirname, "../..");
const CACHE = join(ROOT, ".cache/claude-hooks/last-green");
const WATCHED = ["src", "tokens", "scripts", "figma-plugin", ".storybook", "public", "package.json", "design-system.components"];

type HookInput = {
  tool_input?: { file_path?: string };
  tool_response?: { filePath?: string };
  stop_hook_active?: boolean;
};

async function readStdin(): Promise<HookInput> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? (JSON.parse(text) as HookInput) : {};
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

function nodeMajor(): number {
  return Number(process.versions.node.split(".")[0]);
}

async function postEdit(input: HookInput) {
  const file = input.tool_input?.file_path ?? input.tool_response?.filePath;
  if (!file) return;
  const rel = relative(ROOT, file);

  if (rel.startsWith(`tokens${sep}`) && rel.endsWith(".json")) {
    if (nodeMajor() < 22) {
      fail(`tokens.css was not rebuilt: Node ${process.versions.node} is too old (needs 22+). Ask the user to run \`nvm use\` or \`nvm alias default 24\`.`);
    }
    try {
      const config = await loadConfig();
      const css = await buildTokensCss(config);
      const out = join(ROOT, config.output);
      if ((await readFile(out, "utf8").catch(() => "")) !== css) await writeFile(out, css);
      // Font families may have changed too: regenerate fonts.css (offline, from public/fonts/).
      const fonts = renderFontsCss(await fontReports(fontNeeds(await loadTokens(config))));
      const fontsOut = join(ROOT, "src/styles/fonts.css");
      if ((await readFile(fontsOut, "utf8").catch(() => "")) !== fonts) await writeFile(fontsOut, fonts);
    } catch (error) {
      fail(`Token build failed after editing ${rel}:\n${error instanceof Error ? error.message : String(error)}`);
    }
    return;
  }

  const match = rel.match(/^src[\\/]components[\\/]([A-Z][A-Za-z0-9]*)[\\/].+\.tsx?$/);
  if (match) {
    const findings = await auditComponent(join(ROOT, "src/components", match[1] ?? ""));
    if (findings.some((f) => f.severity === "error")) {
      fail(`ds:audit found problems in ${match[1]}:\n${formatFindings(findings)}`);
    }
  }
}

function git(args: string[]): string {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return result.status === 0 ? result.stdout : "";
}

/** Hash of every uncommitted change under the watched paths (tracked diff + untracked contents). */
async function fingerprint(): Promise<string | null> {
  const status = git(["status", "--porcelain=v1", "-uall", "--", ...WATCHED]);
  if (!status.trim()) return null;
  const hash = createHash("sha256").update(status).update(git(["diff", "HEAD", "--", ...WATCHED]));
  for (const line of status.split("\n")) {
    if (!line.startsWith("??")) continue;
    const path = line.slice(3).trim();
    hash.update(path).update(await readFile(join(ROOT, path)).catch(() => Buffer.alloc(0)));
  }
  return hash.digest("hex");
}

const STEPS: { name: string; command: string; args: string[] }[] = [
  { name: "tokens:check", command: "node_modules/.bin/tsx", args: ["scripts/tokens/build.ts", "--check"] },
  { name: "fonts:check", command: "node_modules/.bin/tsx", args: ["scripts/tokens/fonts.ts", "--check"] },
  { name: "typecheck", command: "node_modules/.bin/tsc", args: ["--noEmit"] },
  { name: "lint", command: "node_modules/.bin/eslint", args: ["."] },
  { name: "ds:audit", command: "node_modules/.bin/tsx", args: ["scripts/ds/audit.ts"] },
  { name: "test", command: "node_modules/.bin/vitest", args: ["run"] },
  { name: "test:scripts", command: "node_modules/.bin/tsx", args: ["--test", "scripts/**/*.test.ts"] },
];

async function stop(input: HookInput) {
  if (input.stop_hook_active) return; // already blocked once this turn: don't loop
  const print = await fingerprint();
  if (!print) return; // nothing uncommitted in watched paths
  if ((await readFile(CACHE, "utf8").catch(() => "")) === print) return; // already green

  if (nodeMajor() < 22) {
    fail(`Checks skipped: Node ${process.versions.node} is too old (needs 22+). Tell the user to run \`nvm use\` (or \`nvm alias default 24\`).`);
  }

  for (const step of STEPS) {
    const result = spawnSync(step.command, step.args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, CI: "1" } });
    if (result.status !== 0) {
      const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n").slice(-40).join("\n");
      fail(`\`pnpm ${step.name}\` failed. Fix it before finishing (or tell the user why it can't be fixed):\n${output}`);
    }
  }

  await mkdir(join(ROOT, ".cache/claude-hooks"), { recursive: true });
  await writeFile(CACHE, print);
}

const mode = process.argv[2];
const input = await readStdin();
if (mode === "post-edit") await postEdit(input);
else if (mode === "stop") await stop(input);
else fail(`Unknown hook mode "${mode}"`);
