/**
 * pnpm setup:client --name "Acme Corp" [--figma <file url>] [--slug acme-corp]
 *                   [--remove-examples] [--dry-run]
 *
 * One-time setup after "Use this template". Non-interactive, safe to re-run.
 *   - package.json: name (slug) + "designSystem": { client, figmaFile }
 *   - app title in src/app/layout.tsx and the heading in src/app/page.tsx
 *   - README title
 *   - .env.local: FIGMA_FILE_KEY (created from .env.example when missing)
 *   - design-system.components reset to the empty template (it lists another client's nodes)
 *   - --remove-examples: deletes the example components (Button, Checkbox) and empties the barrel
 *
 * Tokens are left alone: the seed tokens keep the app building until the first
 * `/sync-tokens` replaces them with the client's Figma export.
 */
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { parseFigmaUrl } from "../figma/client.js";

export const ROOT = join(import.meta.dirname, "../..");

export const TEMPLATE_TITLE = "Design System Starter";
export const EXAMPLE_COMPONENTS = ["Button", "Checkbox"];

export type SetupOptions = {
  name: string;
  slug?: string;
  figma?: string;
  removeExamples?: boolean;
};

/** Files the setup reads. Missing files are `undefined`. */
export type ProjectFiles = Record<string, string | undefined>;

/** A file to write (string) or delete (null). */
export type Changes = Record<string, string | null>;

export const READ_PATHS = [
  "package.json",
  "README.md",
  "src/app/layout.tsx",
  "src/app/page.tsx",
  "src/components/index.ts",
  ".env.example",
  ".env.local",
  "design-system.components",
];

export const COMPONENT_MAP_TEMPLATE = `# Components to build from Figma, in order. One block per component:
#
#   component_name: Button
#   figma_node_url: https://www.figma.com/design/<FILE_KEY>/<File>?node-id=12-34
#
# figma_node_url = right-click the component set in Figma → Copy link to selection.
# For a family split over several sets (Chip, Small Chip…), link the parent frame.
# \`pnpm ds:components\` shows what is built. \`/component <Name>\` builds one.
`;

const BARREL_EMPTY = `// Master library barrel export.
// Only export components that are safe to use in the Next.js app.
// DesignTokens is a Storybook-only docs component (it imports tokens.css?raw),
// so it is not exported here. \`pnpm ds:new <Name>\` adds new components below.
export {};
`;

export function toSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) throw new Error(`Can't make a package name from "${name}". Pass --slug.`);
  return slug;
}

/** Sets KEY=value in a dotenv file, keeping every other line. */
export function setEnvValue(env: string, key: string, value: string): string {
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  if (pattern.test(env)) return env.replace(pattern, line);
  return `${env.replace(/\n*$/, "\n")}${line}\n`;
}

function escapeForJsx(text: string): string {
  return text.replace(/[{}<>]/g, (c) => `{"${c}"}`);
}

function pageWithoutExamples(title: string): string {
  return `export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-24 p-32">
      <h1 className="text-heading-3xl">${escapeForJsx(title)}</h1>
      <p className="text-text-l text-content-default-secondary">
        Tokens live in <code>src/styles/tokens.css</code>. Components live in{" "}
        <code>src/components</code>. Run <code>pnpm storybook</code> to browse them.
      </p>
    </main>
  );
}
`;
}

/** Pure: computes every file change. `main()` applies them. */
export function planSetup(files: ProjectFiles, options: SetupOptions): Changes {
  const name = options.name.trim();
  if (!name) throw new Error("--name is required, e.g. --name \"Acme Corp\".");
  const slug = options.slug ? toSlug(options.slug) : toSlug(name);
  const title = `${name} Design System`;
  const changes: Changes = {};
  const set = (path: string, next: string) => {
    if (files[path] !== next) changes[path] = next;
  };

  let figmaFile: string | undefined;
  let fileKey: string | undefined;
  if (options.figma) {
    fileKey = parseFigmaUrl(options.figma).fileKey;
    figmaFile = `https://www.figma.com/design/${fileKey}`;
  }

  // package.json
  const pkgSource = files["package.json"];
  if (!pkgSource) throw new Error("package.json not found. Run from the project root.");
  const pkg = JSON.parse(pkgSource) as Record<string, unknown>;
  const previous = (pkg.designSystem ?? {}) as { client?: string; figmaFile?: string };
  pkg.name = slug;
  pkg.designSystem = { client: name, figmaFile: figmaFile ?? previous.figmaFile ?? null };
  set("package.json", `${JSON.stringify(pkg, null, 2)}\n`);

  // App title + heading. Replace the template title, or the previous client's.
  const titles = [TEMPLATE_TITLE, previous.client ? `${previous.client} Design System` : undefined].filter(
    (t): t is string => Boolean(t),
  );
  const retitle = (text: string) => titles.reduce((acc, t) => acc.split(t).join(title), text);

  const layout = files["src/app/layout.tsx"];
  if (layout) set("src/app/layout.tsx", retitle(layout).replace(/title: "[^"]*"/, `title: ${JSON.stringify(title)}`));

  const readme = files["README.md"];
  if (readme) set("README.md", readme.replace(/^# .*$/m, `# ${title}`));

  // Example components
  if (options.removeExamples) {
    for (const component of EXAMPLE_COMPONENTS) changes[`src/components/${component}`] = null;
    set("src/components/index.ts", BARREL_EMPTY);
    set("src/app/page.tsx", pageWithoutExamples(title));
  } else {
    const page = files["src/app/page.tsx"];
    if (page) set("src/app/page.tsx", retitle(page).replace(/(<h1[^>]*>)[^<]*(<\/h1>)/, `$1${escapeForJsx(title)}$2`));
  }

  // Component list: entries from the template belong to another client's Figma file.
  const componentMap = files["design-system.components"];
  if (componentMap !== undefined && /^\s*component_name:/m.test(componentMap)) {
    const keys = [...componentMap.matchAll(/figma\.com\/(?:design|file)\/([A-Za-z0-9]+)/g)].map((m) => m[1]);
    if (!fileKey || keys.some((k) => k !== fileKey)) set("design-system.components", COMPONENT_MAP_TEMPLATE);
  } else if (componentMap === undefined) {
    set("design-system.components", COMPONENT_MAP_TEMPLATE);
  }

  // .env.local (git-ignored, per machine)
  if (fileKey) {
    const env = files[".env.local"] ?? files[".env.example"] ?? "";
    set(".env.local", setEnvValue(env, "FIGMA_FILE_KEY", fileKey));
  }

  return changes;
}

export function parseArgs(argv: string[]): SetupOptions & { dryRun: boolean } {
  const value = (flag: string) => {
    const index = argv.indexOf(flag);
    if (index < 0) return undefined;
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) throw new Error(`${flag} needs a value.`);
    return next;
  };
  const known = new Set(["--name", "--slug", "--figma", "--remove-examples", "--dry-run"]);
  const unknown = argv.filter((a) => a.startsWith("--") && !known.has(a));
  if (unknown.length) throw new Error(`Unknown option(s): ${unknown.join(", ")}`);
  const name = value("--name");
  if (!name) {
    throw new Error(
      'Usage: pnpm setup:client --name "Acme Corp" [--figma <figma file url>] [--slug acme] [--remove-examples] [--dry-run]',
    );
  }
  return {
    name,
    slug: value("--slug"),
    figma: value("--figma"),
    removeExamples: argv.includes("--remove-examples"),
    dryRun: argv.includes("--dry-run"),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const files: ProjectFiles = {};
  for (const path of READ_PATHS) {
    files[path] = await readFile(join(ROOT, path), "utf8").catch(() => undefined);
  }
  const changes = planSetup(files, options);

  let applied = 0;
  for (const [path, content] of Object.entries(changes)) {
    if (content === null) {
      const exists = await access(join(ROOT, path)).then(() => true, () => false);
      if (!exists) continue;
      applied += 1;
      console.log(`${options.dryRun ? "would delete" : "✗ deleted"}  ${path}`);
      if (!options.dryRun) await rm(join(ROOT, path), { recursive: true });
    } else {
      applied += 1;
      console.log(`${options.dryRun ? "would write" : "✓ wrote"}   ${path}`);
      if (!options.dryRun) await writeFile(join(ROOT, path), content);
    }
  }
  if (applied === 0) console.log("✓ Already set up. Nothing to change.");

  console.log(`
Next steps:
  1. Figma → Plugins → Development → Design Tokens Export (DTCG) → Export variables (first-time install: figma-plugin/README.md)
  2. In Claude Code: /sync-tokens ~/Downloads/*.tokens.json
  3. List components with Figma links in design-system.components, export specs with the plugin, then /component <Name>
  4. pnpm check`);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
