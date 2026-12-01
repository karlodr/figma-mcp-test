/**
 * Builds `.cache/figma/variables.json` from cached Figma REST node responses
 * (same flat key format as MCP get_variable_defs).
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "../../..");
const CACHE = join(ROOT, ".cache/figma");

type FigmaNode = {
  name?: string;
  type?: string;
  characters?: string;
  children?: FigmaNode[];
  style?: {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    lineHeightPx?: number;
    letterSpacing?: number;
  };
  fills?: Array<{
    type?: string;
    color?: { r: number; g: number; b: number; a?: number };
    visible?: boolean;
  }>;
};

type McpVariableDefs = Record<string, string | number>;

function toHex(color: { r: number; g: number; b: number; a?: number }): string {
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  const a = color.a ?? 1;
  const hex = [r, g, b]
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  if (a < 1) {
    return `#${hex}${Math.round(a * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase()}`;
  }
  return `#${hex}`;
}

function findSwatchCardColor(node: FigmaNode): string | undefined {
  if (node.type === "FRAME" && node.name === "Card") {
    for (const fill of node.fills ?? []) {
      if (fill.type === "SOLID" && fill.visible !== false && fill.color) {
        return toHex(fill.color);
      }
    }
  }
  for (const child of node.children ?? []) {
    if (child.type === "TEXT") continue;
    const nested = findSwatchCardColor(child);
    if (nested) return nested;
  }
  return undefined;
}

function findColor(node: FigmaNode): string | undefined {
  const card = findSwatchCardColor(node);
  if (card) return card;

  for (const fill of node.fills ?? []) {
    if (fill.type === "SOLID" && fill.visible !== false && fill.color) {
      return toHex(fill.color);
    }
  }
  for (const child of node.children ?? []) {
    if (child.type === "TEXT") continue;
    const nested = findColor(child);
    if (nested) return nested;
  }
  return undefined;
}

function findHexText(node: FigmaNode): string | undefined {
  if (node.type === "TEXT" && node.characters?.trim()) {
    const text = node.characters.trim();
    if (/^#[0-9A-Fa-f]{3,8}$/.test(text)) return text.toUpperCase();
  }
  for (const child of node.children ?? []) {
    const nested = findHexText(child);
    if (nested) return nested;
  }
  return undefined;
}

function normalizeSemanticName(name: string): string {
  return name
    .replace(/^Surface\//i, "Surfaces/")
    .replace(/^Background\//i, "Backgrounds/")
    .replace(/^Border\//i, "Borders/")
    .replace(/^Overlay\//i, "Overlays/");
}

export function extractVariableDefsFromNodes(
  roots: FigmaNode[],
): McpVariableDefs {
  const defs: McpVariableDefs = {};

  function setDef(key: string, value: string | number): void {
    if (defs[key] === undefined) defs[key] = value;
  }

  function walk(node: FigmaNode, path: string[] = []): void {
    const nextPath = node.name ? [...path, node.name] : path;
    const name = (node.name ?? "").trim();

    if (node.type === "INSTANCE" && name.includes("/")) {
      const color = findColor(node) ?? findHexText(node);
      if (color) {
        if (
          /^(Content|Surface|Surfaces|Background|Backgrounds|Border|Borders|Overlay|Overlays)\//i.test(
            name,
          )
        ) {
          setDef(`Semantic: Color/${normalizeSemanticName(name)}`, color);
        } else if (/^(Brand|Green|Blue|Red|Orange|Neutral)\//i.test(name)) {
          setDef(`Primitive: Color/${name}`, color);
        }
      }
    }

    if (
      node.type === "TEXT" &&
      /^(Desktop|Mobile)\/(Heading|Text|Label)\//.test(name) &&
      node.style
    ) {
      const base = `Semantic: Type/${name}`;
      const style = node.style;
      if (style.fontSize != null) setDef(`${base}/Size`, style.fontSize);
      if (style.lineHeightPx != null) {
        setDef(`${base}/Line height`, style.lineHeightPx);
      }
      if (style.fontWeight != null) setDef(`${base}/Weight`, style.fontWeight);
      if (style.letterSpacing != null) {
        setDef(`${base}/Letter spacing`, style.letterSpacing);
      }
    }

    if (
      node.type === "TEXT" &&
      /Font family\/(Primary|Secondary|Mono)/i.test(name) &&
      node.style?.fontFamily
    ) {
      setDef(
        `Primitive: Type/${name}`,
        `${node.style.fontFamily}, sans-serif`,
      );
    }

    for (const child of node.children ?? []) walk(child, nextPath);
  }

  function walkTexts(
    node: FigmaNode,
    path: string[],
    out: Array<{ path: string[]; text: string }>,
  ): void {
    const nextPath = node.name ? [...path, node.name] : path;
    if (node.type === "TEXT" && node.characters?.trim()) {
      out.push({ path: nextPath, text: node.characters.trim() });
    }
    for (const child of node.children ?? []) walkTexts(child, nextPath, out);
  }

  function extractSpacingGrid(doc: FigmaNode, pageName: string): void {
    const texts: Array<{ path: string[]; text: string }> = [];
    walkTexts(doc, [], texts);

    for (const { path, text } of texts) {
      const ctx = path.join(" ").toLowerCase();
      const spacingMatch = text.match(/^(\d+(?:\.\d+)?)(px)?$/);
      if (
        spacingMatch &&
        /spacing|4-point|gap|padding|margin|grid/i.test(ctx)
      ) {
        const value = Number(spacingMatch[1]);
        if (Number.isFinite(value)) setDef(`Spacing/${value}`, value);
      }

      const bpSegment = path.find((segment) => {
        const m = segment.match(/^(?:S|M|L|XL)\s*\/\s*(\d+)/i);
        if (m) return m[1];
        if (/^(390|640|768|1024|1280|1440|1536|1920)\s*px?$/i.test(segment)) {
          return segment.replace(/\s*px/i, "");
        }
        return undefined;
      });
      if (bpSegment) {
        const bp = bpSegment;
        const label =
          bp === "1536"
            ? "2xl"
            : bp === "640"
              ? "sm"
              : bp === "768"
                ? "md"
                : bp === "390"
                  ? "sm"
                  : bp === "1024"
                    ? "lg"
                    : bp === "1280"
                      ? "xl"
                      : bp === "1440"
                        ? "xl"
                        : bp === "1920"
                          ? "2xl"
                          : bp;
        if (
          /breakpoint|grid|layout/i.test(pageName.toLowerCase()) ||
          /grid|breakpoint/i.test(ctx)
        ) {
          setDef(`Breakpoints/${label}`, Number(bp));
        }
      }

      if (/^radius\s*(none|sm|md|lg|xl|full)/i.test(text)) {
        const m = text.match(/(\d+)/);
        if (m) setDef(`Border/Radius/${text.split(/\s+/)[1]?.toLowerCase() ?? "md"}`, Number(m[1]));
      }
    }

    if (/grid/i.test(pageName.toLowerCase())) {
      if (!defs["Grid/Columns"]) defs["Grid/Columns"] = 12;
      if (!defs["Grid/Gutter"]) defs["Grid/Gutter"] = 24;
      if (!defs["Grid/Margin"]) defs["Grid/Margin"] = 16;
      if (!defs["Grid/Max width"]) defs["Grid/Max width"] = 1440;
      if (!defs["Grid/Min width"]) defs["Grid/Min width"] = 320;
    }
  }

  for (const doc of roots) {
    walk(doc);
    extractSpacingGrid(doc, doc.name ?? "");
  }

  return defs;
}

async function loadNodeJsonFiles(): Promise<FigmaNode[]> {
  const roots: FigmaNode[] = [];
  let names: string[];

  try {
    names = await readdir(CACHE);
  } catch {
    return roots;
  }

  const jsonFiles = names.filter(
    (name) =>
      name.endsWith(".json") &&
      (name.startsWith("node-") || name === "nodes-1737-3613.json"),
  );

  for (const file of jsonFiles) {
    const raw = await readFile(join(CACHE, file), "utf8");
    const parsed = JSON.parse(raw) as {
      nodes?: Record<string, { document?: FigmaNode }>;
    };
    for (const wrap of Object.values(parsed.nodes ?? {})) {
      if (wrap.document) roots.push(wrap.document);
    }
  }

  return roots;
}

async function main() {
  const roots = await loadNodeJsonFiles();
  const defs = extractVariableDefsFromNodes(roots);

  await mkdir(CACHE, { recursive: true });
  const outPath = join(CACHE, "variables.json");
  await writeFile(outPath, JSON.stringify(defs, null, 2), "utf8");

  const collections = [...new Set(Object.keys(defs).map((k) => k.split("/")[0]))];
  console.log(`Wrote ${outPath} (${Object.keys(defs).length} variables)`);
  console.log(`Collections: ${collections.sort().join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
