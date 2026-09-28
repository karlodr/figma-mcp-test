import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildFigmaMcpServers,
  extractFailureHint,
  formatAgentFailure,
} from "./mcp-agent.js";

test("extractFailureHint prefers the MCP-unavailable thinking note", () => {
  const hint = extractFailureHint([
    {
      type: "agentConversationTurn",
      turn: {
        steps: [
          {
            type: "thinkingMessage",
            message: {
              text: "The Figma MCP tool is unavailable in the current environment.",
            },
          },
          {
            type: "assistantMessage",
            message: { text: "I'll try local scripts instead." },
          },
        ],
      },
    },
  ]);

  assert.match(hint ?? "", /MCP tool is unavailable/);
});

test("formatAgentFailure includes the run id and hint instead of a generic MCP lecture", () => {
  const message = formatAgentFailure(
    "Token sync agent",
    { id: "run-abc", status: "error" },
    "The Figma MCP tool is unavailable in the current environment.",
  );

  assert.match(message, /run-abc/);
  assert.match(message, /MCP tool is unavailable/);
  assert.doesNotMatch(message, /^Token sync agent failed \(run run-abc\)\. Ensure Figma MCP is connected/);
});

test("extractFailureHint catches GetDynamicTools cursor-only failures", () => {
  const hint = extractFailureHint([
    {
      turn: {
        steps: [
          {
            message: {
              text: "Figma MCP is unavailable through GetDynamicTools. Only the cursor namespace is visible.",
            },
          },
        ],
      },
    },
  ]);
  assert.match(hint ?? "", /GetDynamicTools/);
});

test("buildFigmaMcpServers attaches Figma as URL-only HTTP MCP", async () => {
  const servers = await buildFigmaMcpServers(process.cwd());
  assert.equal(servers.figma?.type, "http");
  assert.match(servers.figma?.url ?? "", /figma\.com/);
  assert.equal("headers" in (servers.figma ?? {}), false);
});

test("formatAgentFailure falls back to result.error.message", () => {
  const message = formatAgentFailure("Token sync agent", {
    id: "run-1",
    error: { message: "model overloaded" },
  });

  assert.match(message, /model overloaded/);
});
