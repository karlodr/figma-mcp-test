import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { applyVariableCache } from "./apply-variable-cache.js";
import { runMcpAgentPrompt } from "./mcp-agent.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config();

const FILE_KEY = process.argv[2] ?? process.env.FIGMA_FILE_KEY ?? "Xh06cAknlLiQ29obqbve9t";
const FIGMA_URL =
  process.argv[3] ??
  process.env.FIGMA_FILE_URL ??
  `https://www.figma.com/design/${FILE_KEY}`;

/** Foundations frames that expose variable collections in this file. */
const FOUNDATION_NODE_IDS = [
  { id: "957:3334", label: "Colors" },
  { id: "957:3335", label: "Typography" },
  { id: "2:11", label: "Grid & spacing page" },
  { id: "300:3038", label: "Primitive colors" },
  { id: "216:22117", label: "Semantic colors" },
  { id: "362:4188", label: "Primitive Colors showcase" },
];

function buildFetchVariablesPrompt(): string {
  const nodeList = FOUNDATION_NODE_IDS.map(
    (node) => `- \`${node.label}\` → nodeId \`${node.id}\``,
  ).join("\n");

  return `# Fetch Figma variables only

Use **Figma MCP** \`get_variable_defs\` to pull **all** variable collections and write \`.cache/figma/variables.json\`.

## Source
- fileKey: \`${FILE_KEY}\`
- figmaUrl: ${FIGMA_URL}

## Frames (call get_variable_defs on EACH)
${nodeList}

## Required output
1. Merge every \`get_variable_defs\` result into one flat JSON object
2. Keys must use Figma format verbatim: \`Collection/path/to/token\`
3. Write ONLY \`.cache/figma/variables.json\` — do not edit tokens.css
4. Include all 8 collections: Primitive: Color, Primitive: Type, Semantic: Color, Semantic: Type, Spacing, Border, Breakpoints, Grid
5. Do not ask questions — finish autonomously
`;
}

async function main() {
  console.log("Fetching Figma variables via MCP agent...\n");

  const agentResult = await runMcpAgentPrompt({
    root: ROOT,
    prompt: buildFetchVariablesPrompt(),
    failureLabel: "Variable fetch agent",
  });

  if (!agentResult.success) {
    console.error(`✗ ${agentResult.message}`);
    process.exit(1);
  }

  console.log(`✓ ${agentResult.message}\n`);

  const applied = await applyVariableCache({
    root: ROOT,
    fileKey: FILE_KEY,
  });

  if (applied.success) {
    console.log(`✓ ${applied.message}`);
    process.exit(0);
  }

  console.error(`✗ ${applied.message}`);
  process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
