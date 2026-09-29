import { access, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { loadComponentMap } from "./figma/component-map.js";

type Severity = "pass" | "warn" | "fail";

type CheckResult = {
  severity: Severity;
  label: string;
  detail: string;
};

const ROOT = process.cwd();

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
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

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

function result(severity: Severity, label: string, detail: string): CheckResult {
  return { severity, label, detail };
}

async function checkFigmaMcpConfig(): Promise<CheckResult> {
  const raw = await readOptional(join(ROOT, ".cursor/mcp.json"));

  if (!raw) {
    return result(
      "fail",
      "Figma MCP config",
      "Missing .cursor/mcp.json. Connect Figma in Cursor Settings -> Tools & MCP.",
    );
  }

  try {
    const parsed = JSON.parse(raw) as {
      mcpServers?: Record<string, { url?: string; command?: string; headers?: Record<string, string> }>;
    };
    const figma = parsed.mcpServers?.figma;

    if (!figma) {
      return result(
        "fail",
        "Figma MCP config",
        "No figma server found in .cursor/mcp.json. Connect Figma in Cursor Settings -> Tools & MCP.",
      );
    }

    if (figma.url?.includes("mcp.figma.com") || figma.command) {
      return result(
        "pass",
        "Figma MCP config",
        "Found figma MCP server config. OAuth/live access is verified when Cursor runs Figma MCP tools.",
      );
    }

    return result(
      "warn",
      "Figma MCP config",
      "Found figma MCP entry, but it does not look like the official Figma MCP URL/config.",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    return result("fail", "Figma MCP config", `Could not parse .cursor/mcp.json: ${message}`);
  }
}

async function checkEnv(): Promise<CheckResult[]> {
  const envPath = join(ROOT, ".env.local");
  const raw = await readOptional(envPath);

  if (!raw) {
    return [
      result("fail", ".env.local", "Missing .env.local. Create it from .env.example and add CURSOR_API_KEY."),
    ];
  }

  const env = parseEnv(raw);
  const checks: CheckResult[] = [];

  checks.push(
    env.CURSOR_API_KEY
      ? result("pass", "CURSOR_API_KEY", "Present in .env.local.")
      : result("fail", "CURSOR_API_KEY", "Missing. Token sync and component generation need Cursor SDK access."),
  );

  checks.push(
    env.FIGMA_FILE_KEY
      ? result("pass", "FIGMA_FILE_KEY", "Present in .env.local.")
      : result("warn", "FIGMA_FILE_KEY", "Missing. ds:init will prompt for a Figma file URL."),
  );

  return checks;
}

async function checkVariableCache(): Promise<CheckResult> {
  const cachePath = join(ROOT, ".cache/figma/variables.json");
  const raw = await readOptional(cachePath);

  if (!raw) {
    return result(
      "fail",
      "Figma variable cache",
      "Missing .cache/figma/variables.json. Run npm run figma:sync-tokens-mcp or npm run ds:init.",
    );
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    const variables =
      parsed && typeof parsed === "object" && "variables" in parsed
        ? (parsed as { variables?: unknown }).variables
        : parsed;
    const count = variables && typeof variables === "object" ? Object.keys(variables).length : 0;

    return count > 0
      ? result("pass", "Figma variable cache", `${count} variable definitions found.`)
      : result("fail", "Figma variable cache", "Cache exists but is empty.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    return result("fail", "Figma variable cache", `Could not parse variables.json: ${message}`);
  }
}

async function checkTokensCss(): Promise<CheckResult[]> {
  const tokensPath = join(ROOT, "src/styles/tokens.css");
  const css = await readOptional(tokensPath);

  if (!css) {
    return [
      result("fail", "tokens.css", "Missing src/styles/tokens.css. Run npm run figma:sync-tokens-mcp or npm run ds:init."),
    ];
  }

  const checks: CheckResult[] = [
    css.includes("@layer base")
      ? result("pass", "tokens.css @layer base", "Found shadcn base token layer.")
      : result("fail", "tokens.css @layer base", "Missing @layer base shadcn variables."),
    css.includes("@theme")
      ? result("pass", "tokens.css @theme", "Found Tailwind v4 theme block.")
      : result("fail", "tokens.css @theme", "Missing @theme block."),
    css.includes("--background:") && css.includes("--foreground:")
      ? result("pass", "shadcn aliases", "Found background/foreground aliases.")
      : result("fail", "shadcn aliases", "Missing expected shadcn aliases."),
    /@utility\s+text-[\w-]+\s*\{/.test(css)
      ? result("pass", "typography utilities", "Found generated @utility text-* classes.")
      : result("fail", "typography utilities", "Missing generated @utility text-* classes."),
  ];

  if (/Fixture variables|Starter tokens|fixture/i.test(css)) {
    checks.push(
      result(
        "warn",
        "sample token marker",
        "tokens.css appears to contain fixture or starter data. Sync real Figma variables before building production components.",
      ),
    );
  } else {
    checks.push(result("pass", "sample token marker", "No fixture/starter marker found in tokens.css."));
  }

  return checks;
}

async function checkStorybook(): Promise<CheckResult> {
  const main = await exists(join(ROOT, ".storybook/main.ts"));
  const preview = await exists(join(ROOT, ".storybook/preview.ts"));

  return main && preview
    ? result("pass", "Storybook config", "Found .storybook/main.ts and .storybook/preview.ts.")
    : result("fail", "Storybook config", "Missing Storybook config files.");
}

async function checkComponents(): Promise<CheckResult[]> {
  const componentsDir = join(ROOT, "src/components");

  if (!(await exists(componentsDir))) {
    return [
      result("warn", "generated components", "No src/components directory yet. Generate components with npm run ds:init."),
    ];
  }

  const checks: CheckResult[] = [];
  checks.push(
    await exists(join(componentsDir, "index.ts"))
      ? result("pass", "component barrel", "Found src/components/index.ts.")
      : result("fail", "component barrel", "Missing src/components/index.ts."),
  );

  const entries = await readdir(componentsDir);
  const componentDirs: string[] = [];

  for (const entry of entries) {
    const entryPath = join(componentsDir, entry);
    if ((await stat(entryPath)).isDirectory()) {
      componentDirs.push(entry);
    }
  }

  checks.push(
    componentDirs.length > 0
      ? result("pass", "generated components", `${componentDirs.length} component directories found.`)
      : result("warn", "generated components", "No component directories generated yet."),
  );

  return checks;
}

async function checkComponentMap(): Promise<CheckResult> {
  const envRaw = await readOptional(join(ROOT, ".env.local"));
  const env = envRaw ? parseEnv(envRaw) : {};
  const map = await loadComponentMap(ROOT, env.FIGMA_FILE_KEY);

  if (!map.exists) {
    return result(
      "warn",
      "component manifest",
      "Missing design-system.components. ds:init will use manual component name/link prompts.",
    );
  }

  if (map.errors.length > 0) {
    return result("fail", "component manifest", map.errors.join(" "));
  }

  if (map.entries.length === 0) {
    return result("warn", "component manifest", "design-system.components exists but has no component entries.");
  }

  return result("pass", "component manifest", `${map.entries.length} mapped component(s) found.`);
}

function icon(severity: Severity): string {
  if (severity === "pass") return "PASS";
  if (severity === "warn") return "WARN";
  return "FAIL";
}

async function main(): Promise<void> {
  const checks = [
    ...(await checkEnv()),
    await checkFigmaMcpConfig(),
    await checkVariableCache(),
    ...(await checkTokensCss()),
    await checkComponentMap(),
    await checkStorybook(),
    ...(await checkComponents()),
  ];

  console.log("Design system scaffold doctor\n");

  for (const check of checks) {
    console.log(`${icon(check.severity)} ${check.label}: ${check.detail}`);
  }

  const failures = checks.filter((check) => check.severity === "fail").length;
  const warnings = checks.filter((check) => check.severity === "warn").length;

  console.log(`\nSummary: ${failures} failed, ${warnings} warning(s), ${checks.length - failures - warnings} passed.`);
  process.exitCode = failures > 0 ? 1 : 0;
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`FAIL ds:doctor crashed: ${message}`);
  process.exitCode = 1;
});
