import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ensureDesignTokensShowcase } from "../scaffold-design-tokens-showcase.js";
import { loadWizardState } from "./wizard-state.js";
import { syncTokensViaMcp } from "./sync-tokens-mcp.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

async function main() {
  const state = await loadWizardState(ROOT);
  const fileKey = process.argv[2] ?? process.env.FIGMA_FILE_KEY ?? state?.fileKey;
  const figmaUrl =
    process.argv[2]?.includes("figma.com")
      ? process.argv[2]
      : state?.figmaUrl ?? (fileKey ? `https://www.figma.com/design/${fileKey}` : undefined);

  if (!fileKey || !figmaUrl) {
    console.error("Usage: npm run figma:sync-tokens-mcp");
    console.error("  Requires FIGMA_FILE_KEY in .env.local or prior ds:init run.");
    process.exit(1);
  }

  console.log("Syncing design tokens via Figma MCP...\n");

  const result = await syncTokensViaMcp({
    root: ROOT,
    figmaUrl,
    fileKey,
    fileName: state?.fileName,
  });

  if (result.success) {
    const showcase = await ensureDesignTokensShowcase(ROOT);
    console.log(`\n✓ ${result.message}`);
    if (showcase.created.length > 0) {
      console.log(`✓ Design tokens showcase created (${showcase.created.length} files)`);
      console.log("  Run: npm run storybook → Foundations → Variables");
    }
    process.exit(0);
  }

  console.error(`\n✗ ${result.message}`);
  process.exit(1);
}

main();
