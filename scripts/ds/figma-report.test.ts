import assert from "node:assert/strict";
import { test } from "node:test";

import { renderReport, specIssues } from "./figma-report.js";
import type { ComponentSpec } from "./spec.js";

const variant = (name: string, labelSize: number, padding: number | { value: number; token: string }) => ({
  name,
  id: name,
  props: {},
  tree: {
    name,
    type: "COMPONENT",
    layout: { direction: "row" as const, gap: { value: 8, token: "{layout.spacing.8}" }, padding: { top: 0, left: padding, right: padding } },
    radius: 6,
    fills: [{ color: "#9629CC", token: "{semantic.bg}" }],
    children: [
      { name: "Label", type: "TEXT", fills: [{ color: "#FFFFFF" }], text: { characters: "Go", fontSize: labelSize } },
      { name: "Hidden", type: "FRAME", visible: false, fills: [{ color: "#FF0000" }] },
      { name: "Icon", type: "INSTANCE", component: "Icon / Arrow", fills: [{ color: "#000000" }], children: [{ name: "Path", type: "VECTOR", fills: [{ color: "#123456" }] }] },
    ],
  },
});

const spec: ComponentSpec = {
  format: "figma-component-spec/1",
  name: "Button",
  url: "https://www.figma.com/design/KEY/?node-id=1-2",
  sets: [{ name: "Button", id: "1:2", properties: {}, variants: [variant("Size=Md", 14, 12), variant("Size=Lg", 16, { value: 16, token: "{layout.spacing.16}" })] }],
  warnings: ["Alias to a missing variable (v9)"],
};

test("specIssues finds unbound values, merges them across variants, skips hidden layers and instance internals", () => {
  const issues = specIssues(spec);
  const lines = issues.map((i) => `${i.kind} | ${i.layer} | ${i.message} | ${i.variants.join(",")}`);
  assert.deepEqual([...lines].sort(), [
    "color | Label | fill #FFFFFF isn't bound to a color variable | Size=Md,Size=Lg",
    "text-style | Label | text has no text style (font size 14px) | Size=Md",
    "color | Icon | fill #000000 isn't bound to a color variable | Size=Md,Size=Lg",
    "text-style | Label | text has no text style (font size 16px) | Size=Lg",
    "spacing | Button | padding-right 12px isn't bound to a spacing variable | Size=Md",
    "spacing | Button | padding-left 12px isn't bound to a spacing variable | Size=Md",
    "radius | Button | corner radius 6px isn't bound to a radius variable | Size=Md,Size=Lg",
    "plugin |  | Alias to a missing variable (v9) | ",
  ].sort(), "same findings");
  assert.equal(lines.length, 8);
  assert.ok(!lines.some((l) => l.includes("#FF0000") || l.includes("#123456")));
});

test("renderReport groups by component and kind, with open questions and missing exports", () => {
  const md = renderReport({
    components: [{ name: "Button", url: spec.url, total: 2, issues: specIssues(spec) }],
    notExported: ["Checkbox"],
    openQuestions: [{ scope: "Button", topic: "Hover color", body: "**Question:** No token for hover.\n**Status:** open" }],
  });
  assert.match(md, /## Open questions\n- \*\*Button: Hover color\*\* — No token for hover\./);
  assert.match(md, /## Button\n\[Open in Figma\]/);
  assert.match(md, /\*\*Corner radius not bound to variables\*\*\n- `Button`: corner radius 6px isn't bound to a radius variable \(all variants\)/);
  assert.match(md, /padding-left 12px isn't bound to a spacing variable \(Size=Md\)/);
  assert.match(md, /## Not exported yet[\s\S]*- Checkbox/);
});
