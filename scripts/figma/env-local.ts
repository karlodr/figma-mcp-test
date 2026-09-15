import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ENV_LOCAL_KEYS = ["FIGMA_ACCESS_TOKEN", "FIGMA_FILE_KEY"] as const;

export type EnvLocalKey = (typeof ENV_LOCAL_KEYS)[number];

const DEFAULT_TEMPLATE = `# Cursor API key — required for automated token sync in ds:init
# https://cursor.com/settings → API Keys
CURSOR_API_KEY=

# Optional: Figma personal access token (REST auto-discovery only)
# https://www.figma.com/settings → Security
FIGMA_ACCESS_TOKEN=

# Saved automatically by npm run ds:init
FIGMA_FILE_KEY=
`;

export async function readEnvLocal(
  root: string,
): Promise<Partial<Record<EnvLocalKey, string>>> {
  const envPath = join(root, ".env.local");
  const values: Partial<Record<EnvLocalKey, string>> = {};

  try {
    const content = await readFile(envPath, "utf8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const separator = trimmed.indexOf("=");
      if (separator === -1) continue;

      const key = trimmed.slice(0, separator);
      const value = trimmed.slice(separator + 1);

      if (ENV_LOCAL_KEYS.includes(key as EnvLocalKey)) {
        values[key as EnvLocalKey] = value;
      }
    }
  } catch {
    // .env.local may not exist yet
  }

  return values;
}

export async function upsertEnvLocal(
  root: string,
  updates: Partial<Record<EnvLocalKey, string>>,
): Promise<void> {
  const envPath = join(root, ".env.local");
  let lines: string[];

  try {
    lines = (await readFile(envPath, "utf8")).split("\n");
  } catch {
    lines = DEFAULT_TEMPLATE.split("\n");
  }

  for (const [key, value] of Object.entries(updates) as [EnvLocalKey, string][]) {
    if (!value) continue;

    const pattern = new RegExp(`^${key}=`);
    const index = lines.findIndex((line) => pattern.test(line.trim()));
    const nextLine = `${key}=${value}`;

    if (index >= 0) {
      lines[index] = nextLine;
    } else {
      lines.push(nextLine);
    }
  }

  const content = `${lines.join("\n").replace(/\n*$/, "")}\n`;
  await writeFile(envPath, content, "utf8");
}

export function applyEnvLocalToProcess(
  values: Partial<Record<EnvLocalKey, string>>,
): void {
  for (const [key, value] of Object.entries(values)) {
    if (value && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

const PLACEHOLDER_PATTERNS = [
  /^figd_your_token_here$/i,
  /^figd_\.{3}$/,
  /your_token/i,
  /placeholder/i,
];

export function isPlaceholderToken(token: string | undefined): boolean {
  if (!token?.trim()) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(token.trim()));
}

export function getEffectiveToken(): string | undefined {
  const token = process.env.FIGMA_ACCESS_TOKEN?.trim();
  if (isPlaceholderToken(token)) return undefined;
  return token;
}
