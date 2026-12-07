import assert from "node:assert/strict";
import { test } from "node:test";

import { checkEnv, checkHookModes, checkNode, checkPnpm, summarize } from "./doctor.js";

test("checkNode: too old fails with the nvm fix, other majors warn, the pinned one passes", () => {
  const old = checkNode("v20.19.0", ">=22.0.0", "24\n");
  assert.equal(old.status, "fail");
  assert.match(old.fix ?? "", /nvm alias default 24/);
  assert.equal(checkNode("v22.12.0", ">=22.0.0", "24").status, "warn");
  assert.equal(checkNode("v24.1.0", ">=22.0.0", "24").status, "ok");
  assert.equal(checkNode("v24.1.0", ">=22.0.0", undefined).status, "ok");
});

test("checkPnpm: missing fails, another major warns", () => {
  assert.equal(checkPnpm(null, "pnpm@10.13.1").status, "fail");
  assert.equal(checkPnpm("9.15.0", "pnpm@10.13.1").status, "warn");
  assert.equal(checkPnpm("10.20.0", "pnpm@10.13.1").status, "ok");
});

test("checkHookModes: shell hooks must be executable, .ts helpers don't", () => {
  const bad = checkHookModes([
    { name: "stop.sh", mode: 0o100644 },
    { name: "post-edit.sh", mode: 0o100755 },
    { name: "claude-hook.ts", mode: 0o100644 },
  ]);
  assert.equal(bad.status, "fail");
  assert.match(bad.detail, /stop\.sh/);
  assert.doesNotMatch(bad.detail, /post-edit|claude-hook/);
  assert.equal(checkHookModes([{ name: "stop.sh", mode: 0o100755 }]).status, "ok");
});

test("checkEnv compares FIGMA_FILE_KEY with package.json's Figma file", () => {
  const file = "https://www.figma.com/design/AbC123";
  assert.equal(checkEnv(null, null).status, "ok");
  assert.equal(checkEnv(null, file).status, "warn");
  assert.equal(checkEnv("FIGMA_FILE_KEY=other\n", file).status, "warn");
  assert.equal(checkEnv("# x\nFIGMA_FILE_KEY=AbC123\n", file).status, "ok");
});

test("summarize ignores fixed problems", () => {
  const counts = summarize([
    { id: "a", label: "a", status: "fail", detail: "" },
    { id: "b", label: "b", status: "fail", detail: "", fixed: true },
    { id: "c", label: "c", status: "warn", detail: "" },
  ]);
  assert.deepEqual(counts, { fails: 1, warns: 1 });
});
