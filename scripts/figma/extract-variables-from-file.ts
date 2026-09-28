import dotenv from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getFile, getFileNodes } from "./client.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config();

const FILE_KEY = process.argv[2] ?? "Xh06cAknlLiQ29obqbve9t";
const FOUNDATION_PAGES = ["2:12", "164:6", "2:11", "2:10"];

type FigmaNode = {
  id?: string;
  name?: string;
  type?: string;
  characters?: string;
  fills?: Array<{ type?: string; color?: { r: number; g: number; b: number; a?: number } }>;
  children?: FigmaNode[];
  boundVariables?: Record<string, unknown>;
};

function walk(node: FigmaNode, visit: (node: FigmaNode, path: string[]) => void, path: string[] = []): void {
  const nextPath = node.name ? [...path, node.name] : path;
  visit(node, nextPath);
  for (const child of node.children ?? []) {
    walk(child, visit, nextPath);
  }
}

function toHex(color: { r: number; g: number; b: number; a?: number }): string {
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  const a = color.a ?? 1;
  const hex = [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase();
  return a < 1 ? `#${hex}${Math.round(a * 255).toString(16).padStart(2, "0").toUpperCase()}` : `#${hex}`;
}

function collectTextNodes(root: FigmaNode): Array<{ path: string[]; text: string }> {
  const texts: Array<{ path: string[]; text: string }> = [];
  walk(root, (node, path) => {
    if (node.type === "TEXT" && node.characters?.trim()) {
      texts.push({ path, text: node.characters.trim() });
    }
  });
  return texts;
}

async function main() {
  const file = await getFile(FILE_KEY);
  console.log(`File: ${file.name}`);

  const nodes = await getFileNodes(FILE_KEY, FOUNDATION_PAGES);
  const response = nodes as {
    nodes?: Record<string, { document?: FigmaNode }>;
  };

  const allTexts: Array<{ page: string; path: string[]; text: string }> = [];

  for (const pageId of FOUNDATION_PAGES) {
    const doc = response.nodes?.[pageId]?.document;
    if (!doc) continue;
    for (const { path, text } of collectTextNodes(doc)) {
      allTexts.push({ page: doc.name ?? pageId, path, text });
    }
  }

  const cacheDir = join(ROOT, ".cache/figma");
  await mkdir(cacheDir, { recursive: true });
  await writeFile(join(cacheDir, "foundation-texts.json"), JSON.stringify(allTexts, null, 2));

  const tokenLike = allTexts.filter(({ text }) =>
    /^(Primitive|Semantic|Spacing|Border|Breakpoints|Grid)[:\/ ]/.test(text) ||
    /^[A-Za-z][\w /-]+$/.test(text) && text.includes("/"),
  );

  console.log(`Collected ${allTexts.length} text nodes, ${tokenLike.length} token-like`);
  console.log(tokenLike.slice(0, 40).map((t) => `${t.page} :: ${t.text}`).join("\n"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
