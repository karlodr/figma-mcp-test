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
- The Figma URL already includes \`node-id\`. That node may be one set OR a family frame of related sets.
- Related sets under that node (Chip, Small Chip, Chiplink) become **variants of this one component**, not extra folders.
- Pass that fileKey + nodeId to \`get_metadata\`, \`get_design_context\`, and \`get_screenshot\`, then \`get_context_for_code_connect\` on nested sets.
- If \`GetDynamicTools\` only shows \`cursor\`, still call the Figma MCP tools by name. Do not abort.
- Do not call \`get_design_context\` without that nodeId. Do not swap in a single Default instance.
- Read TEXT descendant fills for label color.
- Create only this one component folder, then stop.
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
