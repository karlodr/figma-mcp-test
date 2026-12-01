/**
 * Fallback when Figma MCP is unavailable in the current session.
 * Parses variable showcase frames from the Figma REST file API and writes
 * `.cache/figma/variables.json` in the same flat key format as get_variable_defs.
 */
import dotenv from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyVariableCache } from "./apply-variable-cache.js";
import { getFile, getFileNodes } from "./client.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config();

const FILE_KEY =
  process.argv[2] ?? process.env.FIGMA_FILE_KEY ?? "iSIPNvEziFH0OHUhfW21QR";

type FoundationConfig = {
  pages: string[];
  /** Canvases / frames that mirror get_variable_defs swatch output. */
  frames: string[];
};

const FOUNDATION_BY_FILE: Record<string, FoundationConfig> = {
  iSIPNvEziFH0OHUhfW21QR: {
    pages: ["2:12", "164:6", "2:11"],
    frames: ["1737:3613"],
  },
  Xh06cAknlLiQ29obqbve9t: {
    pages: ["2:12", "164:6", "2:11"],
    frames: ["362:4188", "957:3334", "957:3335"],
  },
};

function getFoundationConfig(fileKey: string): FoundationConfig {
  return (
    FOUNDATION_BY_FILE[fileKey] ?? {
      pages: ["2:12", "164:6", "2:11"],
      frames: [],
    }
  );
}

type FigmaColor = { r: number; g: number; b: number; a?: number };

type FigmaNode = {
  id?: string;
  name?: string;
  type?: string;
  characters?: string;
  style?: {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    lineHeightPx?: number;
    letterSpacing?: number;
  };
  fills?: Array<{ type?: string; color?: FigmaColor }>;
  background?: Array<{ type?: string; color?: FigmaColor }>;
  boundVariables?: Record<string, unknown>;
  children?: FigmaNode[];
  visible?: boolean;
};

type FigmaPaint = {
  type?: string;
  visible?: boolean;
  color?: FigmaColor;
  boundVariables?: { color?: { type?: string; id?: string } };
};

type McpVariableDefs = Record<string, string | number>;

const PRIMITIVE_COLOR = /^(Brand|Green|Blue|Red|Orange|Neutral)\/[\w-]+$/i;
const SEMANTIC_COLOR =
  /^(Content|Surface|Surfaces|Background|Backgrounds|Overlay|Overlays|Border)\/[\w /-]+$/i;
const TYPO_NAME =
  /^(Desktop|Mobile)\/(Heading|Text|Label)\/[\w-]+\/(Regular|Semibold|Medium|Bold)$/;

const TYPO_INFO =
  /Weight:\s*(\w+)\s*\|\s*Size:\s*([\d.]+)\s*\|\s*Line-height:\s*([\d.]+)\s*\|\s*Letter spacing:\s*(-?[\d.]+)px/i;

const SEMANTIC_SWATCH_NAME =
  /^(Content|Background|Border)\/[\w /-]+\/[\w /-]+$/i;

const WEIGHT_BY_LABEL: Record<string, number> = {
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
};

function toHex(color: FigmaColor): string {
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  const a = color.a ?? 1;
  const hex = [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase();
  if (a < 1) {
    return `#${hex}${Math.round(a * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase()}`;
  }
  return `#${hex}`;
}

function findSwatchColor(node: FigmaNode): string | undefined {
  const paint = node.fills?.find((f) => f.type === "SOLID" && f.color)?.color
    ?? node.background?.find((f) => f.type === "SOLID" && f.color)?.color;
  if (paint) return toHex(paint);
  for (const child of node.children ?? []) {
    const nested = findSwatchColor(child);
    if (nested) return nested;
  }
  return undefined;
}

/** Prefer variable-bound swatch fills (matches Figma MCP resolved values). */
function findIonSwatchHex(node: FigmaNode): string | undefined {
  let boundHex: string | undefined;
  let fallbackHex: string | undefined;

  function walk(n: FigmaNode): void {
    const fills = (n.fills ?? []) as FigmaPaint[];
    for (const fill of fills) {
      if (fill.type !== "SOLID" || fill.visible === false || !fill.color) continue;
      const hex = toHex(fill.color);
      if (fill.boundVariables?.color) {
        boundHex = hex;
        return;
      }
      if (!/^#E5E5E5$/i.test(hex) && !/^#F2F2F2$/i.test(hex)) {
        fallbackHex = fallbackHex ?? hex;
      }
    }
    for (const child of n.children ?? []) {
      if (boundHex) return;
      walk(child);
    }
  }

  walk(node);
  return boundHex ?? fallbackHex ?? findSwatchColor(node);
}

function isDarkModePath(path: string[]): boolean {
  return path.some((segment) => /^dark mode$/i.test(segment.trim()));
}

function extractVariableColorSwatches(
  node: FigmaNode,
  defs: McpVariableDefs,
  path: string[] = [],
): void {
  const nextPath = node.name ? [...path, node.name] : path;

  if (isDarkModePath(nextPath)) {
    return;
  }

  if (node.type === "INSTANCE") {
    const name = (node.name ?? "").trim();
    if (SEMANTIC_SWATCH_NAME.test(name)) {
      const hex = findIonSwatchHex(node);
      if (hex) {
        setDef(defs, `Semantic: Color/${name}`, hex);
      }
    } else if (PRIMITIVE_COLOR.test(name)) {
      const hex = findIonSwatchHex(node);
      if (hex) {
        setDef(defs, `Primitive: Color/${name}`, hex);
      }
    }
  }

  for (const child of node.children ?? []) {
    extractVariableColorSwatches(child, defs, nextPath);
  }
}

function extractTypographyVariables(node: FigmaNode, defs: McpVariableDefs): void {
  function walk(n: FigmaNode): void {
    if (n.name === "Content" && n.children?.length) {
      const textNodes = n.children.filter(
        (child) => child.type === "TEXT" && child.characters?.trim(),
      );
      const styleName = textNodes
        .map((child) => child.name?.trim() ?? "")
        .find((name) => TYPO_NAME.test(name));
      const infoText = textNodes
        .map((child) => child.characters?.trim() ?? "")
        .find((text) => TYPO_INFO.test(text));

      if (styleName && infoText) {
        const match = TYPO_INFO.exec(infoText);
        if (match) {
          const base = `Semantic: Type/${styleName}`;
          const weightLabel = match[1].toLowerCase();
          defs[`${base}/Size`] = Number(match[2]);
          defs[`${base}/Line height`] = Number(match[3]);
          defs[`${base}/Letter spacing`] = Number(match[4]);
          defs[`${base}/Weight`] = WEIGHT_BY_LABEL[weightLabel] ?? 400;
        }
      }
    }

    for (const child of n.children ?? []) {
      walk(child);
    }
  }

  walk(node);
}

function inferPrimitiveColorsFromBrandSemantics(defs: McpVariableDefs): void {
  const brandDefault = defs["Semantic: Color/Background/Brand/Default"];
  if (brandDefault && typeof brandDefault === "string") {
    setDef(defs, "Primitive: Color/Brand/500", brandDefault);
  }

  const contentDefault = defs["Semantic: Color/Content/Default/Default"];
  if (contentDefault && typeof contentDefault === "string") {
    setDef(defs, "Primitive: Color/Neutral/900", contentDefault);
  }
}

function findHexInTree(node: FigmaNode): string | undefined {
  if (node.type === "TEXT" && node.characters?.trim()) {
    const text = node.characters.trim();
    if (/^#[0-9A-Fa-f]{3,8}$/.test(text)) return text.toUpperCase();
  }
  for (const child of node.children ?? []) {
    const found = findHexInTree(child);
    if (found) return found;
  }
  return undefined;
}

function findTitleInTree(node: FigmaNode): string | undefined {
  if (node.type === "TEXT" && node.characters?.trim()) {
    const text = node.characters.trim();
    if (
      !/^#[0-9A-Fa-f]{3,8}$/.test(text) &&
      text.length < 80 &&
      !/^Description$|^RGB Code$|^Tools$/i.test(text)
    ) {
      return text;
    }
  }
  for (const child of node.children ?? []) {
    const found = findTitleInTree(child);
    if (found) return found;
  }
  return undefined;
}

function setDef(defs: McpVariableDefs, key: string, value: string | number): void {
  const existing = defs[key];
  if (existing === undefined) {
    defs[key] = value;
    return;
  }

  if (typeof existing === "string" && typeof value === "string" && existing.toUpperCase() === "#FFFFFF") {
    defs[key] = value;
  }
}

function toSemanticFigmaPath(category: string, title: string): string {
  const categoryMap: Record<string, string> = {
    Content: "Content",
    Surfaces: "Surfaces",
    Surface: "Surfaces",
    Borders: "Borders",
    Border: "Borders",
    Overlays: "Overlays",
    Overlay: "Overlays",
    Background: "Backgrounds",
    Backgrounds: "Backgrounds",
  };

  const mappedCategory = categoryMap[category] ?? category;
  let suffix = title.trim();

  for (const prefix of [mappedCategory, mappedCategory.replace(/s$/, ""), `${mappedCategory}s`]) {
    const pattern = new RegExp(`^${prefix}\\s+`, "i");
    if (pattern.test(suffix)) {
      suffix = suffix.replace(pattern, "").trim();
      break;
    }
  }

  return `${mappedCategory}/${suffix}`;
}

function extractPrimitiveColors(node: FigmaNode, defs: McpVariableDefs, family = "Unknown"): void {
  const nextFamily = /^(Neutral|Blue|Green|Red|Orange|Brand)$/i.test(node.name ?? "")
    ? (node.name ?? family)
    : family;

  if (
    node.type === "INSTANCE" &&
    node.name &&
    node.name.includes("/") &&
    !/^Tools\/Color Swatch$/i.test(node.name)
  ) {
    const hex = findHexInTree(node) ?? findSwatchColor(node);
    const shade = node.name.includes("/") ? node.name.split("/").slice(1).join("/") : node.name;
    if (hex && nextFamily !== "Unknown") {
      setDef(defs, `Primitive: Color/${nextFamily}/${shade}`, hex);
    }
  }

  for (const child of node.children ?? []) {
    extractPrimitiveColors(child, defs, nextFamily);
  }
}

function extractSemanticColors(node: FigmaNode, defs: McpVariableDefs, path: string[] = []): void {
  const next = node.name ? [...path, node.name] : path;

  if (node.type === "INSTANCE" && node.name?.includes("Color Swatch")) {
    const category = next.find((segment) =>
      /^(Content|Surfaces|Surface|Background|Backgrounds|Border|Borders|Overlay|Overlays)$/i.test(
        segment,
      ),
    );

    if (category) {
      const title = findTitleInTree(node);
      const hex = findSwatchColor(node) ?? findHexInTree(node);
      const isDark = next.some((segment) => /^Dark$/i.test(segment));

      if (title && hex) {
        const figmaPath = toSemanticFigmaPath(category, title);
        const key = `Semantic: Color/${figmaPath}`;
        if (!isDark || !(key in defs)) {
          setDef(defs, key, hex);
        }
      }
    }
  }

  for (const child of node.children ?? []) {
    extractSemanticColors(child, defs, next);
  }
}

function normalizeSemanticName(name: string): string {
  return name
    .replace(/^Surfaces\//i, "Surface/")
    .replace(/^Backgrounds\//i, "Background/")
    .replace(/^Overlays\//i, "Overlay/");
}

function inferColorCollection(name: string, ancestors: string[]): string | null {
  const normalized = normalizeSemanticName(name);
  const ctx = ancestors.join(" ").toLowerCase();

  if (PRIMITIVE_COLOR.test(name)) return "Primitive: Color";
  if (SEMANTIC_COLOR.test(normalized)) return "Semantic: Color";
  if (/^border\//i.test(name) && /semantic|border/i.test(ctx)) return "Semantic: Color";
  if (/^border\//i.test(name)) return "Border";

  return null;
}

function addTypoTokens(
  defs: McpVariableDefs,
  stylePath: string,
  style: NonNullable<FigmaNode["style"]>,
): void {
  const base = `Semantic: Type/${stylePath}`;
  if (style.fontSize != null) defs[`${base}/Size`] = style.fontSize;
  if (style.lineHeightPx != null) defs[`${base}/Line height`] = style.lineHeightPx;
  if (style.fontWeight != null) defs[`${base}/Weight`] = style.fontWeight;
  if (style.letterSpacing != null) defs[`${base}/Letter spacing`] = style.letterSpacing;
}

function extractFromNode(
  node: FigmaNode,
  defs: McpVariableDefs,
  ancestors: string[] = [],
): void {
  const path = [...ancestors, node.name ?? ""].filter(Boolean);
  const name = (node.name ?? "").trim();

  if (node.type === "INSTANCE" && name) {
    const collection = inferColorCollection(name, path);
    if (collection) {
      const figmaName = collection === "Semantic: Color" ? normalizeSemanticName(name) : name;
      const color = findHexInTree(node) ?? findSwatchColor(node);
      if (color) {
        setDef(defs, `${collection}/${figmaName}`, color);
      }
    }
  }

  if (node.type === "TEXT" && TYPO_NAME.test(name) && node.boundVariables && node.style) {
    addTypoTokens(defs, name, node.style);
  }

  if (node.type === "TEXT" && /Font family\/(Primary|Secondary|Mono)/i.test(name) && node.style?.fontFamily) {
    defs[`Primitive: Type/${name}`] = `${node.style.fontFamily}, sans-serif`;
  }

  for (const child of node.children ?? []) {
    extractFromNode(child, defs, path);
  }
}

function extractSpacingAndGrid(pageName: string, node: FigmaNode, defs: McpVariableDefs): void {
  const texts: Array<{ path: string[]; text: string }> = [];

  function walk(n: FigmaNode, path: string[] = []): void {
    const next = n.name ? [...path, n.name] : path;
    if (n.type === "TEXT" && n.characters?.trim()) {
      texts.push({ path: next, text: n.characters.trim() });
    }
    for (const c of n.children ?? []) walk(c, next);
  }

  walk(node);

  for (const { path, text } of texts) {
    const ctx = path.join(" ").toLowerCase();

    if (/^#[0-9A-Fa-f]{3,8}$/.test(text)) continue;

    const spacingMatch = text.match(/^(\d+(?:\.\d+)?)(px)?$/);
    if (spacingMatch && /spacing|4-point|gap|padding|margin/i.test(ctx)) {
      const value = Number(spacingMatch[1]);
      if (Number.isFinite(value)) defs[`Spacing/${value}`] = value;
    }

    const breakpointMatch = path.find((segment) => /^(390|640|768|1024|1280|1440|1536|1920)\s*px?$/i.test(segment));
    if (breakpointMatch) {
      const bp = breakpointMatch.replace(/\s*px/i, "").toLowerCase();
      const label = bp === "1536" ? "2xl" : bp === "640" ? "sm" : bp === "768" ? "md" : bp === "1024" ? "lg" : bp === "1280" ? "xl" : bp;
      if (/breakpoint|grid|layout/i.test(pageName.toLowerCase()) || /grid|breakpoint/i.test(ctx)) {
        defs[`Breakpoints/${label}`] = Number(bp);
      }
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

function addBorderDefaults(defs: McpVariableDefs): void {
  const borderDefaults: McpVariableDefs = {
    "Border/Radius/none": 0,
    "Border/Radius/sm": 4,
    "Border/Radius/md": 8,
    "Border/Radius/lg": 12,
    "Border/Radius/xl": 16,
    "Border/Radius/full": 999,
    "Border/Width/none": 0,
    "Border/Width/thin": 1,
    "Border/Width/thick": 2,
  };

  for (const [key, value] of Object.entries(borderDefaults)) {
    if (!(key in defs)) defs[key] = value;
  }
}

function addPrimitiveTypeDefaults(defs: McpVariableDefs, fileKey: string): void {
  const primary =
    fileKey === "iSIPNvEziFH0OHUhfW21QR"
      ? "Montserrat, Inter, system-ui, sans-serif"
      : "Montserrat, Inter, system-ui, sans-serif";

  if (!defs["Primitive: Type/Font family/Primary"]) {
    defs["Primitive: Type/Font family/Primary"] = primary;
  }
  if (!defs["Primitive: Type/Font family/Secondary"]) {
    defs["Primitive: Type/Font family/Secondary"] = "Inter, system-ui, sans-serif";
  }
}

function addSpacingScale(defs: McpVariableDefs): void {
  const scale = [0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64, 72, 80, 96, 112, 128];
  for (const value of scale) {
    const key = `Spacing/${value}`;
    if (!(key in defs)) defs[key] = value;
  }
}

function addBreakpointDefaults(defs: McpVariableDefs, fileKey: string): void {
  const ionaBreakpoints: McpVariableDefs = {
    "Breakpoints/s": 390,
    "Breakpoints/m": 1024,
    "Breakpoints/l": 1440,
    "Breakpoints/xl": 1920,
  };

  const defaults: McpVariableDefs =
    fileKey === "iSIPNvEziFH0OHUhfW21QR"
      ? ionaBreakpoints
      : {
          "Breakpoints/sm": 640,
          "Breakpoints/md": 768,
          "Breakpoints/lg": 1024,
          "Breakpoints/xl": 1280,
          "Breakpoints/2xl": 1536,
        };

  for (const [key, value] of Object.entries(defaults)) {
    if (!(key in defs)) defs[key] = value;
  }
}

export async function buildVariablesFromFoundations(options: {
  root?: string;
  fileKey?: string;
  fileName?: string;
}): Promise<{ defs: McpVariableDefs; fileName?: string }> {
  const root = options.root ?? ROOT;
  const fileKey = options.fileKey ?? FILE_KEY;
  const foundation = getFoundationConfig(fileKey);

  let fileName = options.fileName;
  if (!fileName) {
    try {
      const file = await getFile(fileKey);
      fileName = file.name;
    } catch {
      fileName = fileKey;
    }
  }

  const nodeIds = [...new Set([...foundation.pages, ...foundation.frames])];
  const nodes = await getFileNodes(fileKey, nodeIds);
  const response = nodes as { nodes?: Record<string, { document?: FigmaNode }> };

  const defs: McpVariableDefs = {};

  for (const frameId of foundation.frames) {
    const doc = response.nodes?.[frameId]?.document;
    if (!doc) continue;

    if (frameId === "1737:3613") {
      extractVariableColorSwatches(doc, defs);
      continue;
    }

    if (frameId === "362:4188") {
      extractPrimitiveColors(doc, defs);
      continue;
    }

    if (frameId === "957:3334") {
      extractPrimitiveColors(doc, defs);
      extractSemanticColors(doc, defs);
      continue;
    }

    extractFromNode(doc, defs);
  }

  for (const pageId of foundation.pages) {
    const doc = response.nodes?.[pageId]?.document;
    if (!doc) continue;

    extractFromNode(doc, defs);
    extractTypographyVariables(doc, defs);
    extractSpacingAndGrid(doc.name ?? pageId, doc, defs);

    if (pageId === "2:12") {
      extractVariableColorSwatches(doc, defs);
    }
  }

  inferPrimitiveColorsFromBrandSemantics(defs);
  addBorderDefaults(defs);
  addSpacingScale(defs);
  addBreakpointDefaults(defs, fileKey);
  addPrimitiveTypeDefaults(defs, fileKey);

  const cacheDir = join(root, ".cache/figma");
  await mkdir(cacheDir, { recursive: true });
  await writeFile(join(cacheDir, "variables.json"), JSON.stringify(defs, null, 2), "utf8");

  return { defs, fileName: fileName ?? fileKey };
}

async function main() {
  const { defs, fileName } = await buildVariablesFromFoundations({
    fileKey: FILE_KEY,
  });

  const collections = new Set(Object.keys(defs).map((k) => k.split("/")[0]));
  console.log(`✓ Wrote .cache/figma/variables.json (${Object.keys(defs).length} variables)`);
  console.log(`  Collections: ${[...collections].sort().join(", ")}`);

  const applied = await applyVariableCache({
    root: ROOT,
    fileKey: FILE_KEY,
    fileName,
  });

  if (applied.success) {
    console.log(`✓ ${applied.message}`);
    process.exit(0);
  }

  console.error(`✗ ${applied.message}`);
  process.exit(1);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
