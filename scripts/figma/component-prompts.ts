import type { CatalogEntry, ComponentTier } from "./component-catalog.js";
import { parseFigmaUrl } from "./client.js";

export type ComponentPromptOptions = {
  component: CatalogEntry;
  figmaUrl: string;
  fileName?: string;
  fileKey?: string;
  tier?: ComponentTier;
};

export function buildComponentPrompt(options: ComponentPromptOptions): string {
  const { component, figmaUrl, fileName, tier = component.tier } = options;
  const componentDir = `src/components/${component.name}/`;
  const parsed = (() => {
    try {
      return parseFigmaUrl(figmaUrl);
    } catch {
      return { fileKey: options.fileKey, nodeId: component.nodeId };
    }
  })();
  const nodeId = component.nodeId ?? parsed.nodeId ?? "see URL";
  const fileKey = options.fileKey ?? parsed.fileKey ?? "see URL";

  return `# Implement ${component.name} from Figma

Use **Figma MCP** to fetch design context, then implement this component in our design system.

## Source
- Figma file: ${fileName ?? "see URL below"}
- Figma URL: ${figmaUrl}
- File key: \`${fileKey}\`
- Node ID: \`${nodeId}\` (colons, not hyphens)
- Component: **${component.name}** — one React component, even if Figma shows several related sets
- Folder: \`${componentDir}\` (only this folder — never Chip + SmallChip + ChipLink)
- Tier: ${tier}
- Figma key: \`${component.key}\`

## Instructions
1. The pasted node may be a **component set** OR a **family frame** that contains related sets (e.g. Chip, Small Chip, Chiplink). Call \`get_metadata\` / \`get_screenshot\` / \`get_design_context\` on fileKey \`${fileKey}\` nodeId \`${nodeId}\`. Then call \`get_context_for_code_connect\` on each nested COMPONENT_SET.
2. If the node contains multiple related sets — including sibling sections on the same page (e.g. Chips + Chips with states) — they are **variant axes of ${component.name}**, not separate components. Example: Chip + Small Chip + Chiplink → one \`Chip\` with \`kind\` (badge / small / link), plus tone and shape. Do not create extra folders. A node named only "Chips with states" is Chiplink, not the whole family.
3. Do **not** decide Figma is missing just because \`GetDynamicTools\` only lists the \`cursor\` namespace — call Figma MCP tools by name.
4. Walk **TEXT descendants** for label color. Call \`get_variable_defs\` on the text node if the frame has no text fill. Do not guess \`text-neutral-white\` or skip the label color.
5. Only implement variant axes that exist in the family (colors, sizes, kinds). Do not invent extra types that are not in Figma.
6. Map Figma State=Hover/Pressed/Focus to CSS \`:hover\` / \`:active\` / \`:focus-visible\`. Map State=Disabled to the native \`disabled\` attribute. Do not add a \`state\` prop.
7. Use a Default variant for layout (padding, radius, type size), then apply the other states/sizes from the family + screenshot.
8. If tokens are outdated, run \`npm run figma:sync-tokens-mcp\` first
9. Map all colors/spacing to semantic tokens from \`src/styles/tokens.css\` — no hardcoded hex values. Prefer content tokens for text fills, not primitive palette names, unless that is what the TEXT node binds.
10. Use localhost asset URLs from MCP directly — do not add icon packages or placeholders
11. Create the full component folder:

\`\`\`text
${componentDir}
├── ${component.name}.component.tsx
├── ${component.name}.stories.tsx
├── ${component.name}.test.tsx
└── index.ts
\`\`\`

12. Use \`cva\` + \`cn\` for variants matching the family (size, kind, color, etc.)
13. Component must be presentational: props + callbacks only, no fetch/router/store
14. WCAG 2.1 AA: focus rings, aria attributes, keyboard support
15. Export from \`src/components/index.ts\`

## Stack
- Next.js App Router, TypeScript strict
- Tailwind CSS v4 utilities from \`@theme\` (e.g. \`bg-surface-card\`, \`text-content-primary\`)
- Vitest + React Testing Library tests
- Storybook CSF 3 stories with \`tags: ["autodocs"]\` so each component gets a Docs page
`;
}

export function buildBatchPrompt(
  components: CatalogEntry[],
  figmaUrl: string,
  fileName?: string,
): string {
  const ordered = [...components].sort((a, b) => {
    const tierOrder = { small: 0, medium: 1, large: 2 };
    return tierOrder[a.tier] - tierOrder[b.tier] || a.name.localeCompare(b.name);
  });

  const list = ordered
    .map((c) => {
      const node = c.nodeId ? ` — node ${c.nodeId}` : " — needs a component-set node link";
      return `- **${c.name}** (${c.tier})${node}`;
    })
    .join("\n");

  return `# Implement components from Figma (batch)

Use **Figma MCP** connected in Cursor. Implement each component one at a time, in order.

## Source
- Figma file: ${fileName ?? "see URL below"}
- Figma URL: ${figmaUrl}

## Components (in order)
${list}

## Per-component checklist
1. Fetch the **component set** via Figma MCP using that component's node URL (\`?node-id=\`)
2. Read TEXT descendants for label color
3. Create \`src/components/<Name>/\` with .component.tsx, .stories.tsx, .test.tsx, index.ts
4. Use semantic tokens from \`src/styles/tokens.css\`
5. Presentational only, cva variants, WCAG 2.1 AA
6. Export from \`src/components/index.ts\`

Start with **${ordered[0]?.name ?? "the first component"}**.
`;
}
