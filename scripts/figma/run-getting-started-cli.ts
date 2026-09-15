import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { runGettingStartedViaMcp } from "./run-getting-started-mcp.js";
import { loadWizardState } from "./wizard-state.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

async function main() {
  const state = await loadWizardState(ROOT);
  const fileKey = process.env.FIGMA_FILE_KEY ?? state?.fileKey;
  const figmaUrl =
    state?.figmaUrl ?? (fileKey ? `https://www.figma.com/design/${fileKey}` : undefined);

  if (!figmaUrl) {
    console.error("Usage: npm run figma:run-getting-started");
    console.error("  Requires FIGMA_FILE_KEY in .env.local or a prior ds:init run.");
    process.exit(1);
  }

  console.log("Running _getting-started.md via Figma MCP...\n");

  const result = await runGettingStartedViaMcp({
    root: ROOT,
    figmaUrl,
    fileKey,
    fileName: state?.fileName,
  });

  if (result.success) {
    console.log(`\n✓ ${result.message}`);
    process.exit(0);
  }

  console.error(`\n✗ ${result.message}`);
  process.exit(1);
}

main();
