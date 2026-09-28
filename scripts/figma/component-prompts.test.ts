import assert from "node:assert/strict";
import { test } from "node:test";
import { buildComponentPrompt } from "./component-prompts.js";
import { buildComponentAgentPrompt } from "./run-component-mcp.js";
import type { CatalogEntry } from "./component-catalog.js";

const button: CatalogEntry = {
  name: "Button",
  key: "mcp",
  description: "test",
  tier: "small",
  isComponentSet: true,
  nodeId: "12:34",
  nodeUrl: "https://www.figma.com/design/AbcDefGhiJklMnoPqrStu?node-id=12-34",
};

test("buildComponentPrompt includes the pasted node URL and id", () => {
  const prompt = buildComponentPrompt({
    component: button,
    figmaUrl: button.nodeUrl!,
    fileName: "Library",
  });

  assert.match(prompt, /node-id=12-34/);
  assert.match(prompt, /Node ID: `12:34`/);
  assert.match(prompt, /File key:/);
  assert.match(prompt, /family frame/);
  assert.match(prompt, /variant axes of Button/);
  assert.match(prompt, /GetDynamicTools/);
  assert.match(prompt, /get_context_for_code_connect/);
  assert.match(prompt, /TEXT descendants/);
  assert.match(prompt, /autodocs/);
  assert.doesNotMatch(prompt, /default variant only/);
});

test("buildComponentAgentPrompt treats a family frame as one component", () => {
  const prompt = buildComponentAgentPrompt("BASE");
  assert.match(prompt, /already includes `node-id`/);
  assert.match(prompt, /family frame of related sets/);
  assert.match(prompt, /variants of this one component/);
  assert.match(prompt, /GetDynamicTools/);
  assert.match(prompt, /TEXT descendant fills/);
});
