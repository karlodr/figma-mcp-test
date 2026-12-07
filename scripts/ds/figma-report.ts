/**
 * pnpm ds:figma-report                → a report for the designer: what to fix in Figma (Markdown)
 * pnpm ds:figma-report --out <file>   → write it to a file (e.g. design/figma-report.md)
 * pnpm ds:figma-report --json
 *
 * From the plugin's spec exports in design/components/ it collects values that aren't bound
 * to a variable (hard-coded colors, spacing, radius, stroke widths), text without a text style,
 * and the plugin's warnings. It also lists planned components that haven't been exported, and
 * the open questions in design/decisions.md. Fixing these in Figma beats working around them in code.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { loadComponentMap } from "../figma/component-map.js";
import { readDecisions } from "./decisions.js";
import type { ComponentSpec, SpecNode } from "./spec.js";

const ROOT = join(import.meta.dirname, "../..");

export type IssueKind = "color" | "spacing" | "radius" | "stroke" | "text-style" | "plugin";

export type Issue = {
  kind: IssueKind;
  /** Layer path inside the variant, e.g. "Button / Label". */
  layer: string;
  message: string;
  /** Variants the issue appears in. */
  variants: string[];
};

type Tokenized = number | string | { value: number | string; token: string } | undefined;

const isRaw = (v: Tokenized): v is number | string => v !== undefined && typeof v !== "object" && v !== 0 && v !== "0";
const px = (v: number | string) => (typeof v === "number" ? `${v}px` : v);

/** Unbound values in one variant tree. */
function nodeIssues(node: SpecNode, path: string[], out: Omit<Issue, "variants">[]): void {
  if (node.visible === false) return;
  const layer = [...path, node.name].join(" / ");
  const add = (kind: IssueKind, message: string) => out.push({ kind, layer, message });

  for (const fill of node.fills ?? []) if (fill.color && !fill.token) add("color", `fill ${fill.color} isn't bound to a color variable`);
  for (const stroke of node.strokes ?? []) if (stroke.color && !stroke.token) add("color", `stroke ${stroke.color} isn't bound to a color variable`);

  const layout = node.layout;
  if (layout) {
    if (isRaw(layout.gap as Tokenized)) add("spacing", `gap ${px(layout.gap as number)} isn't bound to a spacing variable`);
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const value = layout.padding?.[side] as Tokenized;
      if (isRaw(value)) add("spacing", `padding-${side} ${px(value)} isn't bound to a spacing variable`);
    }
  }
  const radii = typeof node.radius === "object" && node.radius !== null && !("token" in node.radius) ? Object.values(node.radius) : [node.radius];
  for (const radius of radii) if (isRaw(radius as Tokenized)) add("radius", `corner radius ${px(radius as number)} isn't bound to a radius variable`);
  if (isRaw(node.strokeWeight as Tokenized) && (node.strokes?.length ?? 0) > 0) {
    add("stroke", `stroke width ${px(node.strokeWeight as number)} isn't bound to a variable`);
  }
  if (node.text && !node.text.style) {
    const size = node.text.fontSize as Tokenized;
    add("text-style", `text has no text style${isRaw(size) ? ` (font size ${px(size)})` : ""}`);
  }
  if (node.component) return; // nested instances are reported with their own component
  for (const child of node.children ?? []) nodeIssues(child, [...path, node.name], out);
}

/** Issues for one spec, merged across variants. */
export function specIssues(spec: ComponentSpec): Issue[] {
  const merged = new Map<string, Issue>();
  for (const set of spec.sets) {
    for (const variant of set.variants) {
      const found: Omit<Issue, "variants">[] = [];
      for (const child of variant.tree.children ?? []) nodeIssues(child, [], found);
      // the variant frame itself
      nodeIssues({ ...variant.tree, children: [], name: set.name }, [], found);
      for (const issue of found) {
        const key = `${issue.kind}|${issue.layer}|${issue.message}`;
        const existing = merged.get(key) ?? { ...issue, variants: [] };
        existing.variants.push(variant.name);
        merged.set(key, existing);
      }
    }
  }
  const issues = [...merged.values()];
  for (const warning of spec.warnings ?? []) issues.push({ kind: "plugin", layer: "", message: warning, variants: [] });
  return issues;
}

export type Report = {
  components: { name: string; url?: string | null; total: number; issues: Issue[] }[];
  notExported: string[];
  openQuestions: { scope: string; topic: string; body: string }[];
};

const KIND_TITLE: Record<IssueKind, string> = {
  color: "Colors not bound to variables",
  spacing: "Spacing not bound to variables",
  radius: "Corner radius not bound to variables",
  stroke: "Stroke widths not bound to variables",
  "text-style": "Text without a text style",
  plugin: "Export warnings",
};

export function renderReport(report: Report, title = "Figma file review"): string {
  const lines = [`# ${title}`, ""];
  const total = report.components.reduce((n, c) => n + c.issues.length, 0);
  lines.push(
    "Things to fix in the Figma file so the code can follow the design exactly. Hard-coded values end up as guesses in code; binding them to variables (or text styles) keeps Figma and code in sync.",
    "",
    `- ${total} finding(s) across ${report.components.filter((c) => c.issues.length).length} of ${report.components.length} exported component(s)`,
    `- ${report.notExported.length} planned component(s) not exported yet`,
    `- ${report.openQuestions.length} open design question(s)`,
  );

  if (report.openQuestions.length) {
    lines.push("", "## Open questions");
    for (const q of report.openQuestions) {
      const question = q.body.match(/\*\*Question:\*\*\s*(.+)/)?.[1] ?? "";
      lines.push(`- **${q.scope}: ${q.topic}**${question ? ` — ${question}` : ""}`);
    }
  }

  for (const component of report.components.filter((c) => c.issues.length)) {
    lines.push("", `## ${component.name}`);
    if (component.url) lines.push(`[Open in Figma](${component.url})`);
    const kinds = [...new Set(component.issues.map((i) => i.kind))];
    for (const kind of kinds) {
      lines.push("", `**${KIND_TITLE[kind]}**`);
      for (const issue of component.issues.filter((i) => i.kind === kind)) {
        const where = issue.layer ? `\`${issue.layer}\`: ` : "";
        const scope = issue.variants.length === 0 ? "" : issue.variants.length === component.total ? " (all variants)" : ` (${issue.variants.length === 1 ? issue.variants[0] : `${issue.variants.length} variants`})`;
        lines.push(`- ${where}${issue.message}${scope}`);
      }
    }
  }

  if (report.notExported.length) {
    lines.push("", "## Not exported yet", "", "Select each component set → Plugins → Development → Design Tokens Export (DTCG) → Export component:", ...report.notExported.map((n) => `- ${n}`));
  }
  if (report.components.length === 0) lines.push("", "No component exports yet (design/components/*.figma.json).");
  else if (total === 0 && !report.notExported.length && !report.openQuestions.length) lines.push("", "Nothing to fix. Every exported value is bound to a variable or style.");
  return `${lines.join("\n")}\n`;
}

export async function buildReport(root = ROOT): Promise<Report> {
  const dir = join(root, "design/components");
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".figma.json")).sort();
  const components: Report["components"] = [];
  for (const file of files) {
    const spec = JSON.parse(await readFile(join(dir, file), "utf8")) as ComponentSpec;
    components.push({
      name: spec.name ?? file.replace(".figma.json", ""),
      url: spec.url,
      total: spec.sets.reduce((n, s) => n + s.variants.length, 0),
      issues: specIssues(spec),
    });
  }
  const map = await loadComponentMap(root);
  const exported = new Set(files.map((f) => f.replace(".figma.json", "")));
  const notExported = map.entries.map((e) => e.name).filter((n) => !exported.has(n));
  const openQuestions = (await readDecisions(root)).filter((d) => d.open).map(({ scope, topic, body }) => ({ scope, topic, body }));
  return { components, notExported, openQuestions };
}

async function main() {
  const args = process.argv.slice(2);
  const report = await buildReport();
  if (args.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as { designSystem?: { client?: string | null } };
  const markdown = renderReport(report, `${pkg.designSystem?.client ?? "Design system"}: Figma file review`);
  const outIndex = args.indexOf("--out");
  if (outIndex >= 0) {
    const out = args[outIndex + 1];
    if (!out) throw new Error("--out needs a file path");
    await writeFile(join(ROOT, out), markdown);
    console.log(`✓ Wrote ${out}`);
  } else {
    console.log(markdown);
  }
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
