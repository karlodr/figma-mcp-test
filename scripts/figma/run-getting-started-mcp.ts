import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runMcpAgentPrompt } from "./mcp-agent.js";
import { buildGettingStartedPrompt } from "./token-prompts.js";
import { getPromptsDir } from "./wizard-state.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

export type RunGettingStartedOptions = {
  root?: string;
  figmaUrl: string;
  fileKey?: string;
  fileName?: string;
  firstComponent?: string;
};

export type RunGettingStartedResult = {
  success: boolean;
  message: string;
};

async function loadGettingStartedPrompt(
  options: RunGettingStartedOptions,
): Promise<string> {
  const root = options.root ?? ROOT;
  const promptPath = join(getPromptsDir(root), "_getting-started.md");

  try {
    const fromFile = await readFile(promptPath, "utf8");
    if (fromFile.trim()) return fromFile;
  } catch {
    // fall through to generated prompt
  }

  return buildGettingStartedPrompt({
    figmaUrl: options.figmaUrl,
    fileName: options.fileName,
    firstComponent: options.firstComponent ?? "Button",
  });
}

export function buildGettingStartedAgentPrompt(basePrompt: string): string {
  return `${basePrompt}

## Automation constraints
- Do not ask the user questions — complete the component autonomously
- Skip Step 1 (tokens are already synced) — go straight to Step 2
- You MUST create all component files on disk before finishing
- Use Figma MCP \`get_design_context\` with a URL that includes \`node-id=\`
`;
}

export async function runGettingStartedViaMcp(
  options: RunGettingStartedOptions,
): Promise<RunGettingStartedResult> {
  const root = options.root ?? ROOT;
  const basePrompt = await loadGettingStartedPrompt(options);
  const prompt = buildGettingStartedAgentPrompt(basePrompt);

  const result = await runMcpAgentPrompt({
    root,
    prompt,
    failureLabel: "Getting started agent",
  });

  return {
    success: result.success,
    message: result.message,
  };
}

