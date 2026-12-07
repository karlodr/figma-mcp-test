import assert from "node:assert/strict";
import { test } from "node:test";

import { specFingerprint, specState } from "./built.js";

test("specFingerprint ignores formatting and plugin warnings, not design changes", () => {
  const a = specFingerprint('{"name":"Button","sets":[{"name":"Button"}],"warnings":[]}');
  const b = specFingerprint('{\n  "name": "Button",\n  "sets": [{ "name": "Button" }],\n  "warnings": ["x"]\n}\n');
  const c = specFingerprint('{"name":"Button","sets":[{"name":"Button","description":"new"}]}');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^[0-9a-f]{16}$/);
});

test("specState compares with the recorded fingerprint", () => {
  const record = { Button: { spec: "abc", at: "2026-12-01" } };
  assert.equal(specState(record, "Button", "abc"), "current");
  assert.equal(specState(record, "Button", "def"), "changed");
  assert.equal(specState(record, "Chip", "abc"), "unrecorded");
});
