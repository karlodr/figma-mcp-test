import { runMcpAgentPrompt } from "./mcp-agent.js";
import { buildComponentPrompt } from "./component-prompts.js";
import type { CatalogEntry } from "./component-catalog.js";
import { writeComponentPrompt } from "./wizard-state.js";

export type RunComponentOptions = {
  root: string;
  component: CatalogEntry;
  figmaUrl: string;
  fileName?: string;
};

export type RunComponentResult = {
  success: boolean;
  message: string;
};

export function buildComponentAgentPrompt(basePrompt: string): string {
  return `${basePrompt}

## Automation constraints
- Do not ask the user questions — complete the component autonomously
- Design tokens are already synced in \`src/styles/tokens.css\`
- You MUST create all component files on disk before finishing, including \`.test.tsx\` (Vitest + RTL)
- Use Figma MCP \`get_design_context\` with a URL that includes \`node-id=\`
`;
}

export async function runComponentViaMcp(
  options: RunComponentOptions,
): Promise<RunComponentResult> {
  const { root, component, figmaUrl, fileName } = options;

  const basePrompt = buildComponentPrompt({
    component,
    figmaUrl,
    fileName,
  });

  await writeComponentPrompt(root, component.name, basePrompt);

  const prompt = buildComponentAgentPrompt(basePrompt);

  const result = await runMcpAgentPrompt({
    root,
    prompt,
    failureLabel: `${component.name} agent`,
  });

  return {
    success: result.success,
    message: result.message,
  };
}
