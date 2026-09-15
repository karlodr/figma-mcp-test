import { copyFile, mkdir, readFile, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_DIR = join(__dirname, "templates/design-tokens-showcase");

const SHOWCASE_FILES: Array<{ template: string; target: string }> = [
  { template: "parse-tokens-css.ts", target: "src/utils/parse-tokens-css.ts" },
  { template: "vite-env.d.ts", target: "src/vite-env.d.ts" },
  { template: "vitest.config.ts", target: "vitest.config.ts" },
  { template: "vitest.setup.ts", target: "vitest.setup.ts" },
  { template: "storybook/main.ts", target: ".storybook/main.ts" },
  { template: "storybook/preview.ts", target: ".storybook/preview.ts" },
  {
    template: "DesignTokens/DesignTokens.component.tsx",
    target: "src/components/DesignTokens/DesignTokens.component.tsx",
  },
  {
    template: "DesignTokens/DesignTokens.stories.tsx",
    target: "src/components/DesignTokens/DesignTokens.stories.tsx",
  },
  {
    template: "DesignTokens/DesignTokens.test.tsx",
    target: "src/components/DesignTokens/DesignTokens.test.tsx",
  },
  { template: "DesignTokens/index.ts", target: "src/components/DesignTokens/index.ts" },
];

const DESIGN_TOKENS_EXPORT =
  'export { DesignTokens, type DesignTokensProps } from "./DesignTokens";';

export type ShowcaseScaffoldResult = {
  created: string[];
  skipped: string[];
};

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function ensureBarrelExport(root: string): Promise<boolean> {
  const indexPath = join(root, "src/components/index.ts");

  if (!(await exists(indexPath))) {
    await mkdir(dirname(indexPath), { recursive: true });
    await writeFile(
      indexPath,
      `// Master library barrel export\n${DESIGN_TOKENS_EXPORT}\n`,
      "utf8",
    );
    return true;
  }

  const current = await readFile(indexPath, "utf8");
  if (current.includes('from "./DesignTokens"')) {
    return false;
  }

  const next = `${current.trimEnd()}\n${DESIGN_TOKENS_EXPORT}\n`;
  await writeFile(indexPath, next, "utf8");
  return true;
}

export async function ensureDesignTokensShowcase(
  root: string,
): Promise<ShowcaseScaffoldResult> {
  const created: string[] = [];
  const skipped: string[] = [];

  for (const { template, target } of SHOWCASE_FILES) {
    const dest = join(root, target);

    if (await exists(dest)) {
      skipped.push(target);
      continue;
    }

    await mkdir(dirname(dest), { recursive: true });
    await copyFile(join(TEMPLATE_DIR, template), dest);
    created.push(target);
  }

  if (await ensureBarrelExport(root)) {
    if (!created.includes("src/components/index.ts")) {
      created.push("src/components/index.ts (updated export)");
    }
  }

  return { created, skipped };
}
