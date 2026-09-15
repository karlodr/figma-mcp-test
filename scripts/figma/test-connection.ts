import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  formatFigmaApiError,
  getFile,
  getLocalVariables,
  isVariablesApiError,
  parseFigmaUrl,
} from "./client.js";
import { getEffectiveToken, isPlaceholderToken } from "./env-local.js";
import { mapFigmaVariablesToTokens, summarizeTokens } from "./map-tokens.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

async function main() {
  const input = process.argv[2] ?? process.env.FIGMA_FILE_KEY;

  console.log("Figma REST API connection test\n");

  const token = getEffectiveToken();
  if (!token) {
    console.log("No REST token configured (this is fine if you use Figma MCP only).");
    console.log("\nTo test REST API, add FIGMA_ACCESS_TOKEN to .env.local");
    console.log("Or run: npm run ds:init and choose MCP-only mode\n");
    process.exit(0);
  }

  if (isPlaceholderToken(process.env.FIGMA_ACCESS_TOKEN)) {
    console.error("✗ Token is a placeholder — paste your real token in .env.local\n");
    process.exit(1);
  }

  try {
    console.log(`✓ Token found (${token.slice(0, 8)}...)`);

    if (!input) {
      console.log("\nNo file specified. Set FIGMA_FILE_KEY or pass a Figma URL:");
      console.log("  npm run figma:test -- https://www.figma.com/design/ABC123/...");
      process.exit(0);
    }

    const fileKey = input.includes("figma.com")
      ? parseFigmaUrl(input).fileKey
      : input;

    console.log(`\nFetching file metadata: ${fileKey}`);
    const file = await getFile(fileKey);
    console.log(`✓ File: ${file.name}`);
    console.log(`  Components: ${Object.keys(file.components).length}`);
    console.log(`  Component sets: ${Object.keys(file.componentSets).length}`);

    console.log("\nFetching local variables...");
    try {
      const variables = await getLocalVariables(fileKey);
      const tokens = mapFigmaVariablesToTokens(variables);
      console.log(`✓ Variables API accessible`);
      console.log(summarizeTokens(tokens));
    } catch (error) {
      if (isVariablesApiError(error)) {
        console.log("⚠ Variables API not available (Enterprise required)");
        console.log("  Use Figma MCP instead — paste .cache/figma/prompts/SyncTokens.md into Cursor chat");
        process.exit(0);
      }
      throw error;
    }
  } catch (error) {
    console.error("\n✗ Connection failed\n");
    console.error(formatFigmaApiError(error));
    process.exit(1);
  }
}

main();
