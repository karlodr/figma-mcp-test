import assert from "node:assert/strict";
import { test } from "node:test";

import { decide, inventoryMarkdown, type ComponentFacts, type ProjectFacts } from "./status.js";

const component = (name: string, extra: Partial<ComponentFacts> = {}): ComponentFacts => ({
  name,
  figmaUrl: `https://www.figma.com/design/KEY/File?node-id=1-${name.length}`,
  built: false,
  spec: false,
  auditErrors: 0,
  inManifest: true,
  png: false,
  visual: "none",
  ...extra,
});

/** A copy that has finished every stage. Tests break one thing at a time. */
const done = (extra: Partial<ProjectFacts> = {}): ProjectFacts => ({
  client: "Acme",
  figmaFile: "https://www.figma.com/design/KEY",
  templateCommit: "abc123",
  tokenFiles: ["colors.tokens.json"],
  unregistered: [],
  tokensError: null,
  fonts: [{ family: "Inter", files: true, missingWeights: [] }],
  manifest: true,
  manifestErrors: [],
  components: [component("Button", { built: true, spec: true, png: true, visual: "pass" })],
  ...extra,
});

test("walks the stages in order, one blocker at a time", () => {
  assert.equal(decide(done({ client: null })).stage, "setup");
  assert.equal(decide(done({ tokenFiles: [] })).stage, "tokens");
  assert.equal(decide(done({ unregistered: ["colors"] })).stage, "register");
  assert.equal(decide(done({ tokensError: "broken reference" })).stage, "register");
  assert.equal(decide(done({ fonts: [{ family: "Inter", files: false, missingWeights: ["400"] }] })).stage, "fonts");
  assert.equal(decide(done({ components: [] })).stage, "plan");
  assert.equal(decide(done({ manifestErrors: ["Line 3: figma_node_url is required"] })).stage, "plan");
  assert.equal(decide(done({ components: [component("Button", { spec: true })] })).stage, "build");
  assert.equal(decide(done({ components: [component("Button", { built: true, auditErrors: 2 })] })).stage, "fix");
  assert.equal(decide(done({ components: [component("Button", { built: true, png: true, visual: "fail" })] })).stage, "visual");
  assert.equal(decide(done()).stage, "done");
});

test("setup and token export are user steps with the exact Figma path", () => {
  const setup = decide(done({ client: null }));
  assert.equal(setup.step, 1);
  assert.match(setup.next.user ?? "", /client name/);
  assert.match(setup.next.run ?? "", /^\/setup-client/);

  const tokens = decide(done({ tokenFiles: [] }));
  assert.match(tokens.next.user ?? "", /Export variables/);
  assert.match(tokens.next.run ?? "", /\/sync-tokens/);
});

test("build: components with a spec are built, the rest need a Figma export first", () => {
  const one = decide(done({ components: [component("Button", { spec: true }), component("Checkbox")] }));
  assert.equal(one.next.run, "/component Button");

  const many = decide(done({ components: [component("Button", { spec: true }), component("Chip", { spec: true })] }));
  assert.match(many.next.run ?? "", /^\/build-all/);

  const noSpec = decide(done({ components: [component("Button"), component("Checkbox")] }));
  assert.match(noSpec.next.title, /Export the component specs/);
  assert.match(noSpec.next.why, /Button, Checkbox are planned/);
  assert.match(noSpec.next.user ?? "", /Export component/);
});

test("fonts name the folders to fill", () => {
  const status = decide(done({ fonts: [{ family: "Brand Sans", files: false, missingWeights: ["400"] }] }));
  assert.match(status.next.user ?? "", /public\/fonts\/brand-sans\//);
});

test("visual: an unmapped component starts with --init", () => {
  const status = decide(done({ components: [component("Button", { built: true, spec: true, png: true, visual: "unmapped" })] }));
  assert.match(status.next.run ?? "", /pnpm ds:visual Button --init/);
});

test("notes and progress", () => {
  const status = decide(
    done({
      templateCommit: null,
      components: [
        component("Button", { built: true, spec: true, png: true, visual: "pass" }),
        component("Checkbox", { spec: true }),
        component("Extra", { built: true, inManifest: false }),
      ],
    }),
  );
  assert.deepEqual(status.progress, { planned: 2, built: 1, specs: 2, visualPass: 1 });
  assert.ok(status.notes.some((n) => n.includes("template:update --apply")));
  assert.ok(status.notes.some((n) => n.includes("Extra")));
});

test("inventory markdown lists every component", () => {
  const md = inventoryMarkdown(done({ components: [component("Button", { built: true, spec: true, png: true, visual: "pass" }), component("Chip")] }));
  assert.match(md, /\| Button \| built \| yes \| matches \|/);
  assert.match(md, /\| Chip \| to do \| no \| - \|/);
});
