import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as p from "@clack/prompts";
import dotenv from "dotenv";
import {
  FigmaApiError,
  assertComponentNodeUrl,
  formatFigmaApiError,
  getFile,
  getLocalVariables,
  isRestTokenAuthError,
  isVariablesApiError,
  parseFigmaUrl,
  toFigmaNodeUrl,
  validateComponentNodeUrl,
  validateFigmaToken,
} from "./figma/client.js";
import {
  buildCatalog,
  buildManualCatalog,
  createNamedEntry,
  findByName,
  groupByTier,
  mergeSavedNodeIds,
  toComponentName,
  type CatalogEntry,
} from "./figma/component-catalog.js";
import { loadComponentMap } from "./figma/component-map.js";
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
  loadWizardState,
  saveWizardState,
} from "./figma/wizard-state.js";
import { ensureDesignTokensShowcase } from "./scaffold-design-tokens-showcase.js";
import { ensureDefaultTokensCss, scaffoldProject } from "./scaffold.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

dotenv.config({ path: join(ROOT, ".env.local") });
dotenv.config({ path: join(ROOT, ".env") });

type AuthMode = "mcp" | "rest";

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

      await restoreSavedNodeIds(state);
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
  await restoreSavedNodeIds(state);
  logCatalogSummary(state);
}

async function restoreSavedNodeIds(state: WizardState): Promise<void> {
  const previous = await loadWizardState(ROOT);
  mergeSavedNodeIds(state.catalog, previous?.catalog);
}

function logCatalogSummary(state: WizardState): void {
  const grouped = groupByTier(state.catalog);

  if (state.fileName) {
    p.log.info(`File: ${state.fileName}`);
  }
  p.log.info(
    `Optional names from file: ${state.catalog.length} — Small: ${grouped.small.length}, Medium: ${grouped.medium.length}, Large: ${grouped.large.length}`,
  );

  if (grouped.small.length > 0) {
    p.log.info(
      `You can type any of these in Step 4 (or any other name): ${grouped.small.map((c) => c.name).join(", ")}`,
    );
  }
}

function upsertNamedComponent(state: WizardState, name: string): CatalogEntry {
  const existing = findByName(state.catalog, name);
  if (existing) return existing;

  const entry = createNamedEntry(name);
  state.catalog.push(entry);
  return entry;
}

async function promptComponentName(): Promise<string | null> {
  const value = await p.text({
    message: "Component name (becomes src/components/<Name>/)",
    placeholder: "Button",
    validate(input) {
      if (!input?.trim()) return "Name is required";
      if (!toComponentName(input)) return "Enter a name like Button";
    },
  });

  if (p.isCancel(value)) return null;
  return toComponentName(value);
}

async function promptComponentNodeUrl(
  state: WizardState,
  component: CatalogEntry,
): Promise<string | null> {
  const savedUrl =
    component.nodeUrl ??
    (component.nodeId ? toFigmaNodeUrl(state.fileKey, component.nodeId) : undefined);

  p.note(
    [
      "Paste ONE link: the component set, or the parent frame that groups related sets.",
      "Example: Chip + Small Chip + Chiplink → one Chip with size/kind variants.",
      "Do not copy a single Default pill. Right-click → Copy link to selection (?node-id=).",
    ].join("\n"),
    `${component.name} node link`,
  );

  const value = await p.text({
    message: `Figma node link for ${component.name}`,
    placeholder: "https://www.figma.com/design/...?node-id=12-34",
    initialValue: savedUrl,
    validate(input) {
      if (!input) return "Link is required";
      return validateComponentNodeUrl(input, state.fileKey);
    },
  });

  if (p.isCancel(value)) {
    return null;
  }

  const parsed = assertComponentNodeUrl(value, state.fileKey);
  component.nodeId = parsed.nodeId;
  component.nodeUrl = parsed.url;
  return parsed.url;
}

async function buildSingleComponent(
  state: WizardState,
  component: CatalogEntry,
  componentUrl: string,
): Promise<boolean> {
  await persistWizardState(state, await getBuiltComponentNames(ROOT));

  const spinner = p.spinner();
  spinner.start(
    `Building ${component.name} (component + Storybook + unit tests) via Cursor Agent…`,
  );

  const result = await runComponentViaMcp({
    root: ROOT,
    component,
    figmaUrl: componentUrl,
    fileName: state.fileName,
  });

  if (result.success) {
    spinner.stop(`${component.name} built → src/components/${component.name}/`);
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

async function stepNameAndLinkLoop(state: WizardState): Promise<number> {
  p.note(
    [
      "Type the component name, then paste ONE Figma link.",
      "Name becomes src/components/<Name>/. Example: Chip",
      "",
      "If Figma splits one family into several diamonds (Chip, Small Chip, Chiplink),",
      "select the page or parent that contains all of them — even if they sit in sibling",
      "sections (Chips + Chips with states). They become variants, not extra folders.",
      "Or select a single diamond if that set is the whole component.",
      "",
      "Each build writes .component.tsx, stories, tests, and index.ts.",
      "Cancel the name prompt or decline “Build another?” to finish.",
    ].join("\n"),
    "Build a component",
  );

  let builtThisSession = 0;

  while (true) {
    const name = await promptComponentName();
    if (!name) break;

    const built = await getBuiltComponentNames(ROOT);
    if (built.has(name)) {
      const rebuild = await p.confirm({
        message: `${name} already exists in src/components/${name}/. Rebuild it?`,
        initialValue: false,
      });
      if (p.isCancel(rebuild) || !rebuild) {
        const again = await p.confirm({
          message: "Build another component?",
          initialValue: true,
        });
        if (p.isCancel(again) || !again) break;
        continue;
      }
    }

    const component = upsertNamedComponent(state, name);
    const componentUrl = await promptComponentNodeUrl(state, component);
    if (!componentUrl) {
      p.log.info(`Skipped ${name} — no component set link.`);
    } else {
      const ok = await buildSingleComponent(state, component, componentUrl);
      if (ok) builtThisSession++;
    }

    const again = await p.confirm({
      message: "Build another component?",
      initialValue: true,
    });
    if (p.isCancel(again) || !again) break;
  }

  const builtNow = await getBuiltComponentNames(ROOT);
  await persistWizardState(state, builtNow);

  return builtThisSession;
}

function upsertMappedComponents(
  state: WizardState,
  mappedComponents: CatalogEntry[],
): void {
  for (const mapped of mappedComponents) {
    const existing = findByName(state.catalog, mapped.name);
    if (existing) {
      existing.nodeId = mapped.nodeId;
      existing.nodeUrl = mapped.nodeUrl;
      existing.description = mapped.description;
      existing.tier = mapped.tier;
      existing.isComponentSet = mapped.isComponentSet;
      continue;
    }

    state.catalog.push(mapped);
  }
}

function progressBar(done: number, total: number): string {
  const width = 12;
  const filled = total === 0 ? 0 : Math.round((done / total) * width);
  return `[${"#".repeat(filled)}${"-".repeat(width - filled)}] ${done}/${total}`;
}

type BatchBuildSummary = {
  built: number;
  failed: string[];
  skipped: string[];
};

async function stepMappedComponentBatch(
  state: WizardState,
  mappedComponents: CatalogEntry[],
): Promise<number> {
  p.note(
    mappedComponents.map((component) => `• ${component.name}`).join("\n"),
    "Building components from design-system.components",
  );

  const builtBefore = await getBuiltComponentNames(ROOT);
  const existing = mappedComponents.filter((component) => builtBefore.has(component.name));
  let rebuildExisting = true;

  if (existing.length > 0) {
    const answer = await p.confirm({
      message: `${existing.length} mapped component${existing.length === 1 ? "" : "s"} already exist. Rebuild existing components?`,
      initialValue: false,
    });
    rebuildExisting = !p.isCancel(answer) && Boolean(answer);
  }

  const summary: BatchBuildSummary = {
    built: 0,
    failed: [],
    skipped: [],
  };

  for (const [index, component] of mappedComponents.entries()) {
    const position = index + 1;
    const prefix = `[${position}/${mappedComponents.length}] ${component.name}`;

    if (builtBefore.has(component.name) && !rebuildExisting) {
      console.log(`${prefix} skipped -> src/components/${component.name}/ already exists`);
      summary.skipped.push(component.name);
      console.log(`Progress: ${progressBar(position, mappedComponents.length)}\n`);
      continue;
    }

    if (!component.nodeUrl) {
      console.log(`${prefix} skipped -> missing figma_node_url`);
      summary.skipped.push(component.name);
      console.log(`Progress: ${progressBar(position, mappedComponents.length)}\n`);
      continue;
    }

    console.log(`${prefix} running Figma MCP agent...`);
    const ok = await buildSingleComponent(state, component, component.nodeUrl);

    if (ok) {
      summary.built += 1;
      console.log(`${prefix} done -> src/components/${component.name}/`);
    } else {
      summary.failed.push(component.name);
      console.log(`${prefix} failed -> see .cache/figma/prompts/${component.name}.md`);
    }

    console.log(`Progress: ${progressBar(position, mappedComponents.length)}\n`);
  }

  const builtNow = await getBuiltComponentNames(ROOT);
  await persistWizardState(state, builtNow);

  p.note(
    [
      `${summary.built} built`,
      `${summary.failed.length} failed${summary.failed.length > 0 ? `: ${summary.failed.join(", ")}` : ""}`,
      `${summary.skipped.length} skipped${summary.skipped.length > 0 ? `: ${summary.skipped.join(", ")}` : ""}`,
    ].join("\n"),
    "Component batch summary",
  );

  return summary.built;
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
  const componentMap = await loadComponentMap(ROOT, state.fileKey);

  if (componentMap.exists) {
    if (componentMap.errors.length > 0) {
      throw new Error(
        [
          "design-system.components has invalid entries:",
          ...componentMap.errors.map((error) => `- ${error}`),
        ].join("\n"),
      );
    }

    if (componentMap.entries.length > 0) {
      upsertMappedComponents(state, componentMap.entries);
      await persistWizardState(state, await getBuiltComponentNames(ROOT));
      return stepMappedComponentBatch(state, componentMap.entries);
    }

    p.log.warn("design-system.components is empty — falling back to manual name/link prompts.");
  }

  return stepNameAndLinkLoop(state);
}

async function stepSummary(
  state: WizardState,
  tokensSynced: boolean,
  componentsBuilt: number,
): Promise<void> {
  const built = await getBuiltComponentNames(ROOT);
  const done = built.size;

  p.note(
    [
      `Figma file: ${state.fileName ?? state.fileKey}`,
      `Mode: ${state.authMode === "mcp" ? "Figma MCP (no REST token)" : "REST API + MCP"}`,
      `Tokens: ${tokensSynced ? "synced to src/styles/tokens.css" : "starter only — check CURSOR_API_KEY + Figma MCP"}`,
      `Components: ${done} on disk${componentsBuilt > 0 ? ` (${componentsBuilt} built this session)` : ""}`,
      "",
      tokensSynced
        ? "Next: npm run storybook, or re-run npm run ds:init to build more (name + set link)"
        : "Fix token sync, then re-run npm run ds:init",
      "",
      "Prompt files: .cache/figma/prompts/<Component>.md",
    ].join("\n"),
    "Setup complete",
  );

  p.outro(
    tokensSynced
      ? done > 0
        ? `Setup complete — tokens synced, ${done} component${done === 1 ? "" : "s"} built.`
        : "Setup complete — tokens synced. Re-run ds:init and type a component name + set link."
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
