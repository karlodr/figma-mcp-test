import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  formatFigmaApiError,
  getLocalVariables,
  isVariablesApiError,
  parseFigmaUrl,
} from "./client.js";
import {
  generateTokensCss,
  mapFigmaVariablesToTokens,
  summarizeTokens,
} from "./map-tokens.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

async function main() {
  const figmaUrl = process.argv[2] ?? process.env.FIGMA_FILE_KEY;
  if (!figmaUrl) {
    console.error("Usage: npm run figma:sync-tokens -- <figma-url-or-file-key>");
    process.exit(1);
  }

  const fileKey = figmaUrl.includes("figma.com")
    ? parseFigmaUrl(figmaUrl).fileKey
    : figmaUrl;

  console.log(`Fetching variables from Figma file: ${fileKey}`);

  try {
    const response = await getLocalVariables(fileKey);
    const tokens = mapFigmaVariablesToTokens(response);

    if (tokens.length === 0) {
      console.warn("No variables found in this file.");
      process.exit(0);
    }

    const css = generateTokensCss(tokens);
    const outputPath = join(ROOT, "src/styles/tokens.css");

    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, css, "utf8");

    console.log(`\n✓ Wrote ${outputPath}`);
    console.log(summarizeTokens(tokens));
  } catch (error) {
    if (isVariablesApiError(error)) {
      console.error("Variables API requires Figma Enterprise.\n");
      console.error("Use Figma MCP instead:");
      console.error("  1. Connect figma in Cursor Settings → Tools & MCP");
      console.error("  2. Run: npm run figma:sync-tokens-mcp\n");
      process.exit(1);
    }
    console.error(formatFigmaApiError(error));
    process.exit(1);
  }
}

main();
