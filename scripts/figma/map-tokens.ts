import type {
  FigmaColor,
  FigmaLocalVariablesResponse,
  FigmaVariable,
  FigmaVariableAlias,
  FigmaVariableValue,
  MappedToken,
} from "./types.js";

export type CollectionKind =
  | "primitive-color"
  | "primitive-type"
  | "semantic-color"
  | "semantic-type"
  | "spacing"
  | "border"
  | "breakpoints"
  | "grid"
  | "other";

export type McpVariableDefs = Record<string, string | number>;

const COLLECTION_SECTION_ORDER: CollectionKind[] = [
  "primitive-color",
  "primitive-type",
  "semantic-color",
  "semantic-type",
  "spacing",
  "border",
  "breakpoints",
  "grid",
  "other",
];

const COLLECTION_SECTION_LABEL: Record<CollectionKind, string> = {
  "primitive-color": "Primitive: Color",
  "primitive-type": "Primitive: Type",
  "semantic-color": "Semantic: Color",
  "semantic-type": "Semantic: Type",
  spacing: "Spacing",
  border: "Border",
  breakpoints: "Breakpoints",
  grid: "Grid",
  other: "Other",
};

const SEMANTIC_COLOR_PREFIXES = [
  "content-",
  "surface-",
  "background-",
  "border-",
  "overlay-",
] as const;

function isVariableAlias(
  value: FigmaVariableValue,
): value is FigmaVariableAlias {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "VARIABLE_ALIAS"
  );
}

function isFigmaColor(value: FigmaVariableValue): value is FigmaColor {
  return (
    typeof value === "object" &&
    value !== null &&
    "r" in value &&
    "g" in value &&
    "b" in value
  );
}

export function figmaNameToCssSegment(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\//g, "-")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function classifyCollection(collectionName: string): CollectionKind {
  const normalized = collectionName.trim().toLowerCase();

  if (normalized.startsWith("primitive:") || normalized.startsWith("primitive ")) {
    if (normalized.includes("type")) return "primitive-type";
    return "primitive-color";
  }

  if (normalized.startsWith("semantic:") || normalized.startsWith("semantic ")) {
    if (normalized.includes("type")) return "semantic-type";
    return "semantic-color";
  }

  if (normalized === "spacing") return "spacing";
  if (normalized === "border") return "border";
  if (normalized === "breakpoints" || normalized === "breakpoint") {
    return "breakpoints";
  }
  if (normalized === "grid") return "grid";

  return "other";
}

function normalizeSemanticColorSegment(segment: string): string {
  return segment
    .replace(/^surfaces-/, "surface-")
    .replace(/^backgrounds-/, "background-")
    .replace(/^borders-/, "border-")
    .replace(/^overlays-/, "overlay-");
}

function inferSemanticColorCssVar(figmaName: string): string {
  const segment = normalizeSemanticColorSegment(figmaNameToCssSegment(figmaName));
  return `--${segment}`;
}

function inferTypeCssVar(figmaName: string, kind: "primitive-type" | "semantic-type"): string {
  const segment = figmaNameToCssSegment(figmaName);
  if (kind === "primitive-type") {
    if (segment.startsWith("font-family-") || segment.startsWith("family-")) {
      return `--${segment.replace(/^family-/, "font-family-")}`;
    }
    return `--type-${segment}`;
  }

  return `--type-${segment}`;
}

function inferLayoutCssVar(
  figmaName: string,
  kind: Exclude<CollectionKind, "primitive-color" | "primitive-type" | "semantic-color" | "semantic-type">,
): string {
  const segment = figmaNameToCssSegment(figmaName);

  if (kind === "spacing") {
    return `--spacing-${segment}`;
  }

  if (kind === "border") {
    const lower = figmaName.toLowerCase();
    if (lower.includes("radius") || segment.startsWith("radius-")) {
      const radiusSegment = segment.replace(/^radius-?/, "");
      return `--radius-${radiusSegment || segment}`;
    }
    if (lower.includes("width") || segment.startsWith("width-")) {
      const widthSegment = segment.replace(/^width-?/, "");
      return `--border-width-${widthSegment || segment}`;
    }
    return `--border-${segment}`;
  }

  if (kind === "breakpoints") {
    return `--breakpoint-${segment}`;
  }

  if (kind === "grid") {
    return `--grid-${segment}`;
  }

  const collectionSegment = figmaNameToCssSegment(kind);
  return `--${collectionSegment}-${segment}`;
}

export function toCssVarName(figmaName: string, collectionName: string): string {
  const kind = classifyCollection(collectionName);
  const segment = figmaNameToCssSegment(figmaName);

  switch (kind) {
    case "primitive-color":
      return `--primitive-${segment}`;
    case "primitive-type":
      return inferTypeCssVar(figmaName, "primitive-type");
    case "semantic-color":
      return inferSemanticColorCssVar(figmaName);
    case "semantic-type":
      return inferTypeCssVar(figmaName, "semantic-type");
    case "spacing":
    case "border":
    case "breakpoints":
    case "grid":
      return inferLayoutCssVar(figmaName, kind);
    default:
      return `--${figmaNameToCssSegment(collectionName)}-${segment}`;
  }
}

function toHex(color: FigmaColor): string {
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  const a = color.a ?? 1;

  const hex = [r, g, b]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

  if (a < 1) {
    const alpha = Math.round(a * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
    return `#${hex}${alpha}`;
  }

  return `#${hex}`;
}

function formatNumericValue(
  value: number,
  kind: CollectionKind,
  figmaName: string,
): string {
  const lowerName = figmaName.toLowerCase();

  if (kind === "semantic-type" || kind === "primitive-type") {
    if (lowerName.includes("weight")) return String(value);
    if (lowerName.includes("line-height") || lowerName.includes("line height")) {
      return `${value}px`;
    }
    if (lowerName.includes("letter-spacing") || lowerName.includes("tracking")) {
      return `${value}px`;
    }
  }

  if (
    kind === "spacing" ||
    kind === "border" ||
    kind === "breakpoints" ||
    kind === "grid"
  ) {
    return `${value}px`;
  }

  return `${value}px`;
}

function formatStringValue(value: string, kind: CollectionKind): string {
  const trimmed = value.trim();
  if (
    (kind === "primitive-type" || kind === "semantic-type") &&
    !trimmed.startsWith('"') &&
    !trimmed.startsWith("'") &&
    trimmed.includes(",")
  ) {
    return trimmed;
  }
  return trimmed;
}

function inferValueType(value: string | number, kind: CollectionKind): MappedToken["resolvedType"] {
  if (typeof value === "number") return "FLOAT";
  if (typeof value === "string" && value.startsWith("#")) return "COLOR";
  if (kind === "primitive-color" || kind === "semantic-color") return "COLOR";
  if (kind === "primitive-type" || kind === "semantic-type") return "STRING";
  return "FLOAT";
}

function resolveValue(
  value: FigmaVariableValue,
  variables: Record<string, FigmaVariable>,
  cssVarById: Map<string, string>,
  visiting: Set<string> = new Set(),
): string {
  if (isVariableAlias(value)) {
    if (visiting.has(value.id)) {
      throw new Error(`Circular variable alias detected: ${value.id}`);
    }

    const aliasVar = cssVarById.get(value.id);
    if (aliasVar) {
      return `var(${aliasVar})`;
    }

    const target = variables[value.id];
    if (!target) {
      throw new Error(`Unresolved variable alias: ${value.id}`);
    }

    visiting.add(value.id);
    const collectionDefaultMode =
      Object.values(target.valuesByMode)[0] ?? value;
    return resolveValue(collectionDefaultMode, variables, cssVarById, visiting);
  }

  if (isFigmaColor(value)) {
    return toHex(value);
  }

  if (typeof value === "number") {
    return `${value}px`;
  }

  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  return String(value);
}

function parseMcpVariableKey(key: string): { collection: string; figmaName: string } {
  const slashIndex = key.indexOf("/");
  if (slashIndex === -1) {
    return { collection: "Unknown", figmaName: key };
  }

  return {
    collection: key.slice(0, slashIndex).trim(),
    figmaName: key.slice(slashIndex + 1).trim(),
  };
}

function formatMcpValue(
  rawValue: string | number,
  kind: CollectionKind,
  figmaName: string,
): string {
  if (typeof rawValue === "number") {
    return formatNumericValue(rawValue, kind, figmaName);
  }

  const trimmed = rawValue.trim();
  if (trimmed.startsWith("#") || trimmed.startsWith("rgb") || trimmed.startsWith("hsl")) {
    return trimmed;
  }

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return formatNumericValue(Number(trimmed), kind, figmaName);
  }

  return formatStringValue(trimmed, kind);
}

export function mapMcpVariableDefsToTokens(defs: McpVariableDefs): MappedToken[] {
  const tokens: MappedToken[] = [];

  for (const [key, rawValue] of Object.entries(defs)) {
    const { collection, figmaName } = parseMcpVariableKey(key);
    const kind = classifyCollection(collection);
    const cssVar = toCssVarName(figmaName, collection);

    tokens.push({
      cssVar,
      value: formatMcpValue(rawValue, kind, figmaName),
      collection,
      collectionKind: kind,
      resolvedType: inferValueType(rawValue, kind),
      figmaName,
    });
  }

  return sortTokens(tokens);
}

export function mapFigmaVariablesToTokens(
  response: FigmaLocalVariablesResponse,
): MappedToken[] {
  const { variables, variableCollections } = response.meta;
  const cssVarById = new Map<string, string>();

  for (const variable of Object.values(variables)) {
    const collection = variableCollections[variable.variableCollectionId];
    const collectionName = collection?.name ?? "Unknown";
    cssVarById.set(variable.id, toCssVarName(variable.name, collectionName));
  }

  const tokens: MappedToken[] = [];

  for (const variable of Object.values(variables)) {
    const collection = variableCollections[variable.variableCollectionId];
    const collectionName = collection?.name ?? "Unknown";
    const kind = classifyCollection(collectionName);
    const defaultModeId = collection?.defaultModeId;
    const rawValue =
      (defaultModeId && variable.valuesByMode[defaultModeId]) ??
      Object.values(variable.valuesByMode)[0];

    if (rawValue === undefined) {
      continue;
    }

    tokens.push({
      cssVar: cssVarById.get(variable.id)!,
      value: resolveValue(rawValue, variables, cssVarById),
      collection: collectionName,
      collectionKind: kind,
      resolvedType: variable.resolvedType,
      figmaName: variable.name,
    });
  }

  return sortTokens(tokens);
}

function sortTokens(tokens: MappedToken[]): MappedToken[] {
  return tokens.sort((a, b) => {
    const kindOrder =
      COLLECTION_SECTION_ORDER.indexOf(a.collectionKind) -
      COLLECTION_SECTION_ORDER.indexOf(b.collectionKind);
    if (kindOrder !== 0) return kindOrder;
    return a.cssVar.localeCompare(b.cssVar);
  });
}

type ThemeEntry = {
  themeKey: string;
  themeValue: string;
};

function isSemanticColorToken(token: MappedToken): boolean {
  const name = token.cssVar.replace(/^--/, "");
  return SEMANTIC_COLOR_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export function toThemeEntry(token: MappedToken): ThemeEntry | null {
  const { cssVar, collectionKind, resolvedType } = token;
  const name = cssVar.replace(/^--/, "");

  if (collectionKind === "primitive-color") {
    const primitiveName = name.replace(/^primitive-/, "");
    if (primitiveName.startsWith("green-")) {
      return {
        themeKey: `--color-brand-${primitiveName.replace(/^green-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (primitiveName.startsWith("blue-")) {
      return {
        themeKey: `--color-accent-blue-${primitiveName.replace(/^blue-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (primitiveName.startsWith("red-")) {
      return {
        themeKey: `--color-accent-pink-${primitiveName.replace(/^red-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (primitiveName.startsWith("pink-")) {
      return {
        themeKey: `--color-accent-pink-${primitiveName.replace(/^pink-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (primitiveName.startsWith("orange-")) {
      return {
        themeKey: `--color-accent-orange-${primitiveName.replace(/^orange-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (primitiveName.startsWith("neutral-")) {
      return {
        themeKey: `--color-neutral-${primitiveName.replace(/^neutral-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    return {
      themeKey: `--color-${primitiveName}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (collectionKind === "semantic-color" || (collectionKind === "other" && isSemanticColorToken(token))) {
    return {
      themeKey: `--color-${name}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (collectionKind === "primitive-type" || collectionKind === "semantic-type") {
    if (cssVar.startsWith("--font-family-")) {
      return {
        themeKey: `--font-${name.replace(/^font-family-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (collectionKind === "semantic-type") {
      return null;
    }
    if (name.startsWith("font-family-")) {
      return {
        themeKey: `--font-${name.replace(/^font-family-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    return null;
  }

  if (collectionKind === "spacing") {
    return {
      themeKey: `--spacing-${name.replace(/^spacing-/, "")}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (collectionKind === "border") {
    if (name.startsWith("radius-")) {
      return {
        themeKey: `--radius-${name.replace(/^radius-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    if (name.startsWith("border-width-")) {
      return {
        themeKey: `--border-width-${name.replace(/^border-width-/, "")}`,
        themeValue: `var(${cssVar})`,
      };
    }
    return {
      themeKey: `--${name}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (collectionKind === "breakpoints") {
    return {
      themeKey: `--breakpoint-${name.replace(/^breakpoint-/, "")}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (collectionKind === "grid") {
    return {
      themeKey: `--grid-${name.replace(/^grid-/, "")}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (resolvedType === "COLOR") {
    return {
      themeKey: `--color-${name.replace(/^primitive-/, "")}`,
      themeValue: `var(${cssVar})`,
    };
  }

  if (resolvedType === "FLOAT") {
    return {
      themeKey: `--spacing-${name.replace(/^spacing-/, "")}`,
      themeValue: `var(${cssVar})`,
    };
  }

  return null;
}

type ShadcnAlias = {
  name: string;
  value: string;
  themeKey?: string;
};

type TypeStyleProperty = "size" | "line-height" | "letter-spacing" | "weight";

type TypeStyleBreakpoint = "base" | "desktop";

type TypeStyleDeclaration = Partial<Record<TypeStyleProperty, string>>;

type TypeStyle = {
  name: string;
  base: TypeStyleDeclaration;
  desktop: TypeStyleDeclaration;
};

function themeVar(
  themeEntries: Map<string, string>,
  candidates: string[],
  fallbackValue: string,
): string {
  const match = candidates.find((candidate) => themeEntries.has(candidate));
  return match ? `var(${match})` : fallbackValue;
}

function buildShadcnAliases(themeEntries: Map<string, string>): ShadcnAlias[] {
  const neutralWhite = themeVar(themeEntries, ["--color-neutral-white", "--color-neutral-50", "--color-neutral-100"], "#FFFFFF");
  const neutral900 = themeVar(themeEntries, ["--color-neutral-900", "--color-neutral-black"], "#1A1A1A");
  const neutral500 = themeVar(themeEntries, ["--color-neutral-500", "--color-neutral-600", "--color-neutral-900"], "#808080");
  const neutral200 = themeVar(themeEntries, ["--color-neutral-200", "--color-neutral-150", "--color-neutral-100"], "#E5E5E5");
  const neutral100 = themeVar(themeEntries, ["--color-neutral-100", "--color-neutral-50", "--color-neutral-white"], "#F2F2F2");
  const brand500 = themeVar(themeEntries, ["--color-brand-500", "--color-neutral-900"], "#1A1A1A");
  const accentBlue500 = themeVar(themeEntries, ["--color-accent-blue-500", "--color-brand-500"], "#129BD1");
  const destructive500 = themeVar(themeEntries, ["--color-accent-pink-500", "--color-brand-500"], "#E50000");
  const radius = themeEntries.has("--radius-md") ? "var(--radius-md)" : "8px";

  return [
    { name: "--background", value: neutralWhite, themeKey: "--color-background" },
    { name: "--foreground", value: neutral900, themeKey: "--color-foreground" },
    { name: "--card", value: neutralWhite, themeKey: "--color-card" },
    { name: "--card-foreground", value: neutral900, themeKey: "--color-card-foreground" },
    { name: "--popover", value: neutralWhite, themeKey: "--color-popover" },
    { name: "--popover-foreground", value: neutral900, themeKey: "--color-popover-foreground" },
    { name: "--primary", value: brand500, themeKey: "--color-primary" },
    { name: "--primary-foreground", value: neutralWhite, themeKey: "--color-primary-foreground" },
    { name: "--secondary", value: neutral100, themeKey: "--color-secondary" },
    { name: "--secondary-foreground", value: neutral900, themeKey: "--color-secondary-foreground" },
    { name: "--muted", value: neutral100, themeKey: "--color-muted" },
    { name: "--muted-foreground", value: neutral500, themeKey: "--color-muted-foreground" },
    { name: "--accent", value: accentBlue500, themeKey: "--color-accent" },
    { name: "--accent-foreground", value: neutralWhite, themeKey: "--color-accent-foreground" },
    { name: "--destructive", value: destructive500, themeKey: "--color-destructive" },
    { name: "--destructive-foreground", value: neutralWhite, themeKey: "--color-destructive-foreground" },
    { name: "--border", value: neutral200, themeKey: "--color-border" },
    { name: "--input", value: neutral200, themeKey: "--color-input" },
    { name: "--ring", value: accentBlue500, themeKey: "--color-ring" },
    { name: "--chart-1", value: brand500, themeKey: "--color-chart-1" },
    { name: "--chart-2", value: accentBlue500, themeKey: "--color-chart-2" },
    { name: "--chart-3", value: destructive500, themeKey: "--color-chart-3" },
    { name: "--chart-4", value: neutral500, themeKey: "--color-chart-4" },
    { name: "--chart-5", value: neutral200, themeKey: "--color-chart-5" },
    { name: "--sidebar", value: neutralWhite, themeKey: "--color-sidebar" },
    { name: "--sidebar-foreground", value: neutral900, themeKey: "--color-sidebar-foreground" },
    { name: "--sidebar-primary", value: brand500, themeKey: "--color-sidebar-primary" },
    { name: "--sidebar-primary-foreground", value: neutralWhite, themeKey: "--color-sidebar-primary-foreground" },
    { name: "--sidebar-accent", value: neutral100, themeKey: "--color-sidebar-accent" },
    { name: "--sidebar-accent-foreground", value: neutral900, themeKey: "--color-sidebar-accent-foreground" },
    { name: "--sidebar-border", value: neutral200, themeKey: "--color-sidebar-border" },
    { name: "--sidebar-ring", value: accentBlue500, themeKey: "--color-sidebar-ring" },
    { name: "--radius", value: radius },
  ];
}

function appendShadcnLayer(lines: string[], aliases: ShadcnAlias[]): void {
  lines.push("@layer base {");
  lines.push("  :root {");
  lines.push("    /* Shadcn UI default tokens, replace when design is ready */");

  for (const alias of aliases) {
    lines.push(`    ${alias.name}: ${alias.value};`);
  }

  lines.push("  }");
  lines.push("}");
  lines.push("");
}

function semanticTypeProperty(figmaName: string): TypeStyleProperty | null {
  const property = figmaName.split("/").at(-1)?.trim().toLowerCase() ?? "";

  if (property === "size") return "size";
  if (property === "weight") return "weight";
  if (property === "line height" || property === "line-height") return "line-height";
  if (property === "letter spacing" || property === "letter-spacing" || property === "tracking") {
    return "letter-spacing";
  }

  return null;
}

function parseSemanticTypeToken(token: MappedToken): {
  styleName: string;
  breakpoint: TypeStyleBreakpoint;
  property: TypeStyleProperty;
  value: string;
} | null {
  if (token.collectionKind !== "semantic-type") return null;

  const property = semanticTypeProperty(token.figmaName);
  if (!property) return null;

  const parts = token.figmaName
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  const styleParts = parts.slice(0, -1);
  const viewport = styleParts[0]?.toLowerCase();
  const breakpoint: TypeStyleBreakpoint = viewport === "desktop" ? "desktop" : "base";
  const nameParts = viewport === "desktop" || viewport === "mobile" ? styleParts.slice(1) : styleParts;
  const styleName = figmaNameToCssSegment(nameParts.join("/") || styleParts.join("/"));

  if (!styleName) return null;

  return {
    styleName,
    breakpoint,
    property,
    value: token.value,
  };
}

function collectTypeStyles(tokens: MappedToken[]): TypeStyle[] {
  const styles = new Map<string, TypeStyle>();

  for (const token of tokens) {
    const parsed = parseSemanticTypeToken(token);
    if (!parsed) continue;

    const style = styles.get(parsed.styleName) ?? {
      name: parsed.styleName,
      base: {},
      desktop: {},
    };

    style[parsed.breakpoint][parsed.property] = parsed.value;
    styles.set(parsed.styleName, style);
  }

  return [...styles.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function pxNumber(value: string): number | null {
  const match = value.match(/^(-?\d+(?:\.\d+)?)px$/);
  return match ? Number(match[1]) : null;
}

function scaleName(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value).replace(".", "_");
}

function isIntegerPx(value: string): boolean {
  const parsed = pxNumber(value);
  return parsed !== null && Number.isInteger(parsed);
}

function addTypographyThemeScales(
  themeEntries: Map<string, string>,
  typeStyles: TypeStyle[],
): void {
  const addPxScale = (prefix: "--text" | "--leading" | "--tracking", value: string) => {
    const parsed = pxNumber(value);
    if (parsed === null || !Number.isInteger(parsed)) return;
    const scale = Math.abs(parsed);
    themeEntries.set(`${prefix}-${scaleName(scale)}`, `${scale}px`);
  };

  themeEntries.set("--font-sans", "var(--font-family-primary)");

  for (const style of typeStyles) {
    for (const declaration of [style.base, style.desktop]) {
      if (declaration.size) addPxScale("--text", declaration.size);
      if (declaration["line-height"]) addPxScale("--leading", declaration["line-height"]);
      if (declaration["letter-spacing"]) addPxScale("--tracking", declaration["letter-spacing"]);
    }
  }
}

function fontWeightClass(value: string): string | null {
  const weight = Number.parseInt(value, 10);
  const classes: Record<number, string> = {
    300: "font-light",
    400: "font-normal",
    500: "font-medium",
    600: "font-semibold",
    700: "font-bold",
  };

  return classes[weight] ?? (Number.isFinite(weight) ? `font-[${weight}]` : null);
}

function textSizeClass(value: string): string | null {
  return isIntegerPx(value) ? `text-${scaleName(pxNumber(value)!)}`
    : `text-[${value}]`;
}

function leadingClass(value: string): string | null {
  return isIntegerPx(value) ? `leading-${scaleName(pxNumber(value)!)}`
    : `leading-[${value}]`;
}

function trackingClass(value: string): string | null {
  const parsed = pxNumber(value);
  if (parsed === null) return `tracking-[${value}]`;
  if (!Number.isInteger(parsed)) return `tracking-[${value}]`;
  if (parsed < 0) return `-tracking-${scaleName(Math.abs(parsed))}`;
  return `tracking-${scaleName(parsed)}`;
}

function declarationClasses(declaration: TypeStyleDeclaration, prefix = ""): string[] {
  const classes = [
    declaration.size ? textSizeClass(declaration.size) : null,
    declaration["line-height"] ? leadingClass(declaration["line-height"]) : null,
    declaration.weight ? fontWeightClass(declaration.weight) : null,
    declaration["letter-spacing"] ? trackingClass(declaration["letter-spacing"]) : null,
  ].filter((className): className is string => Boolean(className));

  return prefix ? classes.map((className) => `${prefix}:${className}`) : classes;
}

function appendTypographyUtilities(lines: string[], typeStyles: TypeStyle[]): void {
  for (const style of typeStyles) {
    const baseClasses = declarationClasses(style.base);
    const desktopClasses = declarationClasses(style.desktop, "lg");
    const classes = ["font-sans", ...baseClasses, ...desktopClasses];

    if (classes.length === 1) continue;

    lines.push(`@utility text-${style.name} {`);
    lines.push(`  @apply ${classes.join(" ")};`);
    lines.push("}");
    lines.push("");
  }
}

function groupTokensByKind(tokens: MappedToken[]): Map<CollectionKind, MappedToken[]> {
  const groups = new Map<CollectionKind, MappedToken[]>();

  for (const token of tokens) {
    const existing = groups.get(token.collectionKind) ?? [];
    existing.push(token);
    groups.set(token.collectionKind, existing);
  }

  return groups;
}

function groupTokensByCollection(tokens: MappedToken[]): Map<string, MappedToken[]> {
  const groups = new Map<string, MappedToken[]>();

  for (const token of tokens) {
    const existing = groups.get(token.collection) ?? [];
    existing.push(token);
    groups.set(token.collection, existing);
  }

  return groups;
}

function appendTokenSection(
  lines: string[],
  label: string,
  sectionTokens: MappedToken[],
): void {
  if (sectionTokens.length === 0) return;
  lines.push(`  /* ${label} */`);
  for (const token of sectionTokens) {
    lines.push(`  ${token.cssVar}: ${token.value};`);
  }
  lines.push("");
}

export type GenerateTokensCssOptions = {
  fileKey?: string;
  fileName?: string;
};

export function generateTokensCss(
  tokens: MappedToken[],
  options: GenerateTokensCssOptions = {},
): string {
  const groupsByKind = groupTokensByKind(tokens);
  const sourceLabel = options.fileName ?? options.fileKey ?? "Figma variables";
  const themeEntries = new Map<string, string>();
  const typeStyles = collectTypeStyles(tokens);

  for (const token of tokens) {
    const entry = toThemeEntry(token);
    if (entry) {
      themeEntries.set(entry.themeKey, entry.themeValue);
    }
  }

  addTypographyThemeScales(themeEntries, typeStyles);

  const shadcnAliases = buildShadcnAliases(themeEntries);
  for (const alias of shadcnAliases) {
    if (alias.themeKey) {
      themeEntries.set(alias.themeKey, `var(${alias.name})`);
    }
  }

  const lines: string[] = [
    '@import "tailwindcss";',
    "",
    `/* Synced from Figma: ${sourceLabel}${options.fileKey ? ` (${options.fileKey})` : ""} */`,
    "",
    ":root {",
  ];

  for (const kind of COLLECTION_SECTION_ORDER) {
    const kindTokens = groupsByKind.get(kind) ?? [];
    if (kindTokens.length === 0) continue;

    if (kind === "semantic-color") {
      const byCategory = new Map<string, MappedToken[]>();
      for (const token of kindTokens) {
        const category = token.figmaName.split("/")[0] ?? "Other";
        const bucket = byCategory.get(category) ?? [];
        bucket.push(token);
        byCategory.set(category, bucket);
      }

      for (const [category, categoryTokens] of [...byCategory.entries()].sort()) {
        appendTokenSection(lines, `${COLLECTION_SECTION_LABEL[kind]} — ${category}`, categoryTokens);
      }
      continue;
    }

    if (kind === "semantic-type") {
      const byStyle = new Map<string, MappedToken[]>();
      for (const token of kindTokens) {
        const parts = token.figmaName.split("/");
        const style = parts.length > 1 ? parts.slice(0, -1).join(" / ") : token.figmaName;
        const bucket = byStyle.get(style) ?? [];
        bucket.push(token);
        byStyle.set(style, bucket);
      }

      for (const [style, styleTokens] of [...byStyle.entries()].sort()) {
        appendTokenSection(lines, `${COLLECTION_SECTION_LABEL[kind]} — ${style}`, styleTokens);
      }
      continue;
    }

    appendTokenSection(lines, COLLECTION_SECTION_LABEL[kind], kindTokens);
  }

  lines.push("}");
  lines.push("");
  appendShadcnLayer(lines, shadcnAliases);
  lines.push("/* Tailwind v4 Engine Extension */");
  lines.push("@theme {");

  for (const [themeKey, themeValue] of [...themeEntries.entries()].sort()) {
    lines.push(`  ${themeKey}: ${themeValue};`);
  }

  lines.push("}", "");
  appendTypographyUtilities(lines, typeStyles);

  return lines.join("\n");
}

export function summarizeTokens(tokens: MappedToken[]): string {
  const byCollection = groupTokensByCollection(tokens);
  const lines = [`Total: ${tokens.length} variables`];

  for (const [collection, collectionTokens] of [...byCollection.entries()].sort()) {
    lines.push(`  • ${collection}: ${collectionTokens.length}`);
  }

  return lines.join("\n");
}

export function buildMappingSpec(): string {
  return COLLECTION_SECTION_ORDER.filter((kind) => kind !== "other")
    .map((kind) => {
      const label = COLLECTION_SECTION_LABEL[kind];
      switch (kind) {
        case "primitive-color":
          return `- **${label}** → \`:root\` as \`--primitive-*\` (e.g. \`--primitive-green-500\`)`;
        case "primitive-type":
          return `- **${label}** → \`:root\` as \`--font-family-*\` / \`--type-*\`; \`@theme\` as \`--font-*\` and \`--font-sans\``;
        case "semantic-color":
          return `- **${label}** → \`:root\` as \`--content-*\`, \`--surface-*\`, \`--background-*\`, \`--border-*\`, \`--overlay-*\``;
        case "semantic-type":
          return `- **${label}** → \`:root\` as \`--type-*\`; composite typography classes as \`@utility text-*\` with supporting \`--text-*\`, \`--leading-*\`, and \`--tracking-*\` theme scales`;
        case "spacing":
          return `- **${label}** → \`:root\` as \`--spacing-*\`; \`@theme\` generates \`p-*\`, \`m-*\`, \`gap-*\` utilities`;
        case "border":
          return `- **${label}** → \`:root\` as \`--radius-*\`, \`--border-width-*\`; \`@theme\` as \`--radius-*\``;
        case "breakpoints":
          return `- **${label}** → \`:root\` as \`--breakpoint-*\`; \`@theme\` generates responsive \`sm:\`, \`md:\`, etc.`;
        case "grid":
          return `- **${label}** → \`:root\` as \`--grid-*\`; \`@theme\` as \`--grid-*\``;
        default:
          return `- **${label}**`;
      }
    })
    .join("\n");
}
