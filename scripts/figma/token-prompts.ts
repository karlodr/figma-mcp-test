import { buildMappingSpec } from "./map-tokens.js";

export type TokenSyncPromptOptions = {
  figmaUrl: string;
  fileName?: string;
  fileKey?: string;
};

export function buildTokenSyncPrompt(options: TokenSyncPromptOptions): string {
  const { figmaUrl, fileName, fileKey } = options;
  const mappingSpec = buildMappingSpec();

  return `# Sync design tokens from Figma via MCP

Use **Figma MCP** to pull **all** variable collections from the design file and regenerate \`src/styles/tokens.css\`.

## Source
- Figma file: ${fileName ?? "see URL below"}
- Figma URL: ${figmaUrl}
- File key: ${fileKey ?? "see URL"}

## Required collections (sync every collection in the file)
- **Primitive: Color**
- **Primitive: Type**
- **Semantic: Color**
- **Semantic: Type**
- **Spacing**
- **Border**
- **Breakpoints**
- **Grid**
- Any other variable collections present — do not skip non-color tokens

## Instructions
1. Call Figma MCP \`get_metadata\` / \`get_variable_defs\` directly. If \`GetDynamicTools\` only lists the \`cursor\` namespace, do not abort — Figma tools are still MCP tools.
2. Use \`get_metadata\` on the file to locate FOUNDATIONS pages (Colors, Typography, Spacing, Grid, etc.)
3. Call \`get_variable_defs\` on **each** foundations frame that exposes variables — merge results into one flat object
4. Write merged variable defs to \`.cache/figma/variables.json\` using Figma keys verbatim (\`Collection/path/to/token\`)
5. Run \`npm run figma:apply-tokens\` to generate \`src/styles/tokens.css\` via \`scripts/figma/map-tokens.ts\`
6. If \`figma:apply-tokens\` fails, write \`src/styles/tokens.css\` manually using the mapping rules below

Do not use \`scripts/figma/default-tokens.css\` or \`scripts/figma/fixtures/*\` as source data for a real sync. Those files are placeholders/tests only.

## Mapping rules (\`scripts/figma/map-tokens.ts\`)
${mappingSpec}

## Output structure (\`src/styles/tokens.css\`)
The values below are examples of the shape only. Real values must come from Figma variables.

\`\`\`css
@import "tailwindcss";

:root {
  /* Primitive: Color */
  --primitive-green-500: #4EA32D;
  --primitive-neutral-white: #FFFFFF;
  /* Primitive: Type */
  --font-family-primary: Inter, sans-serif;
  /* Semantic: Color — Content */
  --content-primary: #1A1A1A;
  /* Semantic: Type — Body / Medium */
  --type-body-medium-size: 16px;
  /* Spacing */
  --spacing-4: 4px;
  /* Border */
  --radius-sm: 4px;
  /* Breakpoints */
  --breakpoint-md: 768px;
  /* Grid */
  --grid-gutter: 24px;
}

@layer base {
  :root {
    /* Shadcn UI default tokens, replace when design is ready */
    --background: var(--color-neutral-white);
    --foreground: var(--color-neutral-900);
    --card: var(--color-neutral-white);
    --card-foreground: var(--color-neutral-900);
    --border: var(--color-neutral-200);
    --input: var(--color-neutral-200);
    --ring: var(--color-accent-blue-500);
    /* Full shadcn variable set is generated. */
  }
}

@theme {
  --color-brand-500: var(--primitive-green-500);
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --font-sans: var(--font-family-primary);
  --text-16: 16px;
  --leading-24: 24px;
  --spacing-4: var(--spacing-4);
  --radius-sm: var(--radius-sm);
  --breakpoint-md: var(--breakpoint-md);
  --grid-gutter: var(--grid-gutter);
}

@utility text-body {
  @apply font-sans text-16 leading-24;
}
\`\`\`

## Stack rules
- Tailwind CSS v4 (\`@import "tailwindcss"\` + \`@theme\`) — no \`tailwind.config.js\`
- Never hardcode hex in components — only in \`tokens.css\`
- Preserve semantic naming (\`text-content-primary\`, \`bg-surface-page\`, \`p-4\`, \`rounded-sm\`)
- Typography utilities define scale only; compose weight with Tailwind \`font-*\` classes
- See \`.cursorrules\` for full component conventions
`;
}

export function buildGettingStartedPrompt(options: {
  figmaUrl: string;
  fileName?: string;
  firstComponent?: string;
}): string {
  const { figmaUrl, fileName, firstComponent = "Button" } = options;

  return `# Getting started — Figma design system

Complete these steps **in order** using **Figma MCP** (connect in Cursor Settings → Tools & MCP).

## Source
- Figma file: ${fileName ?? "see URL below"}
- Figma URL: ${figmaUrl}

## Step 1 — Verify design tokens
Tokens should already be synced in \`src/styles/tokens.css\` from \`npm run ds:init\`.
If outdated or missing typography/spacing/grid tokens, run \`npm run figma:sync-tokens-mcp\`.

## Step 2 — Implement ${firstComponent}
1. Call \`get_design_context\` for the **${firstComponent}** component (use a URL with \`node-id=\`)
2. Create \`src/components/${firstComponent}/\` with:
   - \`${firstComponent}.component.tsx\`
   - \`${firstComponent}.stories.tsx\`
   - \`${firstComponent}.test.tsx\`
   - \`index.ts\`
3. Use \`cva\` + \`cn\`, presentational only, WCAG 2.1 AA
4. Export from \`src/components/index.ts\`

## Rules
- Use localhost asset URLs from MCP — no icon packages or placeholders
- No hardcoded hex in components
- Follow \`.cursorrules\` for file structure and stack
`;
}
