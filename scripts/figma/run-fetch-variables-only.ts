import dotenv from "dotenv";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runMcpAgentPrompt } from "./mcp-agent.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config();

const prompt = `# Fetch Figma variables only

Use **Figma MCP** \`get_variable_defs\` to pull **all** variable collections and write \`.cache/figma/variables.json\`.

## Source
- fileKey: \`Xh06cAknlLiQ29obqbve9t\`
- figmaUrl: https://www.figma.com/design/Xh06cAknlLiQ29obqbve9t

## Frames (call get_variable_defs on EACH)
- \`Colors\` → nodeId \`957:3334\`
- \`Typography\` → nodeId \`957:3335\`
- \`Grid & spacing page\` → nodeId \`2:11\`
- \`Primitive colors\` → nodeId \`300:3038\`
- \`Semantic colors\` → nodeId \`216:22117\`
- \`Primitive Colors showcase\` → nodeId \`362:4188\`

## Required output
1. Merge every \`get_variable_defs\` result into one flat JSON object
2. Keys must use Figma format verbatim: \`Collection/path/to/token\`
3. Write ONLY \`.cache/figma/variables.json\` — do not edit tokens.css
4. Include all 8 collections: Primitive: Color, Primitive: Type, Semantic: Color, Semantic: Type, Spacing, Border, Breakpoints, Grid
5. Do not ask questions — finish autonomously
`;

async function main() {
  const result = await runMcpAgentPrompt({
    root: ROOT,
    prompt,
    failureLabel: "Variable fetch agent",
  });

  console.log(JSON.stringify(result, null, 2));
  process.exit(result.success ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
