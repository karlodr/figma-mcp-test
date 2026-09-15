import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyVariableCache } from "./apply-variable-cache.js";
import { runMcpAgentPrompt } from "./mcp-agent.js";
import { buildTokenSyncPrompt } from "./token-prompts.js";

export type SyncTokensMcpOptions = {
  root: string;
  figmaUrl: string;
  fileKey: string;
  fileName?: string;
};

export type SyncTokensMcpResult = {
  success: boolean;
  message: string;
};

async function tokensCssWasSynced(root: string): Promise<boolean> {
  const tokensPath = join(root, "src/styles/tokens.css");
  try {
    await access(tokensPath);
    const css = await readFile(tokensPath, "utf8");
    return (
      !css.includes("Starter tokens") &&
      (css.includes("Synced from Figma") || css.includes("Generated from Figma"))
    );
  } catch {
    return false;
  }
}

export function buildMcpAgentPrompt(options: SyncTokensMcpOptions): string {
  const base = buildTokenSyncPrompt({
    figmaUrl: options.figmaUrl,
    fileName: options.fileName,
    fileKey: options.fileKey,
  });

  return `${base}

## Automation constraints
- You MUST sync **all 8 variable collections** listed above — not just colors
- Preferred flow: write \`.cache/figma/variables.json\` → run \`npm run figma:apply-tokens\`
- Fallback: update \`src/styles/tokens.css\` on disk directly using the mapping rules
- Use Figma MCP \`get_variable_defs\` (fileKey: \`${options.fileKey}\`) on each FOUNDATIONS frame
- Start with \`get_metadata\` if you need node IDs for Colors, Typography, Spacing, Border, Breakpoints, or Grid pages
- Do not ask the user questions — complete the sync autonomously
- Remove any "Starter tokens" comment when real Figma values are written
`;
}

export async function syncTokensViaMcp(
  options: SyncTokensMcpOptions,
): Promise<SyncTokensMcpResult> {
  const prompt = buildMcpAgentPrompt(options);

  const agentResult = await runMcpAgentPrompt({
    root: options.root,
    prompt,
    failureLabel: "Token sync agent",
  });

  if (!agentResult.success) {
    return { success: false, message: agentResult.message };
  }

  const applied = await applyVariableCache({
    root: options.root,
    fileKey: options.fileKey,
    fileName: options.fileName,
  });

  if (applied.success) {
    return {
      success: true,
      message: applied.message,
    };
  }

  if (await tokensCssWasSynced(options.root)) {
    return {
      success: true,
      message:
        "Design tokens synced via Figma MCP (agent wrote src/styles/tokens.css directly).",
    };
  }

  return {
    success: false,
    message: `${applied.message} Agent also did not update src/styles/tokens.css.`,
  };
}
