import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateTokensCss,
  mapMcpVariableDefsToTokens,
  summarizeTokens,
  type McpVariableDefs,
} from "./map-tokens.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

export type ApplyVariableCacheOptions = {
  root?: string;
  fileKey?: string;
  fileName?: string;
};

export type ApplyVariableCacheResult = {
  success: boolean;
  message: string;
  tokenCount?: number;
};

export function getVariableCachePath(root: string): string {
  return join(root, ".cache/figma/variables.json");
}

export async function applyVariableCache(
  options: ApplyVariableCacheOptions = {},
): Promise<ApplyVariableCacheResult> {
  const root = options.root ?? ROOT;
  const cachePath = getVariableCachePath(root);

  let raw: string;
  try {
    raw = await readFile(cachePath, "utf8");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return {
        success: false,
        message:
          "Missing .cache/figma/variables.json — MCP agent must write merged variable defs before apply.",
      };
    }
    throw error;
  }

  const parsed = JSON.parse(raw) as unknown;
  const defs = normalizeVariableCache(parsed);

  if (Object.keys(defs).length === 0) {
    return {
      success: false,
      message: "Variable cache is empty — no Figma variables to map.",
    };
  }

  const tokens = mapMcpVariableDefsToTokens(defs);
  const css = generateTokensCss(tokens, {
    fileKey: options.fileKey ?? process.env.FIGMA_FILE_KEY,
    fileName: options.fileName,
  });

  const outputPath = join(root, "src/styles/tokens.css");
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, css, "utf8");

  return {
    success: true,
    message: `Wrote src/styles/tokens.css (${tokens.length} variables)\n${summarizeTokens(tokens)}`,
    tokenCount: tokens.length,
  };
}

function normalizeVariableCache(parsed: unknown): McpVariableDefs {
  if (!parsed || typeof parsed !== "object") {
    return {};
  }

  if ("variables" in parsed && parsed.variables && typeof parsed.variables === "object") {
    return flattenVariableRecord(parsed.variables as Record<string, unknown>);
  }

  return flattenVariableRecord(parsed as Record<string, unknown>);
}

function flattenVariableRecord(record: Record<string, unknown>): McpVariableDefs {
  const defs: McpVariableDefs = {};

  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string" || typeof value === "number") {
      defs[key] = value;
      continue;
    }

    if (value && typeof value === "object" && "value" in value) {
      const nested = value as { value?: unknown };
      if (typeof nested.value === "string" || typeof nested.value === "number") {
        defs[key] = nested.value;
      }
    }
  }

  return defs;
}

async function main() {
  const result = await applyVariableCache({
    fileKey: process.env.FIGMA_FILE_KEY,
  });

  if (result.success) {
    console.log(`✓ ${result.message}`);
    process.exit(0);
  }

  console.error(`✗ ${result.message}`);
  process.exit(1);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  main();
}
