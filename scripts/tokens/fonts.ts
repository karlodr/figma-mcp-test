/**
 * pnpm fonts:sync            → regenerate src/styles/fonts.css from the fonts the tokens use
 * pnpm fonts:sync --google   → first download missing families from Google Fonts into public/fonts/
 * pnpm fonts:sync --check    → fail if fonts.css is out of date (part of pnpm check)
 *
 * Which fonts: the first family of every font stack in the tokens (fontFamily
 * tokens and Figma text styles). Later families in a stack are fallbacks.
 * Weights and italics come from fontWeight tokens and text styles.
 *
 * Where from, per family, in public/fonts/<family-slug>/:
 *   - faces.json, written by --google (keeps Google's unicode-range subsets)
 *   - any other .woff2/.woff/.ttf/.otf file. Weight and style are read from the
 *     file name: Brand-SemiBoldItalic.woff2, brand-700.woff2, Brand[wght].woff2 (variable)
 *
 * Output: @font-face rules with the exact family names the tokens use, served
 * from /fonts/… (works in Next.js and Storybook, which both serve public/).
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";

import { ROOT, loadConfig, loadTokens } from "./build.js";
import type { FlatToken } from "./tailwind-v4.js";

const PUBLIC_FONTS = join(ROOT, "public/fonts");
const OUTPUT = join(ROOT, "src/styles/fonts.css");
const FONT_EXTENSIONS: Record<string, string> = { ".woff2": "woff2", ".woff": "woff", ".ttf": "truetype", ".otf": "opentype" };
const EXTENSION_ORDER = [".woff2", ".woff", ".ttf", ".otf"];

const GENERIC = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif",
  "ui-monospace", "ui-rounded", "emoji", "math", "fangsong", "inherit", "initial", "-apple-system",
  "blinkmacsystemfont", "segoe ui", "helvetica", "helvetica neue", "arial", "roboto", "apple color emoji",
]);

export type FontNeed = { family: string; weights: Set<number>; italic: boolean };

export type FontFace = {
  family: string;
  /** "400", or "100 900" for variable fonts. */
  weight: string;
  style: "normal" | "italic";
  /** Paths relative to public/, best format first. */
  files: string[];
  unicodeRange?: string;
};

export function fontSlug(family: string): string {
  return family.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function stackFamilies(value: unknown): string[] {
  const list = Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split(",") : [];
  return list.map((f) => f.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
}

/** The font that has to be loaded: first family of the stack, unless it's a generic/system font. */
function primaryFamily(value: unknown): string | null {
  const first = stackFamilies(value)[0];
  return first && !GENERIC.has(first.toLowerCase()) ? first : null;
}

function asWeight(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? n : null;
}

/** Families, weights and italics the tokens need. */
export function fontNeeds(tokens: FlatToken[]): FontNeed[] {
  const needs = new Map<string, FontNeed>();
  const looseWeights = new Set<number>(); // fontWeight tokens apply to every family
  const need = (family: string) => {
    const key = family.toLowerCase();
    const existing = needs.get(key) ?? { family, weights: new Set<number>(), italic: false };
    needs.set(key, existing);
    return existing;
  };

  for (const token of tokens) {
    const prop = token.path.at(-1) ?? "";
    if (token.type === "fontFamily" || (token.type === undefined && /family/.test(prop))) {
      const family = primaryFamily(token.value);
      if (family) need(family);
    }
    if (token.type === "fontWeight" || /(^|-)weight$/.test(prop)) {
      const weight = asWeight(token.value);
      if (weight) looseWeights.add(weight);
    }
    if (token.type === "typography" && typeof token.value === "object" && token.value) {
      const style = token.value as Record<string, unknown>;
      const family = primaryFamily(style.fontFamily);
      if (!family) continue;
      const entry = need(family);
      const weight = asWeight(style.fontWeight);
      if (weight) entry.weights.add(weight);
      if (style.fontStyle === "italic") entry.italic = true;
    }
  }

  for (const entry of needs.values()) {
    for (const weight of looseWeights) entry.weights.add(weight);
    if (entry.weights.size === 0) entry.weights.add(400);
  }
  return [...needs.values()].sort((a, b) => a.family.localeCompare(b.family));
}

const WEIGHT_WORDS: [RegExp, number][] = [
  [/thin|hairline/, 100],
  [/extra-?light|ultra-?light/, 200],
  [/semi-?bold|demi-?bold/, 600],
  [/extra-?bold|ultra-?bold|heavy/, 800],
  [/light/, 300],
  [/black/, 900],
  [/medium/, 500],
  [/bold/, 700],
  [/regular|normal|book|roman/, 400],
];

/** Weight and style from a font file name. */
export function parseFontFileName(file: string): { weight: string; style: "normal" | "italic" } {
  const base = file.replace(/\.[^.]+$/, "");
  const lower = base.toLowerCase().replace(/[\s_]+/g, "-");
  const style = /italic|oblique/.test(lower) ? "italic" : "normal";
  if (/\[.*wght.*\]|variable|-vf\b/.test(lower)) return { weight: "100 900", style };
  const numeric = lower.match(/(?:^|-)([1-9]00)(?:-|italic|$)/);
  if (numeric?.[1]) return { weight: numeric[1], style };
  const words = lower.replace(/italic|oblique/g, "");
  for (const [pattern, weight] of WEIGHT_WORDS) if (pattern.test(words)) return { weight: String(weight), style };
  return { weight: "400", style };
}

type FacesFile = { family: string; faces: FontFace[] };

/** Faces available for one family folder in public/fonts/. */
export async function localFaces(family: string, publicFonts = PUBLIC_FONTS): Promise<FontFace[]> {
  const dir = join(publicFonts, fontSlug(family));
  const entries = await readdir(dir).catch(() => [] as string[]);
  const listed = new Set<string>();
  const faces: FontFace[] = [];

  if (entries.includes("faces.json")) {
    const manifest = JSON.parse(await readFile(join(dir, "faces.json"), "utf8")) as FacesFile;
    for (const face of manifest.faces) {
      face.files.forEach((f) => listed.add(f));
      faces.push({ ...face, family });
    }
  }

  const grouped = new Map<string, FontFace>();
  for (const file of entries.sort()) {
    const ext = extname(file).toLowerCase();
    const path = `fonts/${fontSlug(family)}/${file}`;
    if (!FONT_EXTENSIONS[ext] || listed.has(path)) continue;
    const { weight, style } = parseFontFileName(file);
    const key = `${weight}|${style}`;
    const face = grouped.get(key) ?? { family, weight, style, files: [] };
    face.files.push(path);
    grouped.set(key, face);
  }
  for (const face of grouped.values()) {
    face.files.sort((a, b) => EXTENSION_ORDER.indexOf(extname(a)) - EXTENSION_ORDER.indexOf(extname(b)));
    faces.push(face);
  }
  return faces;
}

function covers(face: FontFace, weight: number): boolean {
  const [min, max] = face.weight.split(" ").map(Number);
  return max === undefined ? min === weight : weight >= (min ?? 0) && weight <= max;
}

export type FontReport = { family: string; faces: FontFace[]; missingWeights: string[] };

export function renderFontsCss(reports: FontReport[]): string {
  const lines = [
    "/* GENERATED by `pnpm fonts:sync` from the font families in tokens/ and the files in public/fonts/. Do not edit by hand. */",
  ];
  for (const { family, faces } of reports) {
    for (const face of faces) {
      const src = face.files
        .map((file) => `url("/${file}") format("${FONT_EXTENSIONS[extname(file).toLowerCase()] ?? "woff2"}")`)
        .join(", ");
      lines.push(
        "",
        "@font-face {",
        `  font-family: "${family}";`,
        `  src: ${src};`,
        `  font-weight: ${face.weight};`,
        `  font-style: ${face.style};`,
        "  font-display: swap;",
        ...(face.unicodeRange ? [`  unicode-range: ${face.unicodeRange};`] : []),
        "}",
      );
    }
  }
  if (reports.every((r) => r.faces.length === 0)) lines.push("", "/* No font files yet. See `pnpm fonts:sync` output. */");
  return `${lines.join("\n")}\n`;
}

export async function fontReports(needs: FontNeed[], publicFonts = PUBLIC_FONTS): Promise<FontReport[]> {
  const reports: FontReport[] = [];
  for (const need of needs) {
    const faces = await localFaces(need.family, publicFonts);
    const styles: ("normal" | "italic")[] = need.italic ? ["normal", "italic"] : ["normal"];
    const missingWeights: string[] = [];
    for (const weight of [...need.weights].sort((a, b) => a - b)) {
      for (const style of styles) {
        if (!faces.some((f) => f.style === style && covers(f, weight))) {
          missingWeights.push(style === "italic" ? `${weight} italic` : String(weight));
        }
      }
    }
    reports.push({ family: need.family, faces, missingWeights });
  }
  return reports;
}

// --- Google Fonts ------------------------------------------------------------

// Google serves woff2 only to modern browsers.
const MODERN_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export function googleCssUrl(need: FontNeed): string {
  const weights = [...need.weights].sort((a, b) => a - b);
  const axes = need.italic
    ? `ital,wght@${[...weights.map((w) => `0,${w}`), ...weights.map((w) => `1,${w}`)].join(";")}`
    : `wght@${weights.join(";")}`;
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(need.family).replace(/%20/g, "+")}:${axes}&display=swap`;
}

type GoogleFace = { subset: string; weight: string; style: "normal" | "italic"; url: string; unicodeRange?: string };

export function parseGoogleCss(css: string): GoogleFace[] {
  const faces: GoogleFace[] = [];
  const block = /\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;
  for (const match of css.matchAll(block)) {
    const body = match[2] ?? "";
    const get = (prop: string) => body.match(new RegExp(`${prop}:\\s*([^;]+);`))?.[1]?.trim();
    const url = body.match(/url\(([^)]+)\)/)?.[1]?.replace(/["']/g, "");
    if (!url) continue;
    faces.push({
      subset: match[1] ?? "latin",
      weight: get("font-weight") ?? "400",
      style: get("font-style") === "italic" ? "italic" : "normal",
      url,
      unicodeRange: get("unicode-range"),
    });
  }
  return faces;
}

export type Fetcher = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** Downloads one family from Google Fonts into public/fonts/<slug>/ and writes faces.json. */
export async function downloadGoogleFamily(
  need: FontNeed,
  options: { subsets: string[]; publicFonts?: string; fetcher?: Fetcher },
): Promise<{ files: number; error?: string }> {
  const fetcher = options.fetcher ?? (fetch as unknown as Fetcher);
  const publicFonts = options.publicFonts ?? PUBLIC_FONTS;
  const response = await fetcher(googleCssUrl(need), { headers: { "User-Agent": MODERN_UA } });
  if (!response.ok) return { files: 0, error: `not found on Google Fonts (HTTP ${response.status})` };

  const slug = fontSlug(need.family);
  const dir = join(publicFonts, slug);
  await mkdir(dir, { recursive: true });

  const downloaded = new Map<string, string>(); // url → relative path (variable fonts reuse one file)
  const faces: FontFace[] = [];
  for (const face of parseGoogleCss(await response.text())) {
    if (!options.subsets.includes(face.subset)) continue;
    let path = downloaded.get(face.url);
    if (!path) {
      const file = `${slug}-${face.weight.replace(" ", "-")}${face.style === "italic" ? "-italic" : ""}-${face.subset}.woff2`;
      const font = await fetcher(face.url);
      if (!font.ok) return { files: downloaded.size, error: `download failed (HTTP ${font.status}) for ${face.url}` };
      await writeFile(join(dir, file), Buffer.from(await font.arrayBuffer()));
      path = `fonts/${slug}/${file}`;
      downloaded.set(face.url, path);
    }
    faces.push({ family: need.family, weight: face.weight, style: face.style, files: [path], unicodeRange: face.unicodeRange });
  }
  const manifest: FacesFile = { family: need.family, faces };
  await writeFile(join(dir, "faces.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { files: downloaded.size };
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const google = args.includes("--google");
  const subsetsIndex = args.indexOf("--subsets");
  const subsets = subsetsIndex >= 0 ? (args[subsetsIndex + 1] ?? "").split(",") : ["latin", "latin-ext"];

  const needs = fontNeeds(await loadTokens(await loadConfig()));
  let reports = await fontReports(needs);

  if (google) {
    for (const report of reports.filter((r) => r.missingWeights.length > 0)) {
      const need = needs.find((n) => n.family === report.family)!;
      const result = await downloadGoogleFamily(need, { subsets });
      console.log(result.error ? `✗ ${need.family}: ${result.error}` : `✓ ${need.family}: downloaded ${result.files} file(s) from Google Fonts`);
    }
    reports = await fontReports(needs);
  }

  const css = renderFontsCss(reports);
  const current = await readFile(OUTPUT, "utf8").catch(() => "");
  const label = relative(ROOT, OUTPUT);

  for (const report of reports) {
    if (report.faces.length === 0) {
      console.log(`! ${report.family}: no font files. Add them to public/fonts/${fontSlug(report.family)}/ or run \`pnpm fonts:sync --google\`.`);
    } else if (report.missingWeights.length > 0) {
      console.log(`! ${report.family}: missing ${report.missingWeights.join(", ")}`);
    } else {
      console.log(`✓ ${report.family}: ${report.faces.length} face(s)`);
    }
  }

  if (check) {
    if (current !== css) {
      console.error(`✗ ${label} is out of date. Run \`pnpm fonts:sync\`.`);
      process.exit(1);
    }
    console.log(`✓ ${label} is up to date.`);
    return;
  }
  if (current !== css) {
    await writeFile(OUTPUT, css);
    console.log(`✓ Wrote ${label}`);
  } else {
    console.log(`✓ ${label} unchanged.`);
  }
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
