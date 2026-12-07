/**
 * pnpm ds:spec <Name | path/to/Name.figma.json> [--variant "Size=Lg"]
 *
 * Summarises a component spec exported by the Figma plugin for the agent:
 * every bound token is resolved to its CSS variable and the matching Tailwind
 * utility from src/styles/tokens.css, so components can be written without
 * guessing (and without spending Figma MCP calls).
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { cssVarName, type TokensConfig } from "../tokens/tailwind-v4.js";

const ROOT = join(import.meta.dirname, "../..");

type Tokenized = number | string | { value: number | string; token: string };
type Paint = { color?: string; token?: string; type?: string };

export type SpecNode = {
  name: string;
  type: string;
  visible?: boolean;
  size?: { width: number; height: number };
  layout?: {
    direction: "row" | "column";
    gap?: Tokenized;
    padding?: { top?: Tokenized; right?: Tokenized; bottom?: Tokenized; left?: Tokenized };
    align?: { main?: string; cross?: string };
  };
  sizing?: { horizontal?: string; vertical?: string };
  radius?: Tokenized | Record<string, Tokenized | undefined>;
  fills?: Paint[];
  strokes?: Paint[];
  strokeWeight?: Tokenized;
  opacity?: number;
  effectStyle?: string;
  text?: {
    characters?: string;
    style?: string;
    fontFamily?: Tokenized;
    fontWeight?: Tokenized;
    fontSize?: Tokenized;
    lineHeight?: Tokenized;
    letterSpacing?: Tokenized;
  };
  component?: string;
  children?: SpecNode[];
};

export type ComponentSpec = {
  format: string;
  name: string;
  file?: { name?: string; key?: string | null };
  node?: { id: string; name: string; type: string };
  url?: string | null;
  /** The PNG the plugin saves next to the spec (whole set, `scale`x). */
  image?: { file: string; scale: number; width: number; height: number } | null;
  sets: {
    name: string;
    id: string;
    properties: Record<string, { type: string; default?: unknown; values?: string[] }>;
    /** The designer's component description (Markdown when Figma has it), for the usage docs. */
    description?: string;
    /** Documentation links set on the component in Figma. */
    links?: string[];
    variants: {
      name: string;
      id: string;
      description?: string;
      props: Record<string, string>;
      tree: SpecNode;
      /** Position on the exported PNG, in Figma px. */
      bounds?: { x: number; y: number; width: number; height: number };
    }[];
  }[];
  warnings?: string[];
};

/** Maps token references to CSS variables and Tailwind utilities using the generated tokens.css. */
export class TokenResolver {
  private themeByVar = new Map<string, string[]>();
  private typographyByVar = new Map<string, string>();

  constructor(
    private config: TokensConfig,
    tokensCss: string,
  ) {
    const theme = tokensCss.match(/@theme(?:\s+inline)?\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    for (const m of theme.matchAll(/^\s*(--[\w-]+):\s*var\((--[\w-]+)\);/gm)) {
      const list = this.themeByVar.get(m[2] ?? "") ?? [];
      list.push(m[1] ?? "");
      this.themeByVar.set(m[2] ?? "", list);
    }
    for (const m of tokensCss.matchAll(/@utility\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)) {
      for (const v of (m[2] ?? "").matchAll(/var\((--[\w-]+)\)/g)) {
        if (!this.typographyByVar.has(v[1] ?? "")) this.typographyByVar.set(v[1] ?? "", m[1] ?? "");
      }
    }
  }

  cssVar(token: string): string {
    return cssVarName(token.replace(/^\{|\}$/g, "").split("."), this.config);
  }

  /** e.g. ("bg", "{semantic.background.brand.default}") → "bg-background-brand-default" */
  utility(prefix: string, token: string): string | undefined {
    const keys = this.themeByVar.get(this.cssVar(token)) ?? [];
    const namespaces: Record<string, string[]> = {
      bg: ["--color-"], text: ["--color-"], border: ["--color-"], fill: ["--color-"],
      gap: ["--spacing-"], p: ["--spacing-"], px: ["--spacing-"], py: ["--spacing-"],
      pt: ["--spacing-"], pr: ["--spacing-"], pb: ["--spacing-"], pl: ["--spacing-"],
      w: ["--spacing-"], h: ["--spacing-"], rounded: ["--radius-"],
    };
    for (const ns of namespaces[prefix] ?? []) {
      const key = keys.find((k) => k.startsWith(ns));
      if (key) return `${prefix}-${key.slice(ns.length)}`;
    }
    return undefined;
  }

  typographyUtility(token: string): string | undefined {
    return this.typographyByVar.get(this.cssVar(token));
  }
}

function raw(value: Tokenized | undefined): string {
  if (value === undefined) return "";
  return typeof value === "object" ? String(value.value) : String(value);
}

function describe(value: Tokenized | undefined, prefix: string, r: TokenResolver, unit = "px"): string {
  if (value === undefined) return "";
  if (typeof value !== "object") return typeof value === "number" ? `${value}${unit} (no token)` : String(value);
  const utility = r.utility(prefix, value.token);
  return `${value.value}${typeof value.value === "number" ? unit : ""} ${value.token} → ${utility ?? `var(${r.cssVar(value.token)})`}`;
}

function describePaint(paint: Paint, prefix: string, r: TokenResolver): string {
  if (!paint.color) return paint.type ?? "?";
  if (!paint.token) return `${paint.color} (no token)`;
  return `${paint.color} ${paint.token} → ${r.utility(prefix, paint.token) ?? `var(${r.cssVar(paint.token)})`}`;
}

function sameValue(a?: Tokenized, b?: Tokenized): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function renderNode(node: SpecNode, r: TokenResolver, depth = 0): string[] {
  const pad = "  ".repeat(depth + 1);
  const head = [`${pad}[${node.type}] ${node.name}`];
  if (node.visible === false) head.push("(hidden)");
  if (node.component) head.push(`→ ${node.component}`);
  if (node.size) head.push(`${node.size.width}×${node.size.height}`);
  if (node.sizing) head.push(`sizing ${node.sizing.horizontal?.toLowerCase()}/${node.sizing.vertical?.toLowerCase()}`);
  const lines = [head.join("  ")];
  const detail = (label: string, text: string) => text && lines.push(`${pad}    ${label}: ${text}`);

  if (node.layout) {
    const { padding = {}, gap, direction, align } = node.layout;
    detail("layout", `${direction}, align ${align?.main?.toLowerCase()}/${align?.cross?.toLowerCase()}`);
    detail("gap", describe(gap, "gap", r));
    if (sameValue(padding.left, padding.right) && sameValue(padding.top, padding.bottom)) {
      if (raw(padding.left) !== "0") detail("padding-x", describe(padding.left, "px", r));
      if (raw(padding.top) !== "0") detail("padding-y", describe(padding.top, "py", r));
    } else {
      detail("padding-top", describe(padding.top, "pt", r));
      detail("padding-right", describe(padding.right, "pr", r));
      detail("padding-bottom", describe(padding.bottom, "pb", r));
      detail("padding-left", describe(padding.left, "pl", r));
    }
  }
  if (node.radius !== undefined) {
    if (typeof node.radius === "object" && !("value" in node.radius)) {
      for (const [corner, value] of Object.entries(node.radius)) detail(`radius-${corner}`, describe(value, "rounded", r));
    } else {
      detail("radius", describe(node.radius as Tokenized, "rounded", r));
    }
  }
  const isText = node.type === "TEXT";
  for (const fill of node.fills ?? []) detail(isText ? "color" : "background", describePaint(fill, isText ? "text" : "bg", r));
  for (const stroke of node.strokes ?? []) detail("border", `${describePaint(stroke, "border", r)} ${describe(node.strokeWeight, "", r)}`.trim());
  if (node.opacity !== undefined) detail("opacity", String(node.opacity));
  if (node.effectStyle) detail("effect", node.effectStyle);

  if (node.text) {
    const t = node.text;
    detail("text", JSON.stringify(t.characters ?? ""));
    const typeToken = [t.fontSize, t.lineHeight, t.letterSpacing, t.fontWeight]
      .map((v) => (typeof v === "object" ? r.typographyUtility(v.token) : undefined))
      .find(Boolean);
    detail(
      "type",
      [
        typeToken ? `→ ${typeToken}` : "(no type token)",
        t.style ? `style "${t.style}"` : "",
        `${raw(t.fontFamily)} ${raw(t.fontWeight)} ${raw(t.fontSize)}/${raw(t.lineHeight)} ls ${raw(t.letterSpacing)}`,
      ].filter(Boolean).join("  "),
    );
  }
  for (const child of node.children ?? []) lines.push(...renderNode(child, r, depth + 1));
  return lines;
}

export function renderSpec(spec: ComponentSpec, r: TokenResolver, variantFilter?: string): string {
  const lines = [
    `${spec.name}  (${spec.format}${spec.file?.name ? `, file "${spec.file.name}"` : ""}${spec.node ? `, node ${spec.node.id}` : ""})`,
  ];
  if (spec.url) lines.push(spec.url);
  for (const warning of spec.warnings ?? []) lines.push(`! ${warning}`);

  for (const set of spec.sets) {
    lines.push("", `Set: ${set.name}`);
    if (set.description) lines.push("Description:", ...set.description.split("\n").map((l) => `  ${l}`));
    if (set.links?.length) lines.push(`Docs: ${set.links.join(", ")}`);
    lines.push("Properties:");
    for (const [name, def] of Object.entries(set.properties)) {
      const values = def.values ? `  ${def.values.join(" | ")}` : "";
      lines.push(`  ${name}: ${def.type}${values}  (default ${JSON.stringify(def.default)})`);
    }
    const filters = (variantFilter ?? "").split(",").map((f) => f.trim()).filter(Boolean);
    const variants = set.variants.filter((v) => filters.every((f) => v.name.split(", ").includes(f)));
    lines.push("", `Variants: ${variants.length} of ${set.variants.length}${filters.length ? ` matching ${filters.join(", ")}` : ""}`);
    for (const variant of variants) {
      lines.push("", `Variant: ${variant.name}`, ...(variant.description ? [`  "${variant.description}"`] : []), ...renderNode(variant.tree, r));
    }
  }
  return lines.join("\n");
}

export async function loadResolver(): Promise<TokenResolver> {
  const config = JSON.parse(await readFile(join(ROOT, "tokens/tokens.config.json"), "utf8")) as TokensConfig;
  const css = await readFile(join(ROOT, config.output), "utf8");
  if (!/@theme/.test(css)) {
    console.warn("! No tokens yet, so token references can't be mapped to utilities. Run /sync-tokens first.");
  }
  return new TokenResolver(config, css);
}

async function main() {
  const args = process.argv.slice(2);
  const target = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--variant");
  const variantIndex = args.indexOf("--variant");
  const variant = variantIndex >= 0 ? args[variantIndex + 1] : undefined;
  if (!target) throw new Error('Usage: pnpm ds:spec <Name | file.figma.json> [--variant "Size=Lg,State=Default"]');

  const path = target.endsWith(".json") ? resolve(ROOT, target) : join(ROOT, "design/components", `${target}.figma.json`);
  const spec = JSON.parse(await readFile(path, "utf8")) as ComponentSpec;
  console.log(renderSpec(spec, await loadResolver(), variant));
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
