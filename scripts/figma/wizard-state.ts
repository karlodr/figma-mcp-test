import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { CatalogEntry } from "./component-catalog.js";
import type { ComponentTier } from "./component-catalog.js";

export type WizardStateFile = {
  figmaUrl: string;
  fileKey: string;
  fileName?: string;
  catalog: CatalogEntry[];
  selectedComponents: string[];
  builtComponents?: string[];
  updatedAt: string;
};

const STATE_PATH = ".cache/figma/wizard-state.json";
const PROMPTS_DIR = ".cache/figma/prompts";

export function getStatePath(root: string): string {
  return join(root, STATE_PATH);
}

export function getPromptsDir(root: string): string {
  return join(root, PROMPTS_DIR);
}

export async function saveWizardState(
  root: string,
  state: WizardStateFile,
): Promise<void> {
  const path = getStatePath(root);
  await mkdir(join(root, ".cache/figma"), { recursive: true });
  await writeFile(path, JSON.stringify(state, null, 2), "utf8");
}

export async function loadWizardState(
  root: string,
): Promise<WizardStateFile | null> {
  try {
    const raw = await readFile(getStatePath(root), "utf8");
    return JSON.parse(raw) as WizardStateFile;
  } catch {
    return null;
  }
}

export async function writeComponentPrompt(
  root: string,
  componentName: string,
  prompt: string,
): Promise<string> {
  return writePromptFile(root, `${componentName}.md`, prompt);
}

export async function writePromptFile(
  root: string,
  fileName: string,
  prompt: string,
): Promise<string> {
  const dir = getPromptsDir(root);
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, fileName);
  await writeFile(filePath, prompt, "utf8");
  return filePath;
}

export function tierLabel(tier: ComponentTier): string {
  const labels: Record<ComponentTier, string> = {
    small: "Small (Button, Badge, Icon…)",
    medium: "Medium (Input, Card, Modal…)",
    large: "Large (Form, Table, Navigation…)",
  };
  return labels[tier];
}
