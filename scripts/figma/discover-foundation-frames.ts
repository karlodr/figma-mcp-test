import dotenv from "dotenv";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getFileNodes } from "./client.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config();

const FILE_KEY = process.argv[2] ?? "Xh06cAknlLiQ29obqbve9t";
const FOUNDATION_PAGES = ["2:10", "2:12", "164:6", "2:11"];

type FigmaNode = {
  id?: string;
  name?: string;
  type?: string;
  children?: FigmaNode[];
};

function walk(node: FigmaNode, visit: (node: FigmaNode, depth: number) => void, depth = 0): void {
  visit(node, depth);
  for (const child of node.children ?? []) {
    walk(child, visit, depth + 1);
  }
}

async function main() {
  const nodes = await getFileNodes(FILE_KEY, FOUNDATION_PAGES);
  const response = nodes as {
    nodes?: Record<string, { document?: FigmaNode }>;
  };

  const candidates: Array<{ page: string; id: string; name: string; depth: number; type: string }> = [];

  for (const pageId of FOUNDATION_PAGES) {
    const doc = response.nodes?.[pageId]?.document;
    if (!doc) continue;

    walk(doc, (node, depth) => {
      if (!node.id || !node.name || !node.type) return;
      const name = node.name.trim();
      const lower = name.toLowerCase();
      if (
        node.type === "FRAME" &&
        depth <= 3 &&
        /color|type|typography|spacing|grid|border|breakpoint|variable|token|semantic|primitive|foundation/i.test(
          name,
        )
      ) {
        candidates.push({
          page: doc.name ?? pageId,
          id: node.id,
          name,
          depth,
          type: node.type,
        });
      }
    });
  }

  const topFrames: Array<{ page: string; id: string; name: string; depth: number; type: string }> = [];
  for (const pageId of FOUNDATION_PAGES) {
    const doc = response.nodes?.[pageId]?.document;
    if (!doc?.children) continue;
    for (const child of doc.children) {
      if (child.id && child.name) {
        topFrames.push({
          page: doc.name ?? pageId,
          id: child.id,
          name: child.name,
          depth: 1,
          type: child.type ?? "UNKNOWN",
        });
      }
    }
  }

  const out = { candidates, topFrames };
  const outPath = join(ROOT, ".cache/figma/foundation-frames.json");
  await writeFile(outPath, JSON.stringify(out, null, 2));
  console.log(`Wrote ${outPath}`);
  console.log("Top frames:");
  for (const frame of topFrames) {
    console.log(`  ${frame.page} :: ${frame.name} (${frame.id})`);
  }
  console.log("\nCandidates:", candidates.length);
  for (const frame of candidates.slice(0, 30)) {
    console.log(`  ${frame.page} :: ${frame.name} (${frame.id}) depth=${frame.depth}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
