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

function semanticTypeThemeKey(token: MappedToken): ThemeEntry | null {
  const name = token.cssVar.replace(/^--type-/, "");
  const lowerName = token.figmaName.toLowerCase();
  const styleName = figmaNameToCssSegment(
    token.figmaName
      .split("/")
      .slice(0, -1)
      .join("/") || token.figmaName,
  );

  if (lowerName.includes("font family") || lowerName.includes("font-family") || name.startsWith("font-family-")) {
    const familyName = name.replace(/^font-family-/, "");
    return {
      themeKey: `--font-${familyName || styleName}`,
      themeValue: `var(${token.cssVar})`,
    };
  }

  if (lowerName.includes("weight") || name.endsWith("-weight")) {
    const weightName = name.replace(/-weight$/, "");
    return {
      themeKey: `--font-weight-${weightName}`,
      themeValue: `var(${token.cssVar})`,
    };
  }

  if (lowerName.includes("line height") || lowerName.includes("line-height") || name.endsWith("-line-height")) {
    const leadingName = name.replace(/-line-height$/, "");
    return {
      themeKey: `--leading-${leadingName}`,
      themeValue: `var(${token.cssVar})`,
    };
  }

  if (
    lowerName.includes("letter spacing") ||
    lowerName.includes("letter-spacing") ||
    name.endsWith("-letter-spacing")
  ) {
    const trackingName = name.replace(/-letter-spacing$/, "");
    return {
      themeKey: `--tracking-${trackingName}`,
      themeValue: `var(${token.cssVar})`,
    };
  }

  if (lowerName.includes("size") || name.endsWith("-size")) {
    const textName = name.replace(/-size$/, "");
    return {
      themeKey: `--text-${textName}`,
      themeValue: `var(${token.cssVar})`,
    };
  }

  return {
    themeKey: `--text-${name}`,
    themeValue: `var(${token.cssVar})`,
  };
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

  if (collectionKind === "semantic-color" || isSemanticColorToken(token)) {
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
      return semanticTypeThemeKey(token);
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
  lines.push("/* Tailwind v4 Engine Extension */");
  lines.push("@theme {");

  const themeEntries = new Map<string, string>();

  for (const token of tokens) {
    const entry = toThemeEntry(token);
    if (entry) {
      themeEntries.set(entry.themeKey, entry.themeValue);
    }
  }

  for (const [themeKey, themeValue] of [...themeEntries.entries()].sort()) {
    lines.push(`  ${themeKey}: ${themeValue};`);
  }

  lines.push("}", "");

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
          return `- **${label}** → \`:root\` as \`--font-family-*\` / \`--type-*\`; \`@theme\` as \`--font-*\``;
        case "semantic-color":
          return `- **${label}** → \`:root\` as \`--content-*\`, \`--surface-*\`, \`--background-*\`, \`--border-*\`, \`--overlay-*\``;
        case "semantic-type":
          return `- **${label}** → \`:root\` as \`--type-*\`; \`@theme\` as \`--text-*\`, \`--leading-*\`, \`--tracking-*\`, \`--font-weight-*\``;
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
