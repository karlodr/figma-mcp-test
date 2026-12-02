/**
 * pnpm tokens:build          → regenerate src/styles/tokens.css from tokens/*.tokens.json
 * pnpm tokens:build --check  → fail if tokens.css is out of date (for CI / hooks)
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import StyleDictionary from "style-dictionary";

import { cssVarName, renderTailwindV4, type FlatToken, type TokensConfig } from "./tailwind-v4.js";

export const ROOT = join(import.meta.dirname, "../..");
const TOKENS_DIR = join(ROOT, "tokens");

type FigmaExtensions = { modes?: Record<string, unknown>; file?: string };

function figmaExtensions(node: unknown): FigmaExtensions | undefined {
  if (typeof node !== "object" || node === null) return undefined;
  const extensions = (node as { $extensions?: Record<string, unknown> }).$extensions;
  return extensions?.["com.figma"] as FigmaExtensions | undefined;
}

export async function loadConfig(tokensDir: string = TOKENS_DIR): Promise<TokensConfig> {
  return JSON.parse(await readFile(join(tokensDir, "tokens.config.json"), "utf8")) as TokensConfig;
}

/** Loads every token with references resolved (`value`) and as written (`original`). */
export async function loadTokens(config: TokensConfig, tokensDir: string = TOKENS_DIR): Promise<FlatToken[]> {
  const sd = new StyleDictionary({
    source: [join(tokensDir, "**/*.tokens.json")],
    usesDtcg: true,
    log: { verbosity: "silent", warnings: "error", errors: { brokenReferences: "throw" } },
    hooks: {
      transforms: {
        "name/tokens-config": {
          type: "name",
          transform: (token) => cssVarName(token.path, config).slice(2),
        },
      },
    },
    platforms: { css: { transforms: ["name/tokens-config"] } },
  });

  const { allTokens } = await sd.getPlatformTokens("css");

  return allTokens.map((token) => ({
    path: token.path,
    type: token.$type,
    value: token.$value,
    original: token.original.$value,
    // Style Dictionary also resolves references inside $extensions, so read
    // mode values from the original token to keep them as {references}.
    modes: figmaExtensions(token.original)?.modes,
  }));
}

export async function buildTokensCss(
  config: TokensConfig,
  tokensDir: string = TOKENS_DIR,
): Promise<string> {
  const flat = await loadTokens(config, tokensDir);
  return renderTailwindV4(flat, config, { source: await figmaSources(tokensDir) });
}

/** The Figma plugin records the source file name on each collection's root group. */
async function figmaSources(tokensDir: string): Promise<string | undefined> {
  const sources = new Set<string>();
  const files = await readdir(tokensDir, { recursive: true });
  for (const file of files.filter((f) => f.endsWith(".tokens.json")).sort()) {
    const json = JSON.parse(await readFile(join(tokensDir, file), "utf8")) as Record<string, unknown>;
    for (const collection of Object.values(json)) {
      const source = figmaExtensions(collection)?.file;
      if (source) sources.add(source);
    }
  }
  return sources.size > 0 ? [...sources].join(", ") : undefined;
}

async function main() {
  const check = process.argv.includes("--check");
  const config = await loadConfig();
  const outputPath = join(ROOT, config.output);
  const css = await buildTokensCss(config);
  const current = await readFile(outputPath, "utf8").catch(() => "");
  const label = relative(ROOT, outputPath);

  if (check) {
    if (current !== css) {
      console.error(`✗ ${label} is out of date. Run \`pnpm tokens:build\`.`);
      process.exit(1);
    }
    console.log(`✓ ${label} is up to date.`);
    return;
  }

  if (current === css) {
    console.log(`✓ ${label} unchanged.`);
    return;
  }
  await writeFile(outputPath, css);
  console.log(`✓ Wrote ${label}`);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
