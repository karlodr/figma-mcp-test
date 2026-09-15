import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Agent, CursorAgentError } from "@cursor/sdk";

export type McpAgentRunResult = {
  success: boolean;
  message: string;
  runId?: string;
};

export function getCursorApiKey(): string | undefined {
  return process.env.CURSOR_API_KEY?.trim() || undefined;
}

export async function readMcpConfig(
  root: string,
): Promise<Record<string, { url: string }>> {
  try {
    const raw = await readFile(join(root, ".cursor/mcp.json"), "utf8");
    const config = JSON.parse(raw) as {
      mcpServers?: Record<string, { url?: string }>;
    };
    const servers = config.mcpServers ?? {};
    const result: Record<string, { url: string }> = {};
    for (const [name, server] of Object.entries(servers)) {
      if (server.url) result[name] = { url: server.url };
    }
    return result;
  } catch {
    return { figma: { url: "https://mcp.figma.com/mcp" } };
  }
}

export async function runMcpAgentPrompt(options: {
  root: string;
  prompt: string;
  failureLabel?: string;
}): Promise<McpAgentRunResult> {
  const apiKey = getCursorApiKey();
  if (!apiKey) {
    return {
      success: false,
      message:
        "Missing CURSOR_API_KEY. Add it to .env.local (https://cursor.com/settings → API Keys).",
    };
  }

  const mcpConfig = await readMcpConfig(options.root);
  const mcpServers: Record<string, { type: "http"; url: string }> = {};
  for (const [name, server] of Object.entries(mcpConfig)) {
    mcpServers[name] = { type: "http", url: server.url };
  }

  const failureLabel = options.failureLabel ?? "Cursor agent";

  try {
    const result = await Agent.prompt(options.prompt, {
      apiKey,
      model: { id: "composer-2.5" },
      local: {
        cwd: options.root,
        settingSources: ["project", "plugins"],
      },
      mcpServers,
    });

    if (result.status === "error") {
      return {
        success: false,
        message: `${failureLabel} failed (run ${result.id}). Ensure Figma MCP is connected in Cursor Settings → Tools & MCP.`,
        runId: result.id,
      };
    }

    return {
      success: true,
      message: `${failureLabel} finished (run ${result.id}).`,
      runId: result.id,
    };
  } catch (error) {
    if (error instanceof CursorAgentError) {
      return {
        success: false,
        message: `${failureLabel} could not start: ${error.message}. Check CURSOR_API_KEY and Figma MCP connection.`,
      };
    }

    const message = error instanceof Error ? error.message : String(error);
    return { success: false, message };
  }
}
