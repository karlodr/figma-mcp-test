import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

type Status = "ok" | "warn" | "fail";

type Check = {
  status: Status;
  label: string;
  detail: string;
};

const ROOT = process.cwd();
const COLOR_ENABLED = !["1", "true"].includes((process.env.NO_COLOR ?? "").toLowerCase());
const ANSI = {
  green: "\u001b[32m",
  yellow: "\u001b[33m",
  red: "\u001b[31m",
  reset: "\u001b[0m",
};

function color(text: string, status: Status): string {
  if (!COLOR_ENABLED) return text;
  if (status === "ok") return `${ANSI.green}${text}${ANSI.reset}`;
  if (status === "warn") return `${ANSI.yellow}${text}${ANSI.reset}`;
  return `${ANSI.red}${text}${ANSI.reset}`;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

function parseEnv(contents: string): Record<string, string> {
  const env: Record<string, string> = {};

  for (const line of contents.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;

    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    env[key] = value;
  }

  return env;
}

function check(status: Status, label: string, detail: string): Check {
  return { status, label, detail };
}

async function checkEnvLocal(): Promise<{ checks: Check[]; env: Record<string, string> }> {
  const envPath = join(ROOT, ".env.local");
  const raw = await readOptional(envPath);

  if (!raw) {
    return {
      env: {},
      checks: [
        check("fail", ".env.local", "Missing. Copy .env.example to .env.local and add required keys."),
        check("fail", "CURSOR_API_KEY", "Missing because .env.local was not found."),
        check("warn", "FIGMA_FILE_KEY", "Missing. ds:init can prompt for a Figma file URL."),
        check("warn", "FIGMA_ACCESS_TOKEN", "Optional. Only needed for REST component catalog discovery."),
      ],
    };
  }

  const env = parseEnv(raw);

  return {
    env,
    checks: [
      check("ok", ".env.local", "Found."),
      env.CURSOR_API_KEY
        ? check("ok", "CURSOR_API_KEY", "Found. Required for Cursor SDK automation.")
        : check("fail", "CURSOR_API_KEY", "Missing. Required for token sync and component generation."),
      env.FIGMA_FILE_KEY
        ? check("ok", "FIGMA_FILE_KEY", "Found. ds:init can skip the Figma URL prompt.")
        : check("warn", "FIGMA_FILE_KEY", "Missing. ds:init will prompt for a Figma file URL."),
      env.FIGMA_ACCESS_TOKEN
        ? check("ok", "FIGMA_ACCESS_TOKEN", "Found. Optional REST discovery is available.")
        : check("warn", "FIGMA_ACCESS_TOKEN", "Missing. Optional; Figma MCP flow still works without it."),
    ],
  };
}

async function checkFigmaMcp(): Promise<Check> {
  const path = join(ROOT, ".cursor/mcp.json");

  if (!(await exists(path))) {
    return check("fail", "Figma MCP", "Missing .cursor/mcp.json. Connect Figma in Cursor Settings -> Tools & MCP.");
  }

  const raw = await readOptional(path);
  if (!raw) {
    return check("fail", "Figma MCP", "Could not read .cursor/mcp.json.");
  }

  try {
    const parsed = JSON.parse(raw) as {
      mcpServers?: Record<string, { url?: string; command?: string }>;
    };
    const figma = parsed.mcpServers?.figma;

    if (!figma) {
      return check("fail", "Figma MCP", "No figma server entry found in .cursor/mcp.json.");
    }

    if (figma.url?.includes("mcp.figma.com") || figma.command) {
      return check("ok", "Figma MCP", "Configured in .cursor/mcp.json. OAuth/live access is confirmed during MCP tool calls.");
    }

    return check("warn", "Figma MCP", "Figma entry exists, but it does not look like the official Figma MCP config.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    return check("fail", "Figma MCP", `Could not parse .cursor/mcp.json: ${message}`);
  }
}

function symbol(status: Status): string {
  if (status === "ok") return "✓";
  if (status === "warn") return "!";
  return "✗";
}

function label(status: Status): string {
  if (status === "ok") return "OK";
  if (status === "warn") return "WARN";
  return "MISSING";
}

async function main(): Promise<void> {
  const env = await checkEnvLocal();
  const checks = [...env.checks, await checkFigmaMcp()];

  console.log("Design system prerequisites\n");

  for (const item of checks) {
    const marker = color(symbol(item.status), item.status);
    const statusLabel = color(label(item.status).padEnd(7), item.status);
    console.log(`${marker} ${statusLabel} ${item.label}: ${item.detail}`);
  }

  const failures = checks.filter((item) => item.status === "fail").length;
  const warnings = checks.filter((item) => item.status === "warn").length;
  const summaryStatus: Status = failures === 0 ? "ok" : "fail";
  console.log(`\n${color(symbol(summaryStatus), summaryStatus)} Summary: ${failures} missing required, ${warnings} warning(s).`);

  process.exit(failures > 0 ? 1 : 0);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${color("✗", "fail")} Prerequisite check crashed: ${message}`);
  process.exit(1);
});
