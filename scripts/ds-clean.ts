import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(__dirname, "..");

const PATHS_TO_REMOVE = [
  ".cache",
  "src",
  ".env.local",
];

async function main() {
  console.log("Cleaning generated Figma project artifacts...\n");

  for (const relativePath of PATHS_TO_REMOVE) {
    const fullPath = join(ROOT, relativePath);
    try {
      await rm(fullPath, { recursive: true, force: true });
      console.log(`✓ Removed ${relativePath}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`⚠ Could not remove ${relativePath}: ${message}`);
    }
  }

  console.log("\nDone. Run npm run ds:init for a fresh setup.");
}

main();
