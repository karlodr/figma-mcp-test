import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as p from "@clack/prompts";
import dotenv from "dotenv";
import {
  FigmaApiError,
  formatFigmaApiError,
  getFile,
  getLocalVariables,
  isRestTokenAuthError,
  isVariablesApiError,
  parseFigmaUrl,
  validateFigmaToken,
} from "./figma/client.js";
import {
  buildCatalog,
  buildManualCatalog,
  findByName,
  groupByTier,
  type CatalogEntry,
  type ComponentTier,
} from "./figma/component-catalog.js";
import { getBuiltComponentNames } from "./figma/built-components.js";
import { runComponentViaMcp } from "./figma/run-component-mcp.js";
import {
  applyEnvLocalToProcess,
  getEffectiveToken,
  isPlaceholderToken,
  readEnvLocal,
  upsertEnvLocal,
} from "./figma/env-local.js";
import {
  generateTokensCss,
  mapFigmaVariablesToTokens,
  summarizeTokens,
} from "./figma/map-tokens.js";
import { syncTokensViaMcp } from "./figma/sync-tokens-mcp.js";
import {
  saveWizardState,
  tierLabel,
} from "./figma/wizard-state.js";
import { ensureDesignTokensShowcase } from "./scaffold-design-tokens-showcase.js";
import { ensureDefaultTokensCss, scaffoldProject } from "./scaffold.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

type AuthMode = "mcp" | "rest";
type AutomationMode = "guided" | "automated";

type WizardState = {
  figmaUrl: string;
  fileKey: string;
  fileName?: string;
  catalog: CatalogEntry[];
  authMode: AuthMode;
};

/** Fallback small components when REST discovery finds nothing */
const DEFAULT_SMALL_SUGGESTIONS = [
  "Button",
  "Badge",
  "Link",
  "Icon",
  "Checkbox",
  "Tag",
  "Avatar",
  "Divider",
  "Label",
  "Spinner",
];

const TIER_ORDER: ComponentTier[] = ["small", "medium", "large"];

async function resolveFigmaFile(): Promise<Pick<WizardState, "figmaUrl" | "fileKey">> {
  const existingKey = process.env.FIGMA_FILE_KEY?.trim();

  if (existingKey) {
    p.log.info(`Using Figma file from .env.local (${existingKey})`);
    return {
      figmaUrl: `https://www.figma.com/design/${existingKey}`,
      fileKey: existingKey,
    };
  }

  p.log.info("Paste your Figma design file URL — no personal access token needed.");

  const figmaUrl = await p.text({
    message: "Figma file URL",
    placeholder: "https://www.figma.com/design/ABC123/My-Design-System",
    validate(value) {
      if (!value) return "Figma URL is required";
      try {
        parseFigmaUrl(value);
      } catch (error) {
        return error instanceof Error ? error.message : "Invalid Figma URL";
      }
    },
  });

  if (p.isCancel(figmaUrl)) {
    p.cancel("Setup cancelled.");
    process.exit(0);
  }

  const { fileKey } = parseFigmaUrl(figmaUrl);
  await upsertEnvLocal(ROOT, { FIGMA_FILE_KEY: fileKey });
  process.env.FIGMA_FILE_KEY = fileKey;
  p.log.info("Saved FIGMA_FILE_KEY to .env.local");

  return { figmaUrl, fileKey };
}

async function resolveAuthMode(): Promise<AuthMode> {
  const existing = getEffectiveToken();
  if (existing) {
    const spinner = p.spinner();
    spinner.start("Checking Figma REST API token");

    const valid = await validateFigmaToken(existing);
    spinner.stop(
      valid
        ? "Figma REST API token valid (optional — used for auto component discovery)"
        : "Figma REST API token expired or invalid — using MCP only",
    );

    if (valid) {
      return "rest";
    }

    p.log.info(
      "Update FIGMA_ACCESS_TOKEN at https://www.figma.com/settings → Security, or remove it from .env.local",
    );
    delete process.env.FIGMA_ACCESS_TOKEN;
    return "mcp";
  }

  if (isPlaceholderToken(process.env.FIGMA_ACCESS_TOKEN)) {
    delete process.env.FIGMA_ACCESS_TOKEN;
  }

  const choice = await p.select({
    message: "How should we connect to Figma?",
    options: [
      {
        value: "mcp" as const,
        label: "Figma MCP only (recommended — no token needed)",
      },
      {
        value: "rest" as const,
        label: "Add personal access token (auto-discovers components in your file)",
      },
    ],
    initialValue: "mcp",
  });

  if (p.isCancel(choice)) {
    p.cancel("Setup cancelled.");
    process.exit(0);
  }

  if (choice === "rest") {
    await promptRestToken();
    return "rest";
  }

  return "mcp";
}

async function promptRestToken(): Promise<void> {
  const token = await p.password({
    message: "Figma personal access token (file_content:read + file_metadata:read)",
    validate(value) {
      if (!value?.startsWith("figd_")) {
        return "Expected a token starting with figd_";
      }
      if (isPlaceholderToken(value)) {
        return "That looks like a placeholder — paste your real token from Figma Settings → Security";
      }
    },
  });

  if (p.isCancel(token)) {
    p.cancel("Setup cancelled.");
    process.exit(0);
  }

  process.env.FIGMA_ACCESS_TOKEN = token;
  await upsertEnvLocal(ROOT, { FIGMA_ACCESS_TOKEN: token });
  p.log.info("Saved FIGMA_ACCESS_TOKEN to .env.local");
}

async function stepScaffold(): Promise<void> {
  const spinner = p.spinner();
  spinner.start("Step 1/4 — Creating directory structure");

  const result = await scaffoldProject(ROOT);
  const tokens = await ensureDefaultTokensCss(ROOT);

  spinner.stop("Step 1/4 — Directory structure ready");

  if (result.created.length > 0) {
    p.log.success(`Created: ${result.created.join(", ")}`);
  }
  if (result.skipped.length > 0) {
    p.log.info(`Skipped (already exist): ${result.skipped.join(", ")}`);
  }
  if (tokens.created) {
    p.log.info("Wrote starter src/styles/tokens.css (replaced when tokens sync in Step 2)");
  }
}

async function stepDesignTokensShowcase(): Promise<void> {
  const result = await ensureDesignTokensShowcase(ROOT);

  if (result.created.length > 0) {
    p.log.success("Design tokens Storybook showcase ready");
    p.log.info(`Created: ${result.created.join(", ")}`);
    p.log.info("View in Storybook: Foundations → Variables");
  } else if (result.skipped.length > 0) {
    p.log.info("Design tokens showcase already exists — skipped");
  }
}

async function stepPrepareTokens(state: WizardState): Promise<boolean> {
  const spinner = p.spinner();
  spinner.start("Step 2/4 — Syncing design tokens (Figma variables → code)");

  await ensureDefaultTokensCss(ROOT);

  if (state.authMode === "rest") {
    try {
      const response = await getLocalVariables(state.fileKey);
      const tokens = mapFigmaVariablesToTokens(response);
      const css = generateTokensCss(tokens);
      const outputPath = join(ROOT, "src/styles/tokens.css");

      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, css, "utf8");

      spinner.stop("Step 2/4 — Design tokens synced via REST API");
      p.log.success(`Wrote src/styles/tokens.css (${tokens.length} variables)`);
      p.log.info(summarizeTokens(tokens));
      await stepDesignTokensShowcase();
      return true;
    } catch (error) {
      if (!isVariablesApiError(error) && !(error instanceof FigmaApiError)) {
        spinner.stop("Step 2/4 — Failed to sync tokens");
        throw error;
      }

      if (isRestTokenAuthError(error)) {
        state.authMode = "mcp";
        p.log.warn("Figma REST token expired or invalid — syncing via Figma MCP instead");
      } else if (isVariablesApiError(error)) {
        p.log.warn("Variables API requires Enterprise — syncing via Figma MCP instead");
      } else {
        p.log.warn("REST token sync failed — syncing via Figma MCP instead");
      }
    }
  }

  spinner.message("Step 2/4 — Syncing design tokens via Figma MCP (Cursor Agent)...");

  const result = await syncTokensViaMcp({
    root: ROOT,
    figmaUrl: state.figmaUrl,
    fileKey: state.fileKey,
    fileName: state.fileName,
  });

  if (result.success) {
    spinner.stop("Step 2/4 — Design tokens synced via Figma MCP");
    p.log.success(result.message);
    await stepDesignTokensShowcase();
    return true;
  }

  spinner.stop("Step 2/4 — Automated token sync failed");
  p.log.error(result.message);
  p.log.info(
    "Ensure CURSOR_API_KEY is in .env.local and Figma MCP is connected in Cursor Settings → Tools & MCP",
  );
  return false;
}

async function stepDiscoverComponents(state: WizardState): Promise<void> {
  const spinner = p.spinner();
  spinner.start("Step 3/4 — Scanning Figma file for components");

  if (state.authMode === "rest") {
    try {
      const file = await getFile(state.fileKey);
      state.fileName = file.name;
      state.catalog = buildCatalog(file.components, file.componentSets);

      spinner.stop("Step 3/4 — Components scanned");

      logCatalogSummary(state);
      return;
    } catch (error) {
      spinner.stop("Step 3/4 — REST discovery unavailable");

      if (isRestTokenAuthError(error)) {
        state.authMode = "mcp";
        p.log.warn("Figma REST token expired or invalid — using suggested small components");
        p.log.info(formatFigmaApiError(error));
      } else {
        p.log.warn("Could not list components via REST API — using suggested small components");
        p.log.info(formatFigmaApiError(error));
      }
    }
  } else {
    spinner.stop("Step 3/4 — Using suggested small components (add REST token for auto-discovery)");
  }

  state.catalog = buildManualCatalog(DEFAULT_SMALL_SUGGESTIONS);
  p.log.info(
    "No published components found — suggesting common small components (Button, Badge, Link…)",
  );
  logCatalogSummary(state);
}

function logCatalogSummary(state: WizardState): void {
  const grouped = groupByTier(state.catalog);

  if (state.fileName) {
    p.log.info(`File: ${state.fileName}`);
  }
  p.log.info(
    `Catalog: ${state.catalog.length} components — Small: ${grouped.small.length}, Medium: ${grouped.medium.length}, Large: ${grouped.large.length}`,
  );

  if (grouped.small.length > 0) {
    p.log.info(
      `Small (build first): ${grouped.small.map((c) => c.name).join(", ")}`,
    );
  }
}

function sortByTier(catalog: CatalogEntry[]): CatalogEntry[] {
  const tierOrder = { small: 0, medium: 1, large: 2 };
  return [...catalog].sort(
    (a, b) =>
      tierOrder[a.tier] - tierOrder[b.tier] || a.name.localeCompare(b.name),
  );
}

function pickActiveTier(
  grouped: Record<ComponentTier, CatalogEntry[]>,
): ComponentTier {
  for (const tier of TIER_ORDER) {
    if (grouped[tier].length > 0) return tier;
  }
  return "small";
}

function showProgress(catalog: CatalogEntry[], built: Set<string>): void {
  const total = catalog.length;
  const done = catalog.filter((c) => built.has(c.name)).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const filled = Math.floor(pct / 10);
  const bar = "█".repeat(filled) + "░".repeat(10 - filled);

  const grouped = groupByTier(catalog);
  const tierCounts = TIER_ORDER.map((tier) => {
    const tierTotal = grouped[tier].length;
    const tierDone = grouped[tier].filter((c) => built.has(c.name)).length;
    return `${tierLabel(tier).split(" ")[0]} ${tierDone}/${tierTotal}`;
  }).join(" · ");

  p.log.info(`Progress: [${bar}] ${done}/${total} (${pct}%) — ${tierCounts}`);
}

async function stepAutomationMode(): Promise<AutomationMode | null> {
  p.note(
    [
      "Guided (recommended): you pick components one at a time — small items like Button, Badge, and Link first.",
      "",
      "Fully automated: builds every discovered component without review.",
      "  • May miss edge-case variants or Figma-only states",
      "  • Uses more AI tokens with no checkpoint between components",
    ].join("\n"),
    "Component build mode",
  );

  const mode = await p.select({
    message: "How should components be built?",
    options: [
      {
        value: "guided" as const,
        label: "Guide me — I pick components (recommended)",
      },
      {
        value: "automated" as const,
        label: "Fully automated — build all discovered components",
      },
    ],
    initialValue: "guided",
  });

  if (p.isCancel(mode)) {
    p.cancel("Setup cancelled.");
    process.exit(0);
  }

  return mode as AutomationMode;
}

async function buildSingleComponent(
  state: WizardState,
  component: CatalogEntry,
): Promise<boolean> {
  const spinner = p.spinner();
  spinner.start(
    `Building ${component.name} (component + Storybook + unit tests) via Cursor Agent…`,
  );

  const result = await runComponentViaMcp({
    root: ROOT,
    component,
    figmaUrl: state.figmaUrl,
    fileName: state.fileName,
  });

  if (result.success) {
    spinner.stop(`${component.name} built`);
    p.log.success(result.message);
    return true;
  }

  spinner.stop(`${component.name} build failed`);
  p.log.error(result.message);
  p.log.info(
    `Fallback: paste .cache/figma/prompts/${component.name}.md into Cursor chat (Agent mode)`,
  );
  return false;
}

async function persistWizardState(
  state: WizardState,
  built: Set<string>,
): Promise<void> {
  await saveWizardState(ROOT, {
    figmaUrl: state.figmaUrl,
    fileKey: state.fileKey,
    fileName: state.fileName,
    catalog: state.catalog,
    selectedComponents: [...built],
    builtComponents: [...built],
    updatedAt: new Date().toISOString(),
  });
}

async function stepAutomatedBuild(state: WizardState): Promise<number> {
  const built = await getBuiltComponentNames(ROOT);
  const remaining = sortByTier(
    state.catalog.filter((c) => !built.has(c.name)),
  );

  if (remaining.length === 0) {
    p.log.info("All catalog components already exist on disk.");
    return 0;
  }

  const proceed = await p.confirm({
    message: `Build all ${remaining.length} remaining components automatically? This may take a long time and consume significant AI tokens.`,
    initialValue: false,
  });

  if (p.isCancel(proceed) || !proceed) {
    p.log.info("Skipped automated build.");
    return 0;
  }

  p.log.info(
    "Each build includes: React component, Storybook stories, and Vitest unit tests.",
  );

  let builtThisSession = 0;

  for (const component of remaining) {
    const ok = await buildSingleComponent(state, component);
    if (ok) builtThisSession++;
  }

  const builtNow = await getBuiltComponentNames(ROOT);
  await persistWizardState(state, builtNow);

  return builtThisSession;
}

async function stepGuidedBuildLoop(state: WizardState): Promise<number> {
  p.note(
    [
      "Start with small components — they compose into larger ones.",
      "",
      "Each build is a complete package:",
      "  • React component with cva variants",
      "  • Storybook CSF 3 stories",
      "  • Vitest + React Testing Library unit tests",
      "",
      "Pick one component, or choose “Build all remaining” for the current tier.",
    ].join("\n"),
    "Guided component builder",
  );

  let builtThisSession = 0;

  while (true) {
    const built = await getBuiltComponentNames(ROOT);
    const remaining = state.catalog.filter((c) => !built.has(c.name));

    if (remaining.length === 0) {
      p.log.success("All catalog components have been built!");
      break;
    }

    showProgress(state.catalog, built);

    const grouped = groupByTier(remaining);
    const activeTier = pickActiveTier(grouped);
    const tierRemaining = grouped[activeTier];

    const options: { value: string; label: string; hint?: string }[] =
      tierRemaining.map((c) => ({
        value: c.name,
        label: c.name,
        hint: c.tier,
      }));

    if (tierRemaining.length > 1) {
      options.push({
        value: "__build_all_tier__",
        label: `Build all remaining ${activeTier} (${tierRemaining.length})`,
        hint: tierRemaining.map((c) => c.name).join(", "),
      });
    }

    options.push({
      value: "__skip__",
      label: "Skip for now — finish wizard",
    });

    const choice = await p.select({
      message: `Which ${tierLabel(activeTier).toLowerCase()} to build next?`,
      options,
    });

    if (p.isCancel(choice) || choice === "__skip__") {
      break;
    }

    if (choice === "__build_all_tier__") {
      for (const component of tierRemaining) {
        const ok = await buildSingleComponent(state, component);
        if (ok) builtThisSession++;
      }
      continue;
    }

    const component = findByName(state.catalog, choice as string);
    if (!component) continue;

    const ok = await buildSingleComponent(state, component);
    if (ok) builtThisSession++;
  }

  const builtNow = await getBuiltComponentNames(ROOT);
  await persistWizardState(state, builtNow);

  return builtThisSession;
}

async function stepComponentGeneration(
  state: WizardState,
  tokensSynced: boolean,
): Promise<number> {
  if (!tokensSynced) {
    p.log.warn("Skipping component generation — fix token sync first, then re-run ds:init.");
    return 0;
  }

  p.log.step("Step 4/4 — Build components from Figma");

  const mode = await stepAutomationMode();
  if (!mode) return 0;

  if (mode === "automated") {
    return stepAutomatedBuild(state);
  }

  return stepGuidedBuildLoop(state);
}

async function stepSummary(
  state: WizardState,
  tokensSynced: boolean,
  componentsBuilt: number,
): Promise<void> {
  const built = await getBuiltComponentNames(ROOT);
  const total = state.catalog.length;
  const done = state.catalog.filter((c) => built.has(c.name)).length;

  p.note(
    [
      `Figma file: ${state.fileName ?? state.fileKey}`,
      `Mode: ${state.authMode === "mcp" ? "Figma MCP (no REST token)" : "REST API + MCP"}`,
      `Tokens: ${tokensSynced ? "synced to src/styles/tokens.css" : "starter only — check CURSOR_API_KEY + Figma MCP"}`,
      `Components: ${done}/${total} on disk${componentsBuilt > 0 ? ` (${componentsBuilt} built this session)` : ""}`,
      "",
      done < total && tokensSynced
        ? "Next: re-run npm run ds:init to continue building remaining components"
        : tokensSynced
          ? "Next: npm run storybook → Foundations → Variables to preview synced tokens"
          : "Fix token sync, then re-run npm run ds:init",
      "",
      "Prompt files: .cache/figma/prompts/<Component>.md",
    ].join("\n"),
    "Setup complete",
  );

  p.outro(
    tokensSynced
      ? done > 0
        ? `Setup complete — tokens synced, ${done}/${total} components built.`
        : "Setup complete — tokens synced. Re-run ds:init to build components."
      : "Setup finished with token sync pending — add CURSOR_API_KEY and re-run ds:init.",
  );
}

async function main() {
  p.intro("Design System Init — Figma → Code");

  applyEnvLocalToProcess(await readEnvLocal(ROOT));

  const { figmaUrl, fileKey } = await resolveFigmaFile();
  const authMode = await resolveAuthMode();

  const state: WizardState = {
    figmaUrl,
    fileKey,
    catalog: [],
    authMode,
  };

  try {
    await stepScaffold();
    const tokensSynced = await stepPrepareTokens(state);
    await stepDiscoverComponents(state);
    const componentsBuilt = await stepComponentGeneration(state, tokensSynced);
    await stepSummary(state, tokensSynced, componentsBuilt);
  } catch (error) {
    p.log.error(formatFigmaApiError(error));
    p.outro("Setup failed. Fix the error above and run npm run ds:init again.");
    process.exit(1);
  }
}

main();
