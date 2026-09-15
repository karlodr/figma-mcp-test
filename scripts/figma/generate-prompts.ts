#!/usr/bin/env tsx
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  formatFigmaApiError,
  getFile,
  parseFigmaUrl,
} from "./client.js";
import { buildCatalog, groupByTier } from "./component-catalog.js";
import {
  buildBatchPrompt,
  buildComponentPrompt,
} from "./component-prompts.js";
import {
  getPromptsDir,
  loadWizardState,
  saveWizardState,
  writeComponentPrompt,
} from "./wizard-state.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

async function main() {
  const args = process.argv.slice(2);
  const existing = await loadWizardState(ROOT);

  let figmaUrl = args.find((a) => a.includes("figma.com"));
  let fileKey = args.find((a) => !a.includes("figma.com") && !a.startsWith("--"));
  const componentNames = args.filter(
    (a) => !a.includes("figma.com") && !a.startsWith("--") && a !== fileKey,
  );

  if (existing && componentNames.length === 0 && !figmaUrl && !fileKey) {
    figmaUrl = existing.figmaUrl;
    fileKey = existing.fileKey;
  }

  if (!figmaUrl && !fileKey) {
    fileKey = process.env.FIGMA_FILE_KEY;
  }

  if (!figmaUrl && !fileKey) {
    console.error(
      "Usage: npm run figma:generate-prompts -- [figma-url] ComponentA ComponentB",
    );
    console.error("  Or run npm run ds:init first to save .env.local / wizard state.");
    process.exit(1);
  }

  if (figmaUrl?.includes("figma.com")) {
    fileKey = parseFigmaUrl(figmaUrl).fileKey;
  }

  fileKey = fileKey ?? existing?.fileKey;
  figmaUrl = figmaUrl ?? existing?.figmaUrl ?? `https://www.figma.com/design/${fileKey}`;

  if (!fileKey) {
    console.error("Could not determine Figma file key.");
    process.exit(1);
  }

  try {
    let catalog = existing?.catalog;
    let fileName = existing?.fileName;

    if (!catalog || catalog.length === 0) {
      const file = await getFile(fileKey);
      fileName = file.name;
      catalog = buildCatalog(file.components, file.componentSets);
    }

    const targets =
      componentNames.length > 0
        ? catalog.filter((c) =>
            componentNames.some(
              (n) => n.toLowerCase() === c.name.toLowerCase(),
            ),
          )
        : catalog.filter((c) => c.tier === "small").slice(0, 3);

    if (targets.length === 0) {
      console.error("No matching components found.");
      console.error("Available:", catalog.map((c) => c.name).join(", "));
      process.exit(1);
    }

    await saveWizardState(ROOT, {
      figmaUrl,
      fileKey,
      fileName,
      catalog,
      selectedComponents: targets.map((t) => t.name),
      updatedAt: new Date().toISOString(),
    });

    const written: string[] = [];

    for (const component of targets) {
      const prompt = buildComponentPrompt({
        component,
        figmaUrl,
        fileName,
      });
      const path = await writeComponentPrompt(ROOT, component.name, prompt);
      written.push(path);
    }

    if (targets.length > 1) {
      const batchPath = join(getPromptsDir(ROOT), "_batch.md");
      await mkdir(getPromptsDir(ROOT), { recursive: true });
      await writeFile(
        batchPath,
        buildBatchPrompt(targets, figmaUrl, fileName),
        "utf8",
      );
      written.push(batchPath);
    }

    console.log(`\n✓ Generated ${targets.length} MCP prompt(s):\n`);
    for (const path of written) {
      console.log(`  ${path.replace(ROOT + "/", "")}`);
    }

    console.log("\nNext: Connect Figma MCP in Cursor Settings → Tools & MCP");
    console.log("Then paste a prompt file into Cursor chat.\n");

    const grouped = groupByTier(catalog);
    console.log("Catalog summary:");
    console.log(`  Small: ${grouped.small.length} | Medium: ${grouped.medium.length} | Large: ${grouped.large.length}`);
  } catch (error) {
    console.error(formatFigmaApiError(error));
    process.exit(1);
  }
}

main();
