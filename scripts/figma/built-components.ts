import { access, readdir } from "node:fs/promises";
import { join } from "node:path";

export async function getBuiltComponentNames(root: string): Promise<Set<string>> {
  const componentsDir = join(root, "src/components");
  const built = new Set<string>();

  try {
    const entries = await readdir(componentsDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const componentFile = join(
        componentsDir,
        entry.name,
        `${entry.name}.component.tsx`,
      );

      try {
        await access(componentFile);
        built.add(entry.name);
      } catch {
        // Directory exists but component file is missing — not built yet
      }
    }
  } catch {
    // src/components/ does not exist yet
  }

  return built;
}
