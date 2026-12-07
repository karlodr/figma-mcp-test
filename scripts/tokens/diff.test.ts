import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { fixtureTokensCss } from "../test/fixtures.js";
import { breakages, cssDeclarations, diffCss } from "./diff.js";

const dirs: string[] = [];
after(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

const BEFORE = `:root {
  --brand: #111;
  --gone: 1px;
}
[data-theme="dark"] {
  --brand: #eee;
}
@theme inline {
  --color-brand: var(--brand);
}
@utility text-body {
  font-size: var(--size);
}
`;

const AFTER = `:root {
  --brand: #222;
  --new: 2px;
}
[data-theme="dark"] {
  --brand: #eee;
}
@theme inline {
  --color-brand: var(--brand);
}
@utility text-label {
  font-size: var(--size);
}
`;

test("cssDeclarations keys mode overrides by selector and skips utility bodies", () => {
  const { vars, utilities } = cssDeclarations(BEFORE);
  assert.equal(vars.get("--brand"), "#111");
  assert.equal(vars.get('[data-theme="dark"] --brand'), "#eee");
  assert.equal(vars.get("@theme inline --color-brand"), "var(--brand)");
  assert.equal(vars.has("--size"), false);
  assert.deepEqual([...utilities], ["text-body"]);
});

test("diffCss reports added, removed, changed variables and utilities", () => {
  assert.deepEqual(diffCss(BEFORE, AFTER), {
    added: ["--new"],
    removed: ["--gone"],
    changed: [{ name: "--brand", from: "#111", to: "#222" }],
    utilitiesAdded: ["text-label"],
    utilitiesRemoved: ["text-body"],
  });
});

test("breakages finds component classes that only the old tokens support", async () => {
  const components = await mkdtemp(join(tmpdir(), "diff-components-"));
  dirs.push(components);
  await mkdir(join(components, "Badge"));
  await writeFile(
    join(components, "Badge/Badge.component.tsx"),
    'export const Badge = () => <span className="bg-background-brand-default p-4 bg-nope" />;\n',
  );
  const before = await fixtureTokensCss();
  // Drop the brand background token: its utility stops working; bg-nope was already broken.
  const after = before.replace(/^\s*--color-background-brand-default:.*$/m, "");
  const broken = await breakages(before, after, components);
  assert.deepEqual(broken.map((b) => b.className), ["bg-background-brand-default"]);
  assert.deepEqual(await breakages(before, before, components), []);
});

test("suggestRenames pairs a removed variable with the one new variable holding its value", async () => {
  const { suggestRenames } = await import("./diff.js");
  const before = ":root {\n  --brand-old: #111;\n  --keep: 1px;\n  --gone: #999;\n}\n";
  const after = ":root {\n  --brand-new: #111;\n  --keep: 1px;\n  --a: #555;\n  --b: #555;\n}\n";
  assert.deepEqual(suggestRenames(before, after), [{ from: "--brand-old", to: "--brand-new" }]);
  // once deprecated, the old name is still there (as an alias), so it's neither removed nor a rename
  const deprecated = after.replace("}\n", "  --brand-old: var(--brand-new); /* deprecated: use --brand-new */\n}\n");
  assert.deepEqual(diffCss(before, deprecated).removed, ["--gone"]);
});
