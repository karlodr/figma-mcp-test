/**
 * pnpm ds:status              → where this copy is in the client workflow, and the next step
 * pnpm ds:status --json       → the same, for the agent (/start, /guide)
 * pnpm ds:status --markdown   → component inventory table (for /handoff)
 *
 * Read-only and fast: it never runs the full check suite or a build.
 * Stages, in order (the first one that isn't done is the current one):
 *   setup → tokens → register → fonts → plan → build → update → fix → visual → done
 */
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { fontNeeds, fontReports, fontSlug } from "../tokens/fonts.js";
import { loadConfig, loadTokens } from "../tokens/build.js";
import { currentFingerprint, readBuilt, specState, type SpecState } from "./built.js";
import { clientInfo, componentStatus, type ComponentStatus } from "./components.js";
import { readDecisions } from "./decisions.js";

const ROOT = join(import.meta.dirname, "../..");

export type Stage = "setup" | "tokens" | "register" | "fonts" | "plan" | "build" | "update" | "fix" | "visual" | "done";

export const STAGES: Stage[] = ["setup", "tokens", "register", "fonts", "plan", "build", "update", "fix", "visual", "done"];

export type VisualState = "none" | "unmapped" | "pass" | "fail";

export type ComponentFacts = ComponentStatus & {
  /** design/components/<Name>.figma.png exists. */
  png: boolean;
  /** Result of the last pnpm ds:visual run (.cache/visual/<Name>/report.json). */
  visual: VisualState;
  /** Built component vs its Figma spec export (design/built.json). "none" when not built or no spec. */
  specState: SpecState | "none";
};

export type FontFacts = { family: string; files: boolean; missingWeights: string[] };

export type ProjectFacts = {
  client: string | null;
  figmaFile: string | null;
  templateCommit: string | null;
  tokenFiles: string[];
  /** Collections found in tokens/*.tokens.json that tokens.config.json doesn't register. */
  unregistered: string[];
  /** Token loading failed (broken reference, invalid JSON…). */
  tokensError: string | null;
  fonts: FontFacts[];
  manifest: boolean;
  manifestErrors: string[];
  components: ComponentFacts[];
  /** Unanswered questions in design/decisions.md. */
  openQuestions: string[];
  /** Old token paths kept as aliases (tokens.config.json "deprecated"). */
  deprecated: string[];
};

/** Who acts next: the agent runs a command or skill, or the user does something (usually in Figma). */
export type NextStep = {
  stage: Stage;
  title: string;
  why: string;
  /** A skill or command the agent can run. */
  run?: string;
  /** What the user has to do themselves first (Figma export, a decision…). */
  user?: string;
};

export type Status = {
  stage: Stage;
  /** Stage number from 1, for "step 3 of 9". */
  step: number;
  next: NextStep;
  notes: string[];
  progress: { planned: number; built: number; specs: number; visualPass: number };
};

const list = (names: string[], max = 5) =>
  names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} and ${names.length - max} more`;

/** Pure: decides the current stage and the single next step. */
export function decide(facts: ProjectFacts): Status {
  const planned = facts.components.filter((c) => c.inManifest);
  const built = facts.components.filter((c) => c.built);
  const progress = {
    planned: planned.length,
    built: planned.filter((c) => c.built).length,
    specs: planned.filter((c) => c.spec).length,
    visualPass: built.filter((c) => c.visual === "pass").length,
  };

  const notes: string[] = [];
  if (facts.client && !facts.templateCommit) {
    notes.push("The template version isn't recorded yet. Run `pnpm template:update --apply` once, then commit (lets /update-template merge precisely).");
  }
  if (facts.client && !facts.figmaFile) notes.push("No Figma file is set. Re-run /setup-client with the Figma file URL.");
  if (facts.deprecated.length) notes.push(`${facts.deprecated.length} deprecated token alias(es) in tokens.config.json. Once pnpm ds:audit shows no deprecated-token warnings, remove them.`);
  if (facts.openQuestions.length) notes.push(`${facts.openQuestions.length} open design question(s) in design/decisions.md: ${list(facts.openQuestions, 3)}.`);
  const unrecorded = built.filter((c) => c.specState === "unrecorded").map((c) => c.name);
  if (unrecorded.length) notes.push(`Not recorded as matching their Figma spec: ${list(unrecorded)}. Once they're checked, run \`pnpm ds:built ${unrecorded.join(" ")}\` so later Figma changes are noticed.`);
  const unplanned = built.filter((c) => !c.inManifest).map((c) => c.name);
  if (unplanned.length) notes.push(`Built but not in design-system.components: ${list(unplanned)}.`);

  const result = (next: NextStep): Status => ({ stage: next.stage, step: STAGES.indexOf(next.stage) + 1, next, notes, progress });

  if (!facts.client) {
    return result({
      stage: "setup",
      title: "Set up this copy for a client",
      why: "package.json has no client yet, so this is still the bare template.",
      run: '/setup-client "<Client name>" <figma file url>',
      user: "Tell me the client name and paste a link to their Figma design-system file.",
    });
  }

  if (facts.tokenFiles.length === 0) {
    return result({
      stage: "tokens",
      title: "Export the design tokens from Figma",
      why: "tokens/ has no *.tokens.json yet, so there are no colors, spacing or type utilities.",
      user:
        "In the Figma desktop app, open the client's file → Plugins → Development → Design Tokens Export (DTCG) → Export variables → Download all. (First time on this machine: install the plugin from figma-plugin/manifest.json, see /figma-handoff.)",
      run: "/figma-handoff (picks the files up from ~/Downloads), then /sync-tokens",
    });
  }

  if (facts.tokensError || facts.unregistered.length) {
    return result({
      stage: "register",
      title: "Finish the token sync",
      why: facts.tokensError
        ? `The tokens don't load: ${facts.tokensError}`
        : `tokens.config.json doesn't register: ${list(facts.unregistered)}.`,
      run: "/sync-tokens",
    });
  }

  const noFiles = facts.fonts.filter((f) => !f.files).map((f) => f.family);
  const partial = facts.fonts.filter((f) => f.files && f.missingWeights.length).map((f) => `${f.family} (${f.missingWeights.join(", ")})`);
  if (noFiles.length || partial.length) {
    return result({
      stage: "fonts",
      title: "Add the font files",
      why: [noFiles.length ? `No files for ${list(noFiles)}` : "", partial.length ? `Missing weights: ${list(partial)}` : ""]
        .filter(Boolean)
        .join(". ") + ".",
      user:
        "Say whether these are Google Fonts (I can download them) or licensed fonts (put the .woff2 files in " +
        noFiles.concat(facts.fonts.filter((f) => f.files && f.missingWeights.length).map((f) => f.family)).map((f) => `public/fonts/${fontSlug(f)}/`).join(", ") +
        ").",
      run: "pnpm fonts:sync --google (only after you say yes) or pnpm fonts:sync",
    });
  }

  if (facts.manifestErrors.length) {
    return result({
      stage: "plan",
      title: "Fix design-system.components",
      why: facts.manifestErrors.slice(0, 3).join(" "),
      user: "Check the listed lines. Each block needs component_name and a Figma \"Copy link to selection\" URL from the client's file.",
    });
  }

  if (planned.length === 0) {
    return result({
      stage: "plan",
      title: "List the components to build",
      why: "design-system.components is empty.",
      user:
        "In Figma, right-click each component set → Copy link to selection, and paste the links here with a name for each (e.g. Button, Checkbox). I'll write design-system.components.",
    });
  }

  const todo = planned.filter((c) => !c.built);
  const ready = todo.filter((c) => c.spec);
  if (ready.length) {
    return result({
      stage: "build",
      title: ready.length === 1 ? `Build ${ready[0]!.name}` : `Build ${ready.length} components`,
      why: `${list(ready.map((c) => c.name))} ${ready.length === 1 ? "has" : "have"} a Figma spec export and no code yet.`,
      run: ready.length === 1 ? `/component ${ready[0]!.name}` : `/build-all (or /component ${ready[0]!.name} for one)`,
    });
  }
  if (todo.length) {
    return result({
      stage: "build",
      title: "Export the component specs from Figma",
      why: `${list(todo.map((c) => c.name))} ${todo.length === 1 ? "is" : "are"} planned but ${todo.length === 1 ? "has" : "have"} no spec export.`,
      user:
        "For each one in Figma: select the component set → Plugins → Development → Design Tokens Export (DTCG) → Export component → Download both files (.figma.json and .figma.png).",
      run: "/figma-handoff (moves them into design/components/), then /component <Name>",
    });
  }

  const changed = built.filter((c) => c.specState === "changed");
  if (changed.length) {
    return result({
      stage: "update",
      title: changed.length === 1 ? `Update ${changed[0]!.name} to the new Figma design` : `Update ${changed.length} components to the new Figma design`,
      why: `The Figma spec export of ${list(changed.map((c) => c.name))} changed since ${changed.length === 1 ? "it was" : "they were"} built. git diff design/components/${changed[0]!.name}.figma.json shows what changed.`,
      run: `/component ${changed[0]!.name} (update)`,
    });
  }

  const broken = built.filter((c) => c.auditErrors > 0);
  if (broken.length) {
    return result({
      stage: "fix",
      title: "Fix audit errors",
      why: `${list(broken.map((c) => `${c.name} (${c.auditErrors})`))} fail ds:audit.`,
      run: "/audit",
    });
  }

  const unchecked = built.filter((c) => c.png && c.visual !== "pass");
  if (unchecked.length) {
    const failing = unchecked.filter((c) => c.visual === "fail").map((c) => c.name);
    return result({
      stage: "visual",
      title: "Compare components with Figma",
      why: failing.length
        ? `${list(failing)} differ from the Figma image.`
        : `${list(unchecked.map((c) => c.name))} ${unchecked.length === 1 ? "hasn't" : "haven't"} been compared with Figma yet.`,
      run: `pnpm ds:visual ${unchecked[0]!.name}${unchecked[0]!.visual === "unmapped" ? " --init (first time), then pnpm ds:visual " + unchecked[0]!.name : ""}`,
    });
  }

  return result({
    stage: "done",
    title: "Everything planned is built",
    why: `${progress.built} of ${progress.planned} components built and checked.`,
    run: "/handoff (demo build + summary for the client), or plan more components",
  });
}

// --- gathering facts (filesystem) ---------------------------------------------------

const exists = (path: string) => access(path).then(() => true, () => false);

async function visualState(name: string): Promise<VisualState> {
  if (!(await exists(join(ROOT, "design/components", `${name}.visual.json`)))) return "unmapped";
  const report = await readFile(join(ROOT, ".cache/visual", name, "report.json"), "utf8").catch(() => null);
  if (!report) return "none";
  const { results = [] } = JSON.parse(report) as { results?: { status: string }[] };
  return results.length > 0 && results.every((r) => r.status === "pass" || r.status === "skipped") ? "pass" : "fail";
}

export async function gatherFacts(): Promise<ProjectFacts> {
  const client = await clientInfo();
  const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as { template?: { commit?: string | null } };

  const tokensDir = join(ROOT, "tokens");
  const tokenFiles = (await readdir(tokensDir)).filter((f) => f.endsWith(".tokens.json")).sort();
  const config = await loadConfig(tokensDir);
  const registered = new Set(Object.keys(config.collections ?? {}));
  const unregistered: string[] = [];
  let tokensError: string | null = null;
  for (const file of tokenFiles) {
    try {
      const json = JSON.parse(await readFile(join(tokensDir, file), "utf8")) as Record<string, unknown>;
      for (const key of Object.keys(json).filter((k) => !k.startsWith("$"))) if (!registered.has(key)) unregistered.push(key);
    } catch (error) {
      tokensError = `${file}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  let fonts: FontFacts[] = [];
  if (tokenFiles.length && !tokensError) {
    try {
      const reports = await fontReports(fontNeeds(await loadTokens(config, tokensDir)));
      fonts = reports.map((r) => ({ family: r.family, files: r.faces.length > 0, missingWeights: r.missingWeights }));
    } catch (error) {
      tokensError = error instanceof Error ? error.message.split("\n")[0] ?? "" : String(error);
    }
  }

  let components: ComponentFacts[] = [];
  let manifest = false;
  let manifestErrors: string[] = [];
  const status = await componentStatus();
  const record = await readBuilt();
  manifest = status.manifest;
  manifestErrors = status.errors;
  components = await Promise.all(
    status.components.map(async (c) => ({
      ...c,
      png: await exists(join(ROOT, "design/components", `${c.name}.figma.png`)),
      visual: c.built ? await visualState(c.name) : "none",
      specState: await (async () => {
        if (!c.built || !c.spec) return "none" as const;
        const fingerprint = await currentFingerprint(c.name);
        return fingerprint ? specState(record, c.name, fingerprint) : ("none" as const);
      })(),
    })),
  );

  return {
    client: client.client,
    figmaFile: client.figmaFile,
    templateCommit: pkg.template?.commit ?? null,
    tokenFiles,
    unregistered,
    tokensError,
    fonts,
    manifest,
    manifestErrors,
    components,
    deprecated: Object.keys(config.deprecated ?? {}),
    openQuestions: (await readDecisions()).filter((d) => d.open).map((d) => `${d.scope}: ${d.topic}`),
  };
}

// --- output -------------------------------------------------------------------------

export function formatStatus(facts: ProjectFacts, status: Status): string {
  const { next, progress } = status;
  const lines = [
    `${facts.client ?? "Design System Starter (not set up)"}${facts.figmaFile ? `  ${facts.figmaFile}` : ""}`,
    "",
    `Stage ${status.step} of ${STAGES.length}: ${status.stage}`,
    `  tokens      ${facts.tokenFiles.length ? `${facts.tokenFiles.length} file(s)` : "none"}`,
    `  fonts       ${facts.fonts.length ? facts.fonts.map((f) => `${f.family} ${f.files && !f.missingWeights.length ? "✓" : "!"}`).join(", ") : "-"}`,
    `  components  ${progress.built}/${progress.planned} built, ${progress.specs} spec export(s), ${progress.visualPass} matching Figma`,
    "",
    `Next: ${next.title}`,
    `  why   ${next.why}`,
  ];
  if (next.user) lines.push(`  you   ${next.user}`);
  if (next.run) lines.push(`  run   ${next.run}`);
  if (status.notes.length) lines.push("", ...status.notes.map((n) => `Note: ${n}`));
  return lines.join("\n");
}

export function inventoryMarkdown(facts: ProjectFacts): string {
  const rows = facts.components.map((c) => {
    const state = c.built ? (c.auditErrors ? `built, ${c.auditErrors} audit error(s)` : "built") : "to do";
    const visual = { none: "not run", unmapped: "no mapping", pass: "matches", fail: "differs" }[c.visual];
    const figma = c.figmaUrl ? `[link](${c.figmaUrl})` : "";
    return `| ${c.name} | ${state} | ${c.spec ? "yes" : "no"} | ${c.built && c.png ? visual : "-"} | ${figma} |`;
  });
  return [
    `| Component | Status | Figma spec | Visual check | Figma |`,
    `|---|---|---|---|---|`,
    ...(rows.length ? rows : ["| (none planned) | | | | |"]),
  ].join("\n");
}

async function main() {
  const facts = await gatherFacts();
  const status = decide(facts);
  if (process.argv.includes("--json")) console.log(JSON.stringify({ ...status, facts }, null, 2));
  else if (process.argv.includes("--markdown")) console.log(inventoryMarkdown(facts));
  else console.log(formatStatus(facts, status));
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
