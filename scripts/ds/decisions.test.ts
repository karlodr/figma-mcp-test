import assert from "node:assert/strict";
import { test } from "node:test";

import { parseDecisions } from "./decisions.js";

test("parseDecisions reads entries, skips the format comment, flags open questions", () => {
  const md = `# Design decisions

<!--
## YYYY-MM-DD · <Component> · <topic>
**Status:** open
-->

## 2026-12-07 · Button · Hover color
**Question:** Figma's hover color has no token.
**Status:** open

## 2026-12-05 · Tokens · Inverse text
**Question:** inverse equals default.
**Decision:** Keep both; designer will fix in Figma.
`;
  const entries = parseDecisions(md);
  assert.deepEqual(
    entries.map((e) => [e.date, e.scope, e.topic, e.open]),
    [
      ["2026-12-07", "Button", "Hover color", true],
      ["2026-12-05", "Tokens", "Inverse text", false],
    ],
  );
  assert.match(entries[1]!.body, /designer will fix/);
});
