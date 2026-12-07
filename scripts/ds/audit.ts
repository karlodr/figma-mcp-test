/**
 * pnpm ds:audit [Name|path …] [--json]
 *
 * Deterministic checks for src/components/<Name>/:
 *   - required files exist and the component is exported from the barrel
 *   - every class in cva()/cn()/className is a real Tailwind utility for OUR tokens
 *   - no raw hex colors, no default-palette colors (bg-red-500), arbitrary values flagged
 *   - every test file runs an axe check (expectNoA11yViolations)
 *   - no inline style, no props that shadow native HTML attributes
 */
import { access, readdir, readFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { __unstable__loadDesignSystem } from "@tailwindcss/node";
import ts from "typescript";

export const ROOT = join(import.meta.dirname, "../..");
const COMPONENTS_DIR = join(ROOT, "src/components");

/** Documentation-only components: not exported from the barrel, free to use inline styles. */
export const DOCS_ONLY = new Set(["DesignTokens"]);

const CLASS_CALLEES = new Set(["cva", "cn", "clsx", "twMerge", "cx"]);
const MARKER_CLASSES = /^(group|peer)(\/[\w-]+)?$/;
const NATIVE_ATTRIBUTES = new Set(["type", "name", "value", "size", "color", "disabled", "form", "content", "title"]);
const DEFAULT_PALETTE =
  /^(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|divide|placeholder|from|via|to|shadow|inset-shadow|accent|caret|decoration)-((?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)|white|black)(?:\/\d+)?$/;

export type Severity = "error" | "warning";

export type Finding = {
  component: string;
  file: string;
  line?: number;
  severity: Severity;
  rule: string;
  message: string;
};

type ClassUse = { value: string; line: number };

type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>;
export type TokenSystem = {
  ds: DesignSystem;
  colors: Set<string>;
  /** Deprecated CSS variable → the one to use (from tokens.config.json "deprecated"). */
  deprecated?: Map<string, string>;
};

/** `--old: var(--new); /* deprecated: use --new *\/` lines in tokens.css. */
export function deprecatedVars(tokensCss: string): Map<string, string> {
  return new Map(
    [...tokensCss.matchAll(/^\s*(--[\w-]+):[^;]*;\s*\/\*\s*deprecated: use (--[\w-]+)\s*\*\//gm)].map((m) => [m[1] ?? "", m[2] ?? ""]),
  );
}

/** "bg-background-brand-primary" with --background-brand-primary → --background-brand-default: "bg-background-brand-default". */
export function replacementClass(candidate: string, oldVar: string, newVar: string): string | undefined {
  const a = oldVar.slice(2).split("-");
  const b = newVar.slice(2).split("-");
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) common++;
  // Shortest tail of the old name that appears in the class, swapped for the same tail of the new name.
  for (let start = Math.min(common, a.length - 1); start >= 0; start--) {
    const oldTail = a.slice(start).join("-");
    if (candidate.endsWith(oldTail)) return candidate.slice(0, -oldTail.length) + b.slice(start).join("-");
  }
  return undefined;
}

let designSystemPromise: Promise<TokenSystem> | null = null;

/** Tailwind loaded with a given tokens.css instead of the app's (tests use fixture tokens). */
export async function designSystemFromTokens(tokensCss: string): Promise<TokenSystem> {
  const ds = await __unstable__loadDesignSystem(`@import "tailwindcss";\n${tokensCss}`, { base: ROOT });
  return { ds, colors: tokenColors(tokensCss), deprecated: deprecatedVars(tokensCss) };
}

function tokenColors(tokensCss: string): Set<string> {
  return new Set([...tokensCss.matchAll(/^\s*--color-([\w-]+):/gm)].map((m) => m[1] ?? ""));
}

/** Loads Tailwind with the app's real CSS (tokens included). Cached per process. */
export function loadDesignSystem() {
  designSystemPromise ??= (async () => {
    const appDir = join(ROOT, "src/app");
    const css = await readFile(join(appDir, "globals.css"), "utf8");
    const ds = await __unstable__loadDesignSystem(css, { base: appDir });
    const tokens = await readFile(join(ROOT, "src/styles/tokens.css"), "utf8");
    return { ds, colors: tokenColors(tokens), deprecated: deprecatedVars(tokens) };
  })();
  return designSystemPromise;
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function propertyName(node: ts.PropertyAssignment): string | undefined {
  const name = node.name;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return undefined;
}

/** Collects string literals that hold class names: cva()/cn() arguments and className attributes. */
export function extractClassUses(code: string, fileName = "component.tsx"): ClassUse[] {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const uses: ClassUse[] = [];

  const collect = (node: ts.Node, inCompound = false): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      uses.push({ value: node.text, line: lineOf(source, node) });
      return;
    }
    if (ts.isPropertyAssignment(node)) {
      const name = propertyName(node);
      if (name === "defaultVariants") return; // variant names, not classes
      if (inCompound && name !== "class" && name !== "className") return;
      collect(node.initializer, inCompound);
      return;
    }
    if (ts.isConditionalExpression(node)) {
      // cond ? "a" : "b" → skip the condition (may compare variant names)
      collect(node.whenTrue, inCompound);
      collect(node.whenFalse, inCompound);
      return;
    }
    if (ts.isBinaryExpression(node)) {
      // flag && "class" → only the right side is a class
      if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        collect(node.right, inCompound);
        return;
      }
      if (
        node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
      ) {
        return;
      }
    }
    if (ts.isTemplateExpression(node)) {
      uses.push({ value: node.head.text, line: lineOf(source, node) });
      for (const span of node.templateSpans) uses.push({ value: span.literal.text, line: lineOf(source, span) });
      return;
    }
    if (ts.isCallExpression(node) && !isClassCall(node)) return; // e.g. resolveShape(type)
    ts.forEachChild(node, (child) => {
      const compound =
        inCompound ||
        (ts.isPropertyAssignment(node) && propertyName(node) === "compoundVariants");
      collect(child, compound);
    });
  };

  const isClassCall = (node: ts.CallExpression) =>
    ts.isIdentifier(node.expression) && CLASS_CALLEES.has(node.expression.text);

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isClassCall(node)) {
      for (const arg of node.arguments) {
        if (ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (!ts.isPropertyAssignment(prop)) continue;
            const name = propertyName(prop);
            if (name === "defaultVariants") continue;
            collect(prop.initializer, name === "compoundVariants");
          }
        } else {
          collect(arg);
        }
      }
      return;
    }
    if (ts.isJsxAttribute(node) && node.name.getText(source) === "className" && node.initializer) {
      if (ts.isStringLiteral(node.initializer)) {
        uses.push({ value: node.initializer.text, line: lineOf(source, node) });
      } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
        const expr = node.initializer.expression;
        // className={cn(...)} → handled like any class call; otherwise literals/conditionals.
        if (ts.isCallExpression(expr) && isClassCall(expr)) visit(expr);
        else collect(expr);
      }
      return;
    }
    ts.forEachChild(node, visit);
  };

  visit(source);
  return uses;
}

function baseUtility(candidate: string): string {
  const parts = candidate.split(":");
  return (parts.at(-1) ?? candidate).replace(/^!/, "").replace(/!$/, "").replace(/^-/, "");
}

export async function auditClasses(
  component: string,
  file: string,
  code: string,
  system?: TokenSystem,
): Promise<Finding[]> {
  const { ds, colors, deprecated } = system ?? (await loadDesignSystem());
  const findings: Finding[] = [];
  const uses = extractClassUses(code, file);
  const seen = new Map<string, number>();

  for (const use of uses) {
    for (const candidate of use.value.split(/\s+/).filter(Boolean)) {
      if (!seen.has(candidate)) seen.set(candidate, use.line);
    }
  }

  const candidates = [...seen.keys()];
  const css = ds.candidatesToCss(candidates);

  candidates.forEach((candidate, index) => {
    const line = seen.get(candidate);
    const add = (severity: Severity, rule: string, message: string) =>
      findings.push({ component, file, line, severity, rule, message });
    const utility = baseUtility(candidate);

    if (/#[0-9a-f]{3,8}\b/i.test(candidate)) {
      add("error", "no-raw-color", `"${candidate}" uses a raw hex color. Use a color token.`);
      return;
    }
    if (!css[index] && !MARKER_CLASSES.test(candidate)) {
      add("error", "unknown-class", `"${candidate}" is not a Tailwind utility for this design system.`);
      return;
    }
    const palette = utility.match(DEFAULT_PALETTE);
    if (palette && !colors.has(palette[1] ?? "")) {
      add("error", "default-palette", `"${candidate}" is a Tailwind default color, not a design token.`);
      return;
    }
    // Arbitrary values in the utility itself (w-[13px]); variants like
    // data-[state=open]: are fine, they are how Radix states are styled.
    for (const [oldVar, newVar] of deprecated ?? []) {
      if (!(css[index] ?? "").includes(`var(${oldVar})`) && !(css[index] ?? "").includes(`var(${oldVar}-`)) continue;
      const replacement = replacementClass(candidate, oldVar, newVar);
      add("warning", "deprecated-token", `"${candidate}" uses deprecated ${oldVar}. ${replacement ? `Use "${replacement}".` : `Use the utility for ${newVar}.`}`);
    }
    if (utility.includes("[")) {
      add("warning", "arbitrary-value", `"${candidate}" uses an arbitrary value. Prefer a token if one exists.`);
    }
  });

  return findings;
}

function auditSource(component: string, file: string, code: string): Finding[] {
  const findings: Finding[] = [];
  const lines = code.split("\n");
  lines.forEach((text, i) => {
    if (/\sstyle=\{\{/.test(text)) {
      findings.push({
        component, file, line: i + 1, severity: "warning", rule: "no-inline-style",
        message: "Inline style. Use token utilities instead.",
      });
    }
    const omit = text.match(/Omit<\s*[\w.]*HTMLAttributes<[^>]+>\s*,\s*([^>]+)>/);
    if (omit) {
      for (const name of [...(omit[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1] ?? "")) {
        if (NATIVE_ATTRIBUTES.has(name)) {
          findings.push({
            component, file, line: i + 1, severity: "warning", rule: "shadowed-native-attribute",
            message: `Prop "${name}" replaces the native HTML attribute. Rename it (e.g. "variant").`,
          });
        }
      }
    }
  });
  return findings;
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false);
}

export async function auditComponent(dir: string): Promise<Finding[]> {
  const name = basename(dir);
  const rel = (p: string) => relative(ROOT, p);
  const findings: Finding[] = [];
  const docsOnly = DOCS_ONLY.has(name);

  for (const suffix of [".component.tsx", ".stories.tsx", ".test.tsx"]) {
    const path = join(dir, `${name}${suffix}`);
    if (!(await exists(path))) {
      findings.push({ component: name, file: rel(path), severity: "error", rule: "required-file", message: `Missing ${name}${suffix}.` });
    }
  }
  if (!(await exists(join(dir, "index.ts")))) {
    findings.push({ component: name, file: rel(join(dir, "index.ts")), severity: "error", rule: "required-file", message: "Missing index.ts." });
  }

  if (!docsOnly) {
    const barrel = await readFile(join(COMPONENTS_DIR, "index.ts"), "utf8").catch(() => "");
    if (!new RegExp(`from ["']\\./${name}["']`).test(barrel)) {
      findings.push({
        component: name, file: "src/components/index.ts", severity: "error", rule: "barrel-export",
        message: `${name} is not exported from src/components/index.ts.`,
      });
    }
  }

  if (!docsOnly && !(await exists(join(dir, `${name}.mdx`)))) {
    findings.push({
      component: name, file: rel(join(dir, `${name}.mdx`)), severity: "warning", rule: "usage-docs",
      message: `No usage docs. Add ${name}.mdx (when to use, do and don't, accessibility) from the Figma description.`,
    });
  }

  const testFile = join(dir, `${name}.test.tsx`);
  if (!docsOnly && (await exists(testFile))) {
    const testCode = await readFile(testFile, "utf8");
    if (!testCode.includes("expectNoA11yViolations")) {
      findings.push({
        component: name, file: rel(testFile), severity: "warning", rule: "a11y-test",
        message: 'No axe check. Add a test that calls expectNoA11yViolations(container) from "@/test/a11y".',
      });
    }
  }

  const componentFile = join(dir, `${name}.component.tsx`);
  if (await exists(componentFile)) {
    const code = await readFile(componentFile, "utf8");
    findings.push(...(await auditClasses(name, rel(componentFile), code)));
    if (!docsOnly) findings.push(...auditSource(name, rel(componentFile), code));
  }
  return findings;
}

/** Resolves CLI args (component names or any path inside a component folder) to component dirs. */
export async function resolveTargets(args: string[]): Promise<string[]> {
  if (args.length === 0) {
    const entries = await readdir(COMPONENTS_DIR, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => join(COMPONENTS_DIR, e.name)).sort();
  }
  const dirs = new Set<string>();
  for (const arg of args) {
    const path = resolve(ROOT, arg);
    const insideComponents = path.startsWith(COMPONENTS_DIR + sep);
    if (insideComponents) {
      const [componentName] = relative(COMPONENTS_DIR, path).split(sep);
      if (componentName) dirs.add(join(COMPONENTS_DIR, componentName));
    } else if (/^[A-Z][A-Za-z0-9]*$/.test(arg)) {
      dirs.add(join(COMPONENTS_DIR, arg));
    }
  }
  const existing: string[] = [];
  for (const dir of dirs) if (await exists(dir)) existing.push(dir);
  return existing.sort();
}

export function formatFindings(findings: Finding[]): string {
  if (findings.length === 0) return "✓ ds:audit found no problems.";
  const lines: string[] = [];
  for (const component of [...new Set(findings.map((f) => f.component))]) {
    lines.push(`${component}`);
    for (const f of findings.filter((x) => x.component === component)) {
      const where = f.line ? `${f.file}:${f.line}` : f.file;
      lines.push(`  ${f.severity === "error" ? "✗" : "!"} [${f.rule}] ${f.message} (${where})`);
    }
  }
  const errors = findings.filter((f) => f.severity === "error").length;
  lines.push("", `${errors} error(s), ${findings.length - errors} warning(s)`);
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const targets = await resolveTargets(args.filter((a) => !a.startsWith("--")));
  const findings = (await Promise.all(targets.map(auditComponent))).flat();

  console.log(json ? JSON.stringify(findings, null, 2) : formatFindings(findings));
  if (findings.some((f) => f.severity === "error")) process.exit(1);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

