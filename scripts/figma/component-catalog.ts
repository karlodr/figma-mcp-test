import type { FigmaComponent } from "./types.js";

export type ComponentTier = "small" | "medium" | "large";

export type CatalogEntry = {
  name: string;
  key: string;
  description: string;
  tier: ComponentTier;
  isComponentSet: boolean;
};

const SMALL_PATTERNS = [
  /^button/i,
  /^badge/i,
  /^icon/i,
  /^chip/i,
  /^tag/i,
  /^avatar/i,
  /^label/i,
  /^link/i,
  /^checkbox/i,
  /^radio/i,
  /^switch/i,
  /^toggle/i,
  /^divider/i,
  /^spinner/i,
  /^loader/i,
  /^tooltip/i,
  /^kbd/i,
];

const MEDIUM_PATTERNS = [
  /^input/i,
  /^select/i,
  /^textarea/i,
  /^field/i,
  /^form.?field/i,
  /^card/i,
  /^modal/i,
  /^dialog/i,
  /^dropdown/i,
  /^menu/i,
  /^tab/i,
  /^alert/i,
  /^toast/i,
  /^banner/i,
  /^breadcrumb/i,
  /^pagination/i,
  /^accordion/i,
  /^popover/i,
  /^combobox/i,
  /^search/i,
];

const LARGE_PATTERNS = [
  /^form/i,
  /^table/i,
  /^data.?table/i,
  /^nav/i,
  /^navigation/i,
  /^sidebar/i,
  /^header/i,
  /^footer/i,
  /^layout/i,
  /^page/i,
  /^dashboard/i,
  /^wizard/i,
  /^stepper/i,
];

function inferTier(name: string): ComponentTier {
  const baseName = name.split("/")[0]?.trim() ?? name;

  if (SMALL_PATTERNS.some((p) => p.test(baseName))) return "small";
  if (MEDIUM_PATTERNS.some((p) => p.test(baseName))) return "medium";
  if (LARGE_PATTERNS.some((p) => p.test(baseName))) return "large";
  return "medium";
}

function toPascalCase(name: string): string {
  return name
    .split(/[/\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join("");
}

export function buildCatalog(
  components: Record<string, FigmaComponent>,
  componentSets: Record<string, FigmaComponent>,
): CatalogEntry[] {
  const entries: CatalogEntry[] = [];

  for (const comp of Object.values(componentSets)) {
    entries.push({
      name: toPascalCase(comp.name),
      key: comp.key,
      description: comp.description,
      tier: inferTier(comp.name),
      isComponentSet: true,
    });
  }

  for (const comp of Object.values(components)) {
    if (comp.componentSetId) continue;

    entries.push({
      name: toPascalCase(comp.name),
      key: comp.key,
      description: comp.description,
      tier: inferTier(comp.name),
      isComponentSet: false,
    });
  }

  const seen = new Set<string>();
  return entries
    .filter((entry) => {
      if (seen.has(entry.name)) return false;
      seen.add(entry.name);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function groupByTier(
  catalog: CatalogEntry[],
): Record<ComponentTier, CatalogEntry[]> {
  return {
    small: catalog.filter((e) => e.tier === "small"),
    medium: catalog.filter((e) => e.tier === "medium"),
    large: catalog.filter((e) => e.tier === "large"),
  };
}

export function findByName(
  catalog: CatalogEntry[],
  name: string,
): CatalogEntry | undefined {
  const normalized = name.toLowerCase();
  return catalog.find((e) => e.name.toLowerCase() === normalized);
}

export function buildManualCatalog(names: string[]): CatalogEntry[] {
  const seen = new Set<string>();

  return names
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      const pascalName = toPascalCase(name);
      return {
        name: pascalName,
        key: "mcp",
        description: "Added manually — locate via Figma MCP",
        tier: inferTier(pascalName),
        isComponentSet: false,
      };
    })
    .filter((entry) => {
      if (seen.has(entry.name)) return false;
      seen.add(entry.name);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
