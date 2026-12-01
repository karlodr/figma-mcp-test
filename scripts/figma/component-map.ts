import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { assertComponentNodeUrl, parseFigmaUrl, toFigmaNodeUrl } from "./url.js";

const COMPONENT_MAP_FILE = "design-system.components";

/** A planned component: PascalCase name + Figma node link. */
export type ComponentMapEntry = {
  name: string;
  nodeId: string;
  nodeUrl: string;
};

/** "icon button" / "Icon-Button" / "icon/button" → "IconButton". */
export function toComponentName(name: string): string {
  return name
    .split(/[/\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join("");
}

export type RawComponentMapEntry = {
  componentName?: string;
  figmaNodeUrl?: string;
  line: number;
};

export type ComponentMapLoadResult = {
  path: string;
  exists: boolean;
  entries: ComponentMapEntry[];
  errors: string[];
};

export function getComponentMapPath(root: string): string {
  return join(root, COMPONENT_MAP_FILE);
}

function flushEntry(
  entries: RawComponentMapEntry[],
  current: RawComponentMapEntry | null,
): RawComponentMapEntry | null {
  if (!current) return null;
  if (current.componentName || current.figmaNodeUrl) {
    entries.push(current);
  }
  return null;
}

export function parseComponentMap(contents: string): {
  entries: RawComponentMapEntry[];
  errors: string[];
} {
  const entries: RawComponentMapEntry[] = [];
  const errors: string[] = [];
  let current: RawComponentMapEntry | null = null;

  const ensureCurrent = (line: number) => {
    current ??= { line };
    return current;
  };

  contents.split("\n").forEach((line, index) => {
    const lineNumber = index + 1;
    const trimmed = line.trim();

    if (!trimmed) {
      current = flushEntry(entries, current);
      return;
    }

    if (trimmed.startsWith("#")) {
      return;
    }

    const separator = trimmed.indexOf(":");
    if (separator === -1) {
      errors.push(`Line ${lineNumber}: expected "component_name:" or "figma_node_url:".`);
      return;
    }

    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();

    if (key === "component_name" && current?.componentName) {
      current = flushEntry(entries, current);
    }

    const entry = ensureCurrent(lineNumber);

    if (key === "component_name") {
      entry.componentName = value;
      return;
    }

    if (key === "figma_node_url") {
      entry.figmaNodeUrl = value;
      return;
    }

    errors.push(`Line ${lineNumber}: unknown key "${key}".`);
  });

  flushEntry(entries, current);
  return { entries, errors };
}

function toComponentMapEntry(
  entry: RawComponentMapEntry,
  expectedFileKey: string | undefined,
): { component?: ComponentMapEntry; error?: string } {
  const name = toComponentName(entry.componentName ?? "");
  if (!name) {
    return { error: `Line ${entry.line}: component_name is required.` };
  }

  if (!entry.figmaNodeUrl) {
    return { error: `Line ${entry.line}: figma_node_url is required for ${name}.` };
  }

  try {
    const parsed = expectedFileKey
      ? assertComponentNodeUrl(entry.figmaNodeUrl, expectedFileKey)
      : (() => {
          const parsedUrl = parseFigmaUrl(entry.figmaNodeUrl!);
          if (!parsedUrl.nodeId) {
            throw new Error("That is the file link. In Figma: select the component -> Copy link to selection.");
          }
          return {
            fileKey: parsedUrl.fileKey,
            nodeId: parsedUrl.nodeId,
            url: toFigmaNodeUrl(parsedUrl.fileKey, parsedUrl.nodeId),
          };
        })();

    return {
      component: {
        name,
        nodeId: parsed.nodeId,
        nodeUrl: toFigmaNodeUrl(parsed.fileKey, parsed.nodeId),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid Figma URL.";
    return { error: `Line ${entry.line}: ${name} has invalid figma_node_url. ${message}` };
  }
}

export function resolveComponentMap(
  entries: RawComponentMapEntry[],
  expectedFileKey?: string,
): { entries: ComponentMapEntry[]; errors: string[] } {
  const catalog: ComponentMapEntry[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    const result = toComponentMapEntry(entry, expectedFileKey);
    if (result.error) {
      errors.push(result.error);
      continue;
    }

    const component = result.component!;
    if (seen.has(component.name)) {
      errors.push(`Line ${entry.line}: duplicate component_name "${component.name}".`);
      continue;
    }

    seen.add(component.name);
    catalog.push(component);
  }

  return { entries: catalog, errors };
}

export async function loadComponentMap(
  root: string,
  expectedFileKey?: string,
): Promise<ComponentMapLoadResult> {
  const path = getComponentMapPath(root);

  try {
    await access(path);
  } catch {
    return { path, exists: false, entries: [], errors: [] };
  }

  const contents = await readFile(path, "utf8");
  const parsed = parseComponentMap(contents);
  const mapped = resolveComponentMap(parsed.entries, expectedFileKey);

  return {
    path,
    exists: true,
    entries: mapped.entries,
    errors: [...parsed.errors, ...mapped.errors],
  };
}
