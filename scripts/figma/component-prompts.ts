import type { CatalogEntry, ComponentTier } from "./component-catalog.js";

export type ComponentPromptOptions = {
  component: CatalogEntry;
  figmaUrl: string;
  fileName?: string;
  tier?: ComponentTier;
};

export function buildComponentPrompt(options: ComponentPromptOptions): string {
  const { component, figmaUrl, fileName, tier = component.tier } = options;
  const componentDir = `src/components/${component.name}/`;

  return `# Implement ${component.name} from Figma

Use **Figma MCP** to fetch design context, then implement this component in our design system.

## Source
- Figma file: ${fileName ?? "see URL below"}
- Figma URL: ${figmaUrl}
- Component: **${component.name}** (${component.isComponentSet ? "component set" : "component"})
- Tier: ${tier}
- Figma key: \`${component.key}\`

## Instructions
1. Use Figma MCP \`get_design_context\` for the **${component.name}** component — use a Figma URL with \`node-id=\`
2. If tokens are outdated, run \`npm run figma:sync-tokens-mcp\` first
3. Map all colors/spacing to semantic tokens from \`src/styles/tokens.css\` — no hardcoded hex values
4. Use localhost asset URLs from MCP directly — do not add icon packages or placeholders
5. Create the full component folder:

\`\`\`text
${componentDir}
├── ${component.name}.component.tsx
├── ${component.name}.stories.tsx
├── ${component.name}.test.tsx
└── index.ts
\`\`\`

5. Use \`cva\` + \`cn\` for variants matching Figma component properties
6. Component must be presentational: props + callbacks only, no fetch/router/store
7. WCAG 2.1 AA: focus rings, aria attributes, keyboard support
8. Export from \`src/components/index.ts\`

## Stack
- Next.js App Router, TypeScript strict
- Tailwind CSS v4 utilities from \`@theme\` (e.g. \`bg-surface-card\`, \`text-content-primary\`)
- Vitest + React Testing Library tests
- Storybook CSF 3 stories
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
    .map((c) => `- **${c.name}** (${c.tier})`)
    .join("\n");

  return `# Implement components from Figma (batch)

Use **Figma MCP** connected in Cursor. Implement each component one at a time, in order.

## Source
- Figma file: ${fileName ?? "see URL below"}
- Figma URL: ${figmaUrl}

## Components (in order)
${list}

## Per-component checklist
1. Fetch design context via Figma MCP
2. Create \`src/components/<Name>/\` with .component.tsx, .stories.tsx, .test.tsx, index.ts
3. Use semantic tokens from \`src/styles/tokens.css\`
4. Presentational only, cva variants, WCAG 2.1 AA
5. Export from \`src/components/index.ts\`

Start with **${ordered[0]?.name ?? "the first component"}**.
`;
}
