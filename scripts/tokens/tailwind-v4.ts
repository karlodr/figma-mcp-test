/**
 * Renders DTCG design tokens (already loaded and resolved by Style Dictionary)
 * into a Tailwind CSS v4 stylesheet:
 *
 *   :root { raw tokens }            one section per token group
 *   [data-theme="x"] { … }          overrides for non-default Figma modes
 *   @layer base { :root { … } }     collections marked `"layer": "base"` (shadcn bridge)
 *   @theme inline { … }             Tailwind namespaces (--color-*, --spacing-*, …)
 *   @utility text-* { … }           responsive typography: variable-based type groups and
 *                                   Figma text styles ($type typography), see renderTextStyles
 *
 * Pure function, no I/O, so it can be unit tested without Style Dictionary.
 */

export type TokenValue = unknown;

export type FlatToken = {
  /** Full DTCG path, first segment is the collection (file root group). */
  path: string[];
  type?: string;
  /** Value with references resolved. */
  value: TokenValue;
  /** Value as written in the JSON (may be a `{reference}`). */
  original: TokenValue;
  /** Non-default Figma modes: mode slug → value or `{reference}`. */
  modes?: Record<string, TokenValue>;
  /** Set on deprecated aliases (tokens.config.json "deprecated"): the token path to use instead. */
  deprecated?: string;
};

export type CollectionConfig = {
  title?: string;
  /** Prefix for CSS variable names. Defaults to none (the collection name is dropped). */
  prefix?: string;
  /** Emit inside `@layer <name> { :root { … } }` instead of the main `:root`. */
  layer?: string;
  /** Overrides the global `modeSelector` for this collection. */
  modeSelector?: string;
};

export type TokensConfig = {
  output: string;
  collections?: Record<string, CollectionConfig>;
  /** Selector for non-default modes. `{mode}` is replaced by the mode slug. */
  modeSelector?: string;
  /**
   * Renamed or removed tokens kept for one more sync: old token path → new token path
   * (dot paths with the collection, e.g. "semantic.background.brand.default").
   * The old CSS variable and utilities point at the new token; ds:audit warns where they're used.
   */
  deprecated?: Record<string, string>;
  theme?: {
    /** First path segment (after the collection) → Tailwind namespace. Colors are always mapped. */
    groups?: Record<string, string>;
    /** Extra @theme keys pointing at a CSS variable name (without `--`). */
    aliases?: Record<string, string>;
  };
  typography?: {
    /**
     * First path segment (after the collection) holding variable-based type styles:
     * <group>/<viewport>/<style…>/<prop>. Leave out when type comes from Figma text styles only.
     */
    group?: string;
    /** CSS variable (without `--`) used as font-family for every text-* utility. */
    fontFamily?: string;
    /** Viewport name → breakpoint token name. `null` marks the base (mobile-first) viewport. */
    viewports?: Record<string, string | null>;
    /** Also emit --text-N / --leading-N / --tracking-N scales from the type values. */
    scales?: boolean;
  };
};

export type RenderOptions = {
  /** Shown in the header as "Synced from Figma: …". */
  source?: string;
};

const TYPE_PROPERTIES: Record<string, string> = {
  family: "font-family",
  "font-family": "font-family",
  size: "font-size",
  "font-size": "font-size",
  "line-height": "line-height",
  "letter-spacing": "letter-spacing",
  weight: "font-weight",
  "font-weight": "font-weight",
};

const REFERENCE = /^\{([^{}]+)\}$/;

export function slugSegment(segment: string): string {
  return segment
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function cssVarName(path: string[], config: TokensConfig): string {
  const [collection, ...rest] = path;
  const prefix = config.collections?.[collection ?? ""]?.prefix;
  const segments = [prefix, ...rest].filter((s): s is string => Boolean(s)).map(slugSegment);
  return `--${segments.join("-")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toHexByte(n: number): string {
  return Math.round(Math.min(1, Math.max(0, n)) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
}

/** Formats a resolved DTCG value as a CSS value. */
export function formatValue(value: TokenValue, type?: string): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);

  if (Array.isArray(value) && value.every(isRecord)) {
    // shadow with several layers
    return value.map((layer) => formatValue(layer, type)).join(", ");
  }

  if (Array.isArray(value)) {
    // fontFamily: ["Montserrat", "Open Sans", "sans-serif"]
    return value
      .map((family) => {
        const name = String(family);
        return /\s/.test(name) && !/^["']/.test(name) ? `"${name}"` : name;
      })
      .join(", ");
  }

  if (isRecord(value)) {
    // dimension / duration: { value: 16, unit: "px" }
    if (typeof value.value === "number" && typeof value.unit === "string") {
      return `${value.value}${value.unit}`;
    }
    // shadow layer: { color, offsetX, offsetY, blur, spread, inset? }
    if ("offsetX" in value && "color" in value) return formatShadowLayer(value, (v) => formatValue(v));
    // color (DTCG 2025.10): { colorSpace, components, alpha?, hex? }
    if (typeof value.hex === "string") {
      const alpha = typeof value.alpha === "number" ? value.alpha : 1;
      return alpha < 1 ? `${value.hex.toUpperCase()}${toHexByte(alpha)}` : value.hex.toUpperCase();
    }
  }

  throw new Error(`Cannot format ${type ?? "token"} value ${JSON.stringify(value)}`);
}

function formatShadowLayer(layer: Record<string, unknown>, part: (value: unknown, key: string) => string): string {
  const parts = ["offsetX", "offsetY", "blur", "spread"].map((key) => part(layer[key] ?? 0, key));
  const css = `${parts.join(" ")} ${part(layer.color, "color")}`;
  return layer.inset === true ? `inset ${css}` : css;
}

function numericPx(value: TokenValue): number | null {
  if (isRecord(value) && typeof value.value === "number" && value.unit === "px") return value.value;
  if (typeof value === "string") {
    const match = value.match(/^(-?\d+(?:\.\d+)?)px$/);
    if (match) return Number(match[1]);
  }
  return null;
}

function scaleKey(n: number): string {
  return String(Math.abs(n)).replace(".", "_");
}

type Context = {
  config: TokensConfig;
  byPath: Map<string, FlatToken>;
};

function referenceToVar(raw: TokenValue, ctx: Context): string | null {
  if (typeof raw !== "string") return null;
  const match = raw.match(REFERENCE);
  if (!match) return null;
  const target = ctx.byPath.get(match[1] ?? "");
  if (!target) throw new Error(`Unknown token reference ${raw}`);
  return `var(${cssVarName(target.path, ctx.config)})`;
}

/** `var(--x)` for a `{reference}`, otherwise the formatted resolved value. */
function part(original: TokenValue, resolved: TokenValue, ctx: Context): string {
  return referenceToVar(original, ctx) ?? formatValue(resolved);
}

/** Shadows keep `var()` for every referenced field (color, offsets…). */
function shadowCss(token: FlatToken, ctx: Context): string {
  const originals = Array.isArray(token.original) ? token.original : [token.original];
  const resolved = Array.isArray(token.value) ? token.value : [token.value];
  return originals
    .map((layer, i) => {
      const original = isRecord(layer) ? layer : {};
      const value = isRecord(resolved[i]) ? (resolved[i] as Record<string, unknown>) : {};
      return formatShadowLayer(value, (v, key) => part(original[key], v, ctx));
    })
    .join(", ");
}

/** `var(--x)` when the token is an alias, otherwise the literal value. */
function cssValue(token: FlatToken, ctx: Context): string {
  const alias = referenceToVar(token.original, ctx);
  if (alias) return alias;
  if (token.type === "shadow") return shadowCss(token, ctx);
  return formatValue(token.value, token.type);
}

const TYPOGRAPHY_FIELDS: [field: string, cssProperty: string][] = [
  ["fontFamily", "font-family"],
  ["fontSize", "font-size"],
  ["lineHeight", "line-height"],
  ["letterSpacing", "letter-spacing"],
  ["fontWeight", "font-weight"],
  ["fontStyle", "font-style"],
  ["textTransform", "text-transform"],
  ["textDecoration", "text-decoration"],
];

/** A typography token as `[css property, sub-variable name, value]` rows. */
function typographyParts(token: FlatToken, ctx: Context): [string, string, string][] {
  const original = isRecord(token.original) ? token.original : {};
  const value = isRecord(token.value) ? token.value : {};
  const base = cssVarName(token.path, ctx.config);
  return TYPOGRAPHY_FIELDS.filter(([field]) => value[field] !== undefined).map(([field, property]) => [
    property,
    `${base}-${property}`,
    part(original[field], value[field], ctx),
  ]);
}

function modeValue(token: FlatToken, raw: TokenValue, ctx: Context): string {
  return referenceToVar(raw, ctx) ?? formatValue(raw, token.type);
}

function collectionOrder(tokens: FlatToken[], config: TokensConfig): string[] {
  const configured = Object.keys(config.collections ?? {});
  const found = new Set(tokens.map((t) => t.path[0] ?? ""));
  const rest = [...found].filter((c) => !configured.includes(c)).sort();
  return [...configured.filter((c) => found.has(c)), ...rest];
}

function sectionTitle(token: FlatToken, config: TokensConfig): string {
  const [collection = "", ...rest] = token.path;
  const title = config.collections?.[collection]?.title ?? collection;
  const groups = rest.slice(0, -1);
  return groups.length > 0 ? `${title}: ${groups.join(" / ")}` : title;
}

function renderDeclarations(tokens: FlatToken[], ctx: Context, indent: string): string[] {
  const lines: string[] = [];
  let currentSection = "";
  for (const token of tokens) {
    const section = sectionTitle(token, ctx.config);
    if (section !== currentSection) {
      if (currentSection) lines.push("");
      lines.push(`${indent}/* ${section} */`);
      currentSection = section;
    }
    if (token.type === "typography") {
      for (const [, name, value] of typographyParts(token, ctx)) lines.push(`${indent}${name}: ${value};`);
      continue;
    }
    lines.push(`${indent}${cssVarName(token.path, ctx.config)}: ${cssValue(token, ctx)};`);
  }
  return lines;
}

function assertUniqueNames(tokens: FlatToken[], config: TokensConfig): void {
  const seen = new Map<string, string>();
  for (const token of tokens) {
    const name = cssVarName(token.path, config);
    const path = token.path.join(".");
    const existing = seen.get(name);
    if (existing) {
      throw new Error(`Tokens ${existing} and ${path} both map to ${name}. Set a collection prefix.`);
    }
    seen.set(name, path);
  }
}

function renderModes(tokens: FlatToken[], ctx: Context): string[] {
  const bySelector = new Map<string, string[]>();
  for (const token of tokens) {
    if (!token.modes) continue;
    const collection = token.path[0] ?? "";
    const template =
      ctx.config.collections?.[collection]?.modeSelector ??
      ctx.config.modeSelector ??
      '[data-theme="{mode}"]';
    for (const [mode, raw] of Object.entries(token.modes)) {
      const selector = template.replaceAll("{mode}", slugSegment(mode));
      const lines = bySelector.get(selector) ?? [];
      lines.push(`  ${cssVarName(token.path, ctx.config)}: ${modeValue(token, raw, ctx)};`);
      bySelector.set(selector, lines);
    }
  }
  return [...bySelector.entries()].flatMap(([selector, lines]) => [
    "",
    `${selector} {`,
    ...lines,
    "}",
  ]);
}

type ThemeEntries = Map<string, string>;

function addTheme(entries: ThemeEntries, key: string, value: string): void {
  const existing = entries.get(key);
  if (existing !== undefined && existing !== value) {
    throw new Error(`@theme key ${key} would be both "${existing}" and "${value}"`);
  }
  entries.set(key, value);
}

function isTypographyToken(token: FlatToken, config: TokensConfig): boolean {
  const group = config.typography?.group;
  return Boolean(group) && token.path[1] === group;
}

function breakpointValues(tokens: FlatToken[], config: TokensConfig): Map<string, string> {
  const groups = config.theme?.groups ?? {};
  const breakpointGroups = Object.keys(groups).filter((g) => groups[g] === "breakpoint");
  const result = new Map<string, string>();
  for (const token of tokens) {
    if (token.path.length !== 3 || !breakpointGroups.includes(token.path[1] ?? "")) continue;
    result.set(slugSegment(token.path[2] ?? ""), formatValue(token.value, token.type));
  }
  return result;
}

function renderTheme(tokens: FlatToken[], ctx: Context): string[] {
  const { config } = ctx;
  const groups = config.theme?.groups ?? {};
  const entries: ThemeEntries = new Map();

  for (const token of tokens) {
    if (isTypographyToken(token, config) || token.type === "typography") continue;
    const ref = `var(${cssVarName(token.path, config)})`;
    const rest = token.path.slice(1).map(slugSegment);

    if (token.type === "color") {
      addTheme(entries, `--color-${rest.join("-")}`, ref);
      continue;
    }

    // Effect styles from the Figma plugin: shadow/<name> → shadow-<name>, blur/<name> → blur-<name>.
    const typed = token.type === "shadow" ? "shadow" : rest[0] === "blur" && token.type === "dimension" ? "blur" : undefined;
    const namespace = groups[token.path[1] ?? ""] ?? typed;
    if (!namespace || rest.length < 2) continue;
    const key = `--${namespace}-${rest.slice(1).join("-")}`;
    // Breakpoints end up in @media queries, which cannot read CSS variables.
    const value = namespace === "breakpoint" ? formatValue(token.value, token.type) : ref;
    addTheme(entries, key, value);
  }

  const known = new Set(tokens.map((t) => cssVarName(t.path, config)));
  for (const [key, target] of Object.entries(config.theme?.aliases ?? {})) {
    if (!known.has(`--${target}`)) throw new Error(`Theme alias ${key} points at unknown --${target}`);
    addTheme(entries, key, `var(--${target})`);
  }

  if (config.typography?.scales) {
    for (const token of tokens) {
      if (!isTypographyToken(token, config)) continue;
      const prop = token.path.at(-1);
      const px = numericPx(token.value);
      if (px === null) continue;
      if (prop === "size" || prop === "font-size") addTheme(entries, `--text-${scaleKey(px)}`, `${px}px`);
      if (prop === "line-height") addTheme(entries, `--leading-${scaleKey(px)}`, `${px}px`);
      if (prop === "letter-spacing") {
        addTheme(entries, `--tracking-${scaleKey(px)}`, `${Math.abs(px)}px`);
      }
    }
  }

  const sorted = [...entries.entries()].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  return ["", "@theme inline {", ...sorted.map(([k, v]) => `  ${k}: ${v};`), "}"];
}

type TypeStyle = Map<string, Map<string, string>>; // viewport → css property → value

function renderTypography(tokens: FlatToken[], ctx: Context, taken: Set<string>): string[] {
  const typography = ctx.config.typography;
  if (!typography) return [];

  const viewports = typography.viewports ?? {};
  const styles = new Map<string, TypeStyle>();

  for (const token of tokens) {
    if (!isTypographyToken(token, ctx.config)) continue;
    const [viewport = "", ...rest] = token.path.slice(2).map(slugSegment);
    const prop = rest.pop() ?? "";
    const cssProperty = TYPE_PROPERTIES[prop];
    if (!(viewport in viewports)) {
      throw new Error(`Unknown typography viewport "${viewport}" in ${token.path.join(".")}`);
    }
    if (!cssProperty || rest.length === 0) {
      throw new Error(`Unexpected typography token ${token.path.join(".")}`);
    }
    const key = rest.join("-");
    const style = styles.get(key) ?? new Map();
    const props = style.get(viewport) ?? new Map<string, string>();
    props.set(cssProperty, `var(${cssVarName(token.path, ctx.config)})`);
    style.set(viewport, props);
    styles.set(key, style);
  }

  // Drop the last key segment (usually the weight) when it is the only variant of that style.
  const siblings = new Map<string, number>();
  for (const key of styles.keys()) {
    const parent = key.split("-").slice(0, -1).join("-");
    siblings.set(parent, (siblings.get(parent) ?? 0) + 1);
  }

  const viewportOrder = orderedViewports(tokens, ctx.config);

  const fontFamily = typography.fontFamily ? `var(--${typography.fontFamily})` : null;
  const lines: string[] = [];
  const keys = [...styles.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

  for (const key of keys) {
    const segments = key.split("-");
    const parent = segments.slice(0, -1).join("-");
    const name = segments.length > 1 && siblings.get(parent) === 1 ? parent : key;
    const style = styles.get(key)!;
    taken.add(name);

    lines.push("", `@utility text-${name} {`);
    for (const viewport of viewportOrder) {
      const props = style.get(viewport.name);
      if (!props) continue;
      const indent = viewport.query ? "    " : "  ";
      const body: string[] = [];
      if (!viewport.query && fontFamily && !props.has("font-family")) {
        body.push(`${indent}font-family: ${fontFamily};`);
      }
      for (const property of ["font-family", "font-size", "line-height", "letter-spacing", "font-weight"]) {
        const value = props.get(property);
        if (value) body.push(`${indent}${property}: ${value};`);
      }
      if (viewport.query) lines.push("", `  @media ${viewport.query} {`, ...body, "  }");
      else lines.push(...body);
    }
    lines.push("}");
  }
  return lines;
}

type Viewport = { name: string; query: string | null; px: number };

function orderedViewports(tokens: FlatToken[], config: TokensConfig): Viewport[] {
  const viewports = config.typography?.viewports ?? {};
  const breakpoints = breakpointValues(tokens, config);
  return Object.entries(viewports)
    .map(([name, breakpoint]) => {
      if (breakpoint === null) return { name, query: null, px: -1 };
      const value = breakpoints.get(slugSegment(breakpoint));
      if (!value) throw new Error(`Typography viewport "${name}" uses unknown breakpoint "${breakpoint}"`);
      return { name, query: `(width >= ${value})`, px: numericPx(value) ?? 0 };
    })
    .sort((a, b) => a.px - b.px);
}

/**
 * Figma text styles ($type typography) → `@utility text-<name>`.
 * Styles named `<viewport>/<name>` (e.g. Mobile/Heading/XL + Desktop/Heading/XL,
 * viewports from typography.viewports) merge into one responsive utility.
 */
function renderTextStyles(tokens: FlatToken[], ctx: Context, taken: Set<string>): string[] {
  const textTokens = tokens.filter((t) => t.type === "typography");
  if (textTokens.length === 0) return [];
  const viewports = orderedViewports(tokens, ctx.config);
  const viewportNames = new Set(viewports.map((v) => v.name));
  const styles = new Map<string, Map<string, FlatToken>>(); // utility → viewport → token

  for (const token of textTokens) {
    const segments = token.path.slice(2).map(slugSegment); // drop collection + group ("text")
    const viewport = segments.length > 1 && viewportNames.has(segments[0] ?? "") ? segments.shift()! : "";
    const name = segments.join("-");
    const style = styles.get(name) ?? new Map<string, FlatToken>();
    style.set(viewport, token);
    styles.set(name, style);
  }

  const lines: string[] = [];
  for (const name of [...styles.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
    if (taken.has(name)) throw new Error(`Two typography sources define text-${name}. Remove one of them.`);
    taken.add(name);
    const style = styles.get(name)!;
    // Base: the unprefixed style, else the smallest viewport. Larger viewports go in @media.
    const ordered = viewports.filter((v) => style.has(v.name));
    const baseKey = style.has("") ? "" : (ordered.shift()?.name ?? "");
    lines.push("", `@utility text-${name} {`);
    for (const [property, variable] of typographyParts(style.get(baseKey)!, ctx)) {
      lines.push(`  ${property}: var(${variable});`);
    }
    for (const viewport of ordered) {
      if (!viewport.query || viewport.name === baseKey) continue;
      lines.push("", `  @media ${viewport.query} {`);
      for (const [property, variable] of typographyParts(style.get(viewport.name)!, ctx)) {
        lines.push(`    ${property}: var(${variable});`);
      }
      lines.push("  }");
    }
    lines.push("}");
  }
  return lines;
}

/** Alias tokens for tokens.config.json "deprecated": old path → the new token. */
export function deprecatedAliases(tokens: FlatToken[], config: TokensConfig): FlatToken[] {
  const byPath = new Map(tokens.map((t) => [t.path.join("."), t]));
  return Object.entries(config.deprecated ?? {}).map(([oldPath, newPath]) => {
    if (byPath.has(oldPath)) {
      throw new Error(`Deprecated token ${oldPath} still exists. Remove it from "deprecated" in tokens.config.json.`);
    }
    const target = byPath.get(newPath);
    if (!target) throw new Error(`Deprecated token ${oldPath} points at unknown token ${newPath}.`);
    return { path: oldPath.split("."), type: target.type, value: target.value, original: `{${newPath}}`, deprecated: newPath };
  });
}

/** `--old: var(--new); /* deprecated: use --new *\/` (one per sub-variable for text styles). */
function renderDeprecated(aliases: FlatToken[], ctx: Context): string[] {
  if (aliases.length === 0) return [];
  const lines = ["", "  /* Deprecated: kept so existing classes keep working. Switch to the new names (ds:audit lists them). */"];
  for (const alias of aliases) {
    const target = ctx.byPath.get(alias.deprecated ?? "")!;
    const oldBase = cssVarName(alias.path, ctx.config);
    if (target.type === "typography") {
      for (const [property, name] of typographyParts(target, ctx)) {
        lines.push(`  ${oldBase}-${property}: var(${name}); /* deprecated: use ${name} */`);
      }
      continue;
    }
    const newVar = cssVarName(target.path, ctx.config);
    lines.push(`  ${oldBase}: var(${newVar}); /* deprecated: use ${newVar} */`);
  }
  return lines;
}

export function renderTailwindV4(
  tokens: FlatToken[],
  config: TokensConfig,
  options: RenderOptions = {},
): string {
  const ctx: Context = {
    config,
    byPath: new Map(tokens.map((t) => [t.path.join("."), t])),
  };
  const aliases = deprecatedAliases(tokens, config);
  assertUniqueNames([...tokens, ...aliases], config);

  if (tokens.length === 0) {
    return [
      "/* GENERATED by `pnpm tokens:build` from tokens/*.tokens.json. Do not edit by hand. */",
      "/* No tokens yet. Export variables and styles with the Figma plugin, then run /sync-tokens. */",
      "",
    ].join("\n");
  }

  const order = collectionOrder(tokens, config);
  const inCollection = (c: string) => tokens.filter((t) => t.path[0] === c);
  const rootCollections = order.filter((c) => !config.collections?.[c]?.layer);
  const layered = order.filter((c) => config.collections?.[c]?.layer);

  const lines: string[] = [
    "/* GENERATED by `pnpm tokens:build` from tokens/*.tokens.json. Do not edit by hand. */",
    `/* Synced from Figma: ${options.source ?? "unknown file"} */`,
    "",
    ":root {",
  ];
  rootCollections.forEach((collection, index) => {
    if (index > 0) lines.push("");
    lines.push(...renderDeclarations(inCollection(collection), ctx, "  "));
  });
  lines.push(...renderDeprecated(aliases, ctx));
  lines.push("}");

  lines.push(...renderModes(tokens, ctx));

  for (const collection of layered) {
    const layer = config.collections?.[collection]?.layer;
    lines.push(
      "",
      `@layer ${layer} {`,
      "  :root {",
      ...renderDeclarations(inCollection(collection), ctx, "    "),
      "  }",
      "}",
    );
  }

  lines.push(...renderTheme([...tokens, ...aliases], ctx));
  const utilities = new Set<string>();
  lines.push(...renderTypography(tokens, ctx, utilities));
  lines.push(...renderTextStyles([...tokens, ...aliases.filter((a) => a.type === "typography")], ctx, utilities));

  return `${lines.join("\n")}\n`;
}
