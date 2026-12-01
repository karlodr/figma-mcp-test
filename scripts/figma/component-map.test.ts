import assert from "node:assert/strict";
import { test } from "node:test";
import { parseComponentMap, resolveComponentMap, toComponentName } from "./component-map.js";

const FILE_KEY = "ABC123";

test("parseComponentMap reads copied Figma selection URLs", () => {
  const parsed = parseComponentMap(`
# Small components
component_name: button
figma_node_url: https://www.figma.com/design/${FILE_KEY}/File?node-id=12-34

component_name: link
figma_node_url: https://www.figma.com/design/${FILE_KEY}/File?node-id=56-78
`);

  const mapped = resolveComponentMap(parsed.entries, FILE_KEY);

  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(mapped.errors, []);
  assert.equal(mapped.entries.length, 2);
  assert.equal(mapped.entries[0]?.name, "Button");
  assert.equal(mapped.entries[0]?.nodeId, "12:34");
  assert.equal(mapped.entries[0]?.nodeUrl, `https://www.figma.com/design/${FILE_KEY}?node-id=12-34`);
});

test("component map reports duplicate component names", () => {
  const parsed = parseComponentMap(`
component_name: Button
figma_node_url: https://www.figma.com/design/${FILE_KEY}/File?node-id=12-34

component_name: button
figma_node_url: https://www.figma.com/design/${FILE_KEY}/File?node-id=56-78
`);

  const mapped = resolveComponentMap(parsed.entries, FILE_KEY);

  assert.equal(mapped.entries.length, 1);
  assert.match(mapped.errors.join("\n"), /duplicate component_name "Button"/);
});

test("component map requires node selection URLs", () => {
  const parsed = parseComponentMap(`
component_name: Button
figma_node_url: https://www.figma.com/design/${FILE_KEY}/File
`);

  const mapped = resolveComponentMap(parsed.entries, FILE_KEY);

  assert.equal(mapped.entries.length, 0);
  assert.match(mapped.errors.join("\n"), /Copy link to selection/);
});

test("component map rejects links from another Figma file", () => {
  const parsed = parseComponentMap(`
component_name: Button
figma_node_url: https://www.figma.com/design/OTHER123/File?node-id=12-34
`);

  const mapped = resolveComponentMap(parsed.entries, FILE_KEY);

  assert.equal(mapped.entries.length, 0);
  assert.match(mapped.errors.join("\n"), /another Figma file/);
});

test("component map reports missing fields and unknown keys", () => {
  const parsed = parseComponentMap(`
component_name: Button
unknown: nope
`);

  const mapped = resolveComponentMap(parsed.entries, FILE_KEY);

  assert.match(parsed.errors.join("\n"), /unknown key "unknown"/);
  assert.match(mapped.errors.join("\n"), /figma_node_url is required/);
});

test("toComponentName makes PascalCase names", () => {
  assert.equal(toComponentName("button"), "Button");
  assert.equal(toComponentName("icon button"), "IconButton");
  assert.equal(toComponentName("Forms/Text-Field"), "FormsTextField");
});
