import { mkdir, writeFile, access, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIRECTORIES = [
  "src/app",
  "src/styles",
  "src/utils",
  "src/components",
  ".cache/figma",
];

const CN_UTIL = `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`;

const GLOBALS_CSS = `@import "../styles/tokens.css";
`;

const LAYOUT_TSX = `export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

const COMPONENTS_INDEX = `// Master library barrel export
`;

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_TOKENS_PATH = join(__dirname, "figma/default-tokens.css");

async function readDefaultTokensCss(): Promise<string> {
  return readFile(DEFAULT_TOKENS_PATH, "utf8");
}

export type ScaffoldResult = {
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

export async function scaffoldProject(root: string): Promise<ScaffoldResult> {
  const created: string[] = [];
  const skipped: string[] = [];

  for (const dir of DIRECTORIES) {
    const fullPath = join(root, dir);
    if (await exists(fullPath)) {
      skipped.push(dir);
    } else {
      await mkdir(fullPath, { recursive: true });
      created.push(dir);
    }
  }

  const files: Array<{ path: string; content: string }> = [
    { path: "src/utils/cn.ts", content: CN_UTIL },
    { path: "src/app/globals.css", content: GLOBALS_CSS },
    { path: "src/app/layout.tsx", content: LAYOUT_TSX },
    { path: "src/components/index.ts", content: COMPONENTS_INDEX },
  ];

  for (const file of files) {
    const fullPath = join(root, file.path);
    if (await exists(fullPath)) {
      skipped.push(file.path);
    } else {
      await mkdir(dirname(fullPath), { recursive: true });
      await writeFile(fullPath, file.content, "utf8");
      created.push(file.path);
    }
  }

  return { created, skipped };
}

export async function ensureDefaultTokensCss(root: string): Promise<{
  created: boolean;
  path: string;
}> {
  const outputPath = join(root, "src/styles/tokens.css");
  if (await exists(outputPath)) {
    return { created: false, path: outputPath };
  }

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, await readDefaultTokensCss(), "utf8");
  return { created: true, path: outputPath };
}
