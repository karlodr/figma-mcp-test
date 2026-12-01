export type DesignToken = {
  name: string;
  value: string;
};

export type TokenSection = {
  id: string;
  title: string;
  tokens: DesignToken[];
};

export type ParsedTokensCss = {
  sourceComment?: string;
  sections: TokenSection[];
  baseTokens: DesignToken[];
  themeMappings: DesignToken[];
  typographyUtilities: DesignToken[];
  modes: string[];
};

export type ColorScale = {
  family: string;
  tokens: DesignToken[];
};

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function parseBlock(css: string): DesignToken[] {
  const tokens: DesignToken[] = [];

  for (const line of css.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("--")) continue;

    const separator = trimmed.indexOf(":");
    if (separator === -1) continue;

    const name = trimmed.slice(0, separator).trim();
    const value = trimmed
      .slice(separator + 1)
      .replace(/;$/, "")
      .trim();

    if (name) tokens.push({ name, value });
  }

  return tokens;
}

function parseSections(block: string): TokenSection[] {
  const sections: TokenSection[] = [];
  let currentTitle = "Tokens";
  let currentLines: string[] = [];

  const flush = () => {
    const tokens = parseBlock(currentLines.join("\n"));
    if (tokens.length === 0) return;

    sections.push({
      id: slugify(currentTitle),
      title: currentTitle,
      tokens,
    });
  };

  for (const line of block.split("\n")) {
    const commentMatch = line.match(/^\s*\/\*\s*(.+?)\s*\*\/\s*$/);
    if (commentMatch) {
      flush();
      currentTitle = commentMatch[1] ?? "Tokens";
      currentLines = [];
      continue;
    }

    currentLines.push(line);
  }

  flush();
  return sections;
}

function parseTypographyUtilities(css: string): DesignToken[] {
  const utilities: DesignToken[] = [];
  const utilityRegex = /@utility\s+(text-[\w-]+)\s*\{([\s\S]*?)\n\}/g;
  let match: RegExpExecArray | null;

  while ((match = utilityRegex.exec(css)) !== null) {
    const body = match[2] ?? "";
    const applyMatch = body.match(/@apply\s+(.+?);/);
    utilities.push({
      name: match[1] ?? "text-unknown",
      value: applyMatch?.[1]?.trim() ?? body.trim(),
    });
  }

  return utilities;
}

function parseModes(css: string): string[] {
  const modes = new Set<string>();
  const modeRegex = /(?:\.dark|\[data-theme=["']?([\w-]+)["']?\]|\[data-mode=["']?([\w-]+)["']?\])\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = modeRegex.exec(css)) !== null) {
    if (match[0].startsWith(".dark")) {
      modes.add("dark");
      continue;
    }

    modes.add(match[1] ?? match[2] ?? "custom");
  }

  return [...modes].sort();
}

export function parseTokensCss(css: string): ParsedTokensCss {
  const sourceMatch = css.match(/\/\*\s*Synced from Figma:\s*(.+?)\s*\*\//);
  const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  const baseMatch = css.match(/@layer\s+base\s*\{\s*:root\s*\{([\s\S]*?)\n\s*\}\s*\n\}/);
  const themeMatch = css.match(/@theme(?:\s+inline)?\s*\{([\s\S]*?)\n\}/);

  return {
    sourceComment: sourceMatch?.[1],
    sections: rootMatch ? parseSections(rootMatch[1] ?? "") : [],
    baseTokens: baseMatch ? parseBlock(baseMatch[1] ?? "") : [],
    themeMappings: themeMatch ? parseBlock(themeMatch[1] ?? "") : [],
    typographyUtilities: parseTypographyUtilities(css),
    modes: parseModes(css),
  };
}

export function isColorValue(value: string): boolean {
  const normalized = value.toLowerCase();
  return (
    normalized.startsWith("#") ||
    normalized.startsWith("rgb") ||
    normalized.startsWith("hsl") ||
    normalized === "transparent"
  );
}

export function isFontFamilyValue(name: string, value: string): boolean {
  return name.includes("font-family") || /,\s*(sans-serif|serif|monospace)/.test(value);
}

export function tailwindHint(name: string): string | undefined {
  if (!name.startsWith("--color-")) return undefined;
  const utility = name.replace(/^--color-/, "");
  return `bg-${utility} · text-${utility} · border-${utility}`;
}

export function sortSpacingTokens(tokens: DesignToken[]): DesignToken[] {
  return [...tokens].sort((a, b) => {
    const aNum = Number.parseFloat(a.name.replace(/[^\d.]/g, "") || "0");
    const bNum = Number.parseFloat(b.name.replace(/[^\d.]/g, "") || "0");
    return aNum - bNum;
  });
}

export function groupPrimitiveColorScales(tokens: DesignToken[]): ColorScale[] {
  const groups = new Map<string, DesignToken[]>();

  for (const token of tokens) {
    const match = token.name.match(/^--primitive-([a-z]+(?:-[a-z]+)?)-(.+)$/i);
    if (!match || !isColorValue(token.value)) continue;

    const family = match[1] ?? "unknown";
    const existing = groups.get(family) ?? [];
    existing.push(token);
    groups.set(family, existing);
  }

  return [...groups.entries()]
    .map(([family, scaleTokens]) => ({
      family,
      tokens: scaleTokens.sort((a, b) => {
        const aShade = a.name.split("-").pop() ?? "";
        const bShade = b.name.split("-").pop() ?? "";
        const aNum = Number.parseInt(aShade, 10);
        const bNum = Number.parseInt(bShade, 10);
        if (!Number.isNaN(aNum) && !Number.isNaN(bNum)) return aNum - bNum;
        return aShade.localeCompare(bShade);
      }),
    }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

export function isColorSection(title: string): boolean {
  const normalized = title.toLowerCase();
  return (
    normalized.includes("color") ||
    normalized.includes("surface") ||
    normalized.includes("overlay")
  );
}

export function isPrimitiveColorSection(title: string): boolean {
  return title.toLowerCase().includes("primitive: color");
}

export function isTypeSection(title: string): boolean {
  return title.toLowerCase().includes("type");
}

/** Figma exports line-height as numbers — ensure px so CSS doesn't treat them as multipliers. */
export function toCssLength(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const trimmed = value.trim();
  if (trimmed === "normal" || trimmed === "inherit") return trimmed;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return `${trimmed}px`;
  return trimmed;
}

export function pickTypeTokenValue(
  tokens: DesignToken[],
  suffix: string,
  mobile = false,
): string | undefined {
  const matches = tokens.filter((token) => token.name.endsWith(suffix));
  if (matches.length === 0) return undefined;

  if (mobile) {
    return matches.find((token) => token.name.includes("-mobile-"))?.value ?? matches[0]?.value;
  }

  return matches.find((token) => !token.name.includes("-mobile-"))?.value ?? matches[0]?.value;
}
