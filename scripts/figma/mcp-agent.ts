import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Agent, CursorAgentError } from "@cursor/sdk";

const DEFAULT_FIGMA_MCP_URL = "https://mcp.figma.com/mcp";

export type McpAgentRunResult = {
  success: boolean;
  message: string;
  runId?: string;
};

type AgentRunLike = {
  id?: string;
  status?: string;
  result?: string;
  error?: { message?: string; code?: string };
};

type ConversationStep = {
  type?: string;
  message?: { text?: string };
};

type ConversationTurn = {
  type?: string;
  turn?: { steps?: ConversationStep[] };
};

export type FigmaMcpServer = {
  type: "http";
  url: string;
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
    return { figma: { url: DEFAULT_FIGMA_MCP_URL } };
  }
}

/** Inline Figma MCP without headers so the SDK can reuse Cursor's saved OAuth. */
export async function buildFigmaMcpServers(
  root: string,
): Promise<Record<string, FigmaMcpServer>> {
  const config = await readMcpConfig(root);
  const url = config.figma?.url ?? DEFAULT_FIGMA_MCP_URL;
  return {
    figma: {
      type: "http",
      url,
    },
  };
}

export function extractFailureHint(turns: ConversationTurn[]): string | undefined {
  const texts: string[] = [];

  for (const turn of turns) {
    for (const step of turn.turn?.steps ?? []) {
      const text = step.message?.text?.trim();
      if (text) texts.push(text);
    }
  }

  const mcpMissing = texts.find((text) =>
    /mcp tool is unavailable|figma mcp.*(unavailable|not connected|not available)|GetDynamicTools|only the cursor namespace/i.test(
      text,
    ),
  );

  return mcpMissing ?? texts.at(-1)?.slice(0, 400);
}

export function formatAgentFailure(
  failureLabel: string,
  result: AgentRunLike,
  hint?: string,
): string {
  const parts = [`${failureLabel} failed (run ${result.id ?? "unknown"}).`];

  if (result.error?.message) {
    parts.push(result.error.message);
  } else if (hint) {
    parts.push(hint);
  } else if (result.result?.trim()) {
    parts.push(result.result.trim().slice(0, 400));
  } else {
    parts.push("The Cursor agent run started but did not finish.");
  }

  if (/mcp tool is unavailable|figma mcp|GetDynamicTools|cursor namespace/i.test(parts.join(" "))) {
    parts.push(
      "The local wizard agent must have Figma MCP attached (OAuth reused from Cursor). Stay signed in to Figma in Cursor Settings → Tools & MCP, then re-run. The node link itself is fine if it includes ?node-id=.",
    );
  }

  return parts.join(" ");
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

  const failureLabel = options.failureLabel ?? "Cursor agent";
  const mcpServers = await buildFigmaMcpServers(options.root);

  const agent = await Agent.create({
    apiKey,
    model: { id: "composer-2.5" },
    // URL-only (no headers) so a personal API key can reuse Cursor OAuth for this URL.
    mcpServers,
    local: {
      cwd: options.root,
      settingSources: ["all"],
    },
  });

  try {
    const run = await agent.send(options.prompt);
    const result = await run.wait();

    if (result.status === "error") {
      let hint: string | undefined;
      if (run.supports("conversation")) {
        try {
          hint = extractFailureHint(await run.conversation());
        } catch {
          hint = undefined;
        }
      }

      return {
        success: false,
        message: formatAgentFailure(failureLabel, result, hint),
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
        message: `${failureLabel} could not start: ${error.message}. Check CURSOR_API_KEY and that Figma is connected in Cursor Settings → Tools & MCP.`,
      };
    }

    const message = error instanceof Error ? error.message : String(error);
    return { success: false, message };
  } finally {
    await agent[Symbol.asyncDispose]();
  }
}
