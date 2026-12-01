/**
 * pnpm ds:visual <Name> [--variant "Size=Lg"] [--threshold 2] [--url http://localhost:6006]
 * pnpm ds:visual <Name> --init     → write a starter design/components/<Name>.visual.json
 *
 * Compares each Figma variant with the component rendered in Storybook:
 *   design/components/<Name>.figma.png   one image of the set (plugin "Export component")
 *   design/components/<Name>.figma.json  variant bounds on that image
 *   design/components/<Name>.visual.json which story + args render each Figma variant
 *
 * For every mapped variant it crops the Figma image, screenshots the story in
 * Chromium (same pixel ratio), and writes figma | code | diff side by side to
 * .cache/visual/<Name>/<variant>.png. Exit 1 when a variant differs by more than
 * the threshold (% of pixels) or the sizes differ.
 *
 * Storybook: uses --url when given, else http://localhost:6006 if it's running,
 * else builds a static Storybook into .cache/visual/storybook and serves it.
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { promisify } from "node:util";

import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const ROOT = join(import.meta.dirname, "../..");
const SPECS = join(ROOT, "design/components");
const OUT = join(ROOT, ".cache/visual");

export type Bounds = { x: number; y: number; width: number; height: number };
export type SpecVariant = { name: string; props: Record<string, string>; bounds?: Bounds };
export type VisualSpec = {
  name: string;
  image?: { file: string; scale: number } | null;
  sets: { name: string; variants: SpecVariant[] }[];
};

export type ArgValue = string | number | boolean | null;
export type VariantMapping = "skip" | { args?: Record<string, ArgValue>; state?: "hover" | "focus" | "active"; story?: string };
export type VisualMapping = { story: string; variants: Record<string, VariantMapping> };

export type VariantResult = {
  variant: string;
  status: "pass" | "fail" | "skipped" | "unmapped" | "error";
  mismatch?: number;
  figmaSize?: string;
  codeSize?: string;
  image?: string;
  message?: string;
};

// --- pure helpers (unit tested) ----------------------------------------------

const camel = (text: string) =>
  text
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part, i) => (i === 0 ? part.charAt(0).toLowerCase() + part.slice(1) : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("");

const kebab = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const STATE_PROPS = /^(state|status|interaction)$/i;
const STATES: Record<string, "hover" | "focus" | "active" | undefined> = {
  hover: "hover", hovered: "hover", focus: "focus", focused: "focus", "focus-visible": "focus",
  active: "active", pressed: "active",
};

/** Starter mapping: Figma variant props → camelCase args, State=Hover/Focused/Pressed → state. Review before use. */
export function initMapping(spec: VisualSpec): VisualMapping {
  const variants: Record<string, VariantMapping> = {};
  for (const variant of spec.sets.flatMap((s) => s.variants)) {
    const args: Record<string, ArgValue> = {};
    let state: "hover" | "focus" | "active" | undefined;
    let skip = false;
    for (const [prop, value] of Object.entries(variant.props)) {
      if (STATE_PROPS.test(prop)) {
        const key = kebab(value);
        if (key === "disabled") args.disabled = true;
        else if (STATES[key]) state = STATES[key];
        else if (!["default", "enabled", "rest", "normal"].includes(key)) skip = true;
        continue;
      }
      if (/^(true|false)$/i.test(value)) args[camel(prop)] = value.toLowerCase() === "true";
      else args[camel(prop)] = camel(value);
    }
    variants[variant.name] = skip ? "skip" : state ? { args, state } : { args };
  }
  return { story: `components-${kebab(spec.name)}--default`, variants };
}

export function matchesFilter(props: Record<string, string>, filter?: string): boolean {
  if (!filter) return true;
  return filter.split(",").every((pair) => {
    const [key = "", value = ""] = pair.split("=").map((s) => s.trim().toLowerCase());
    return Object.entries(props).some(([k, v]) => k.toLowerCase() === key && v.toLowerCase() === value);
  });
}

export function crop(image: PNG, bounds: Bounds, scale: number): PNG {
  const x = Math.round(bounds.x * scale);
  const y = Math.round(bounds.y * scale);
  const width = Math.min(Math.round(bounds.width * scale), image.width - x);
  const height = Math.min(Math.round(bounds.height * scale), image.height - y);
  if (width <= 0 || height <= 0) throw new Error(`Variant bounds fall outside the Figma image (${JSON.stringify(bounds)})`);
  const out = new PNG({ width, height });
  PNG.bitblt(image, out, x, y, width, height, 0, 0);
  return out;
}

/** Copies onto a white canvas of the given size (Figma exports have transparent corners). */
export function onWhite(image: PNG, width: number, height: number): PNG {
  const out = new PNG({ width, height, fill: true });
  out.data.fill(255);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      const o = (y * width + x) * 4;
      const alpha = (image.data[i + 3] ?? 255) / 255;
      for (let c = 0; c < 3; c++) out.data[o + c] = Math.round((image.data[i + c] ?? 0) * alpha + 255 * (1 - alpha));
      out.data[o + 3] = 255;
    }
  }
  return out;
}

/** Pixel diff on a shared canvas. Returns % of differing pixels and figma | code | diff side by side. */
export function compare(figma: PNG, code: PNG): { mismatch: number; sideBySide: PNG } {
  const width = Math.max(figma.width, code.width);
  const height = Math.max(figma.height, code.height);
  const a = onWhite(figma, width, height);
  const b = onWhite(code, width, height);
  const diff = new PNG({ width, height });
  const changed = pixelmatch(a.data, b.data, diff.data, width, height, { threshold: 0.1, includeAA: false });

  const gap = 8;
  const sideBySide = new PNG({ width: width * 3 + gap * 2, height, fill: true });
  sideBySide.data.fill(255);
  [a, b, diff].forEach((img, i) => PNG.bitblt(img, sideBySide, 0, 0, width, height, i * (width + gap), 0));
  return { mismatch: Math.round((changed / (width * height)) * 10000) / 100, sideBySide };
}

// --- Storybook + browser --------------------------------------------------------

const run = promisify(execFile);
const MIME: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff",
};

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/iframe.html`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function serveStatic(dir: string): Promise<{ url: string; server: Server }> {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/")).replace(/^(\.\.[/\\])+/, "");
    const file = join(dir, path.endsWith("/") ? `${path}index.html` : path);
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}`, server };
}

async function storybookUrl(explicit?: string): Promise<{ url: string; close: () => void }> {
  if (explicit) return { url: explicit.replace(/\/$/, ""), close: () => {} };
  if (await reachable("http://localhost:6006")) return { url: "http://localhost:6006", close: () => {} };
  const dir = join(OUT, "storybook");
  console.log("Storybook isn't running on :6006. Building a static copy (about 30s)…");
  await run(join(ROOT, "node_modules/.bin/storybook"), ["build", "--quiet", "-o", dir], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  const { url, server } = await serveStatic(dir);
  return { url, close: () => server.close() };
}

const FREEZE = "*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }";

async function screenshot(
  page: import("playwright").Page,
  url: string,
  storyId: string,
  mapping: Exclude<VariantMapping, "skip">,
): Promise<PNG> {
  const query = new URLSearchParams({ id: storyId, viewMode: "story" });
  await page.goto(`${url}/iframe.html?${query}`);
  await page.addStyleTag({ content: FREEZE });
  const root = page.locator("#storybook-root > *").first();
  await root.waitFor({ state: "visible", timeout: 15000 });

  // Args go through the preview channel, not the URL: Storybook drops URL args it
  // can't validate (e.g. props typed through cva's VariantProps) and limits URL characters.
  if (mapping.args && Object.keys(mapping.args).length > 0) {
    const rendered = await page.evaluate(
      ({ storyId: id, args }) =>
        new Promise<boolean>((resolve) => {
          const channel = (window as unknown as {
            __STORYBOOK_ADDONS_CHANNEL__?: { once(e: string, fn: () => void): void; emit(e: string, payload: unknown): void };
          }).__STORYBOOK_ADDONS_CHANNEL__;
          if (!channel) return resolve(false);
          channel.once("storyRendered", () => resolve(true));
          channel.emit("updateStoryArgs", { storyId: id, updatedArgs: args });
          setTimeout(() => resolve(false), 10000);
        }),
      { storyId, args: mapping.args },
    );
    if (!rendered) throw new Error(`Storybook did not re-render ${storyId} with args ${JSON.stringify(mapping.args)}`);
    await root.waitFor({ state: "visible" });
  }
  await page.evaluate(() => document.fonts.ready);

  if (mapping.state === "hover") await root.hover();
  if (mapping.state === "active") {
    await root.hover();
    await page.mouse.down();
  }
  if (mapping.state === "focus") {
    await page.keyboard.press("Tab"); // keyboard focus, so :focus-visible applies
    const focused = await page.evaluate(() => Boolean(document.activeElement?.closest("#storybook-root")));
    if (!focused) await root.focus();
  }
  const buffer = await root.screenshot({ animations: "disabled" });
  if (mapping.state === "active") await page.mouse.up();
  return PNG.sync.read(buffer);
}

// --- CLI ---------------------------------------------------------------------------

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

async function readJson<T>(path: string, hint: string): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    throw new Error(`Missing ${path.replace(`${ROOT}/`, "")}. ${hint}`);
  }
}

function option(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const name = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!name) throw new Error('Usage: pnpm ds:visual <Name> [--init] [--variant "Size=Lg"] [--threshold 2] [--url http://localhost:6006]');

  const spec = await readJson<VisualSpec>(join(SPECS, `${name}.figma.json`), "Export it with the Figma plugin (Export component).");
  const mappingPath = join(SPECS, `${name}.visual.json`);

  if (args.includes("--init")) {
    await writeFile(mappingPath, `${JSON.stringify(initMapping(spec), null, 2)}\n`);
    console.log(`✓ Wrote design/components/${name}.visual.json. Check the story id and prop names/values against the component, then run pnpm ds:visual ${name}.`);
    return;
  }

  if (!spec.image) throw new Error(`${name}.figma.json has no image. Re-export it with the current plugin (it saves ${name}.figma.png too).`);
  const mapping = await readJson<VisualMapping>(mappingPath, `Create it with: pnpm ds:visual ${name} --init`);
  const figmaImage = PNG.sync.read(await readFile(join(SPECS, spec.image.file)).catch(() => {
    throw new Error(`Missing design/components/${spec.image!.file}. Save the PNG the plugin downloads next to the spec.`);
  }));
  const threshold = Number(option(args, "--threshold") ?? 2);
  const filter = option(args, "--variant");
  const scale = spec.image.scale;

  const { chromium } = await import("playwright");
  const storybook = await storybookUrl(option(args, "--url"));
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const outDir = join(OUT, name);
  await mkdir(outDir, { recursive: true });
  const results: VariantResult[] = [];

  try {
    for (const variant of spec.sets.flatMap((s) => s.variants)) {
      if (!matchesFilter(variant.props, filter)) continue;
      const entry = mapping.variants[variant.name];
      if (entry === undefined) {
        results.push({ variant: variant.name, status: "unmapped" });
        continue;
      }
      if (entry === "skip") {
        results.push({ variant: variant.name, status: "skipped" });
        continue;
      }
      if (!variant.bounds) {
        results.push({ variant: variant.name, status: "error", message: "no bounds in the spec (re-export)" });
        continue;
      }
      try {
        const figma = crop(figmaImage, variant.bounds, scale);
        const code = await screenshot(page, storybook.url, entry.story ?? mapping.story, entry);
        const { mismatch, sideBySide } = compare(figma, code);
        const image = join(outDir, `${slug(variant.name)}.png`);
        await writeFile(image, PNG.sync.write(sideBySide));
        const figmaSize = `${Math.round(figma.width / scale)}×${Math.round(figma.height / scale)}`;
        const codeSize = `${Math.round(code.width / scale)}×${Math.round(code.height / scale)}`;
        const sizeOff = Math.abs(figma.width - code.width) > scale || Math.abs(figma.height - code.height) > scale;
        results.push({
          variant: variant.name,
          status: mismatch > threshold || sizeOff ? "fail" : "pass",
          mismatch, figmaSize, codeSize,
          image: image.replace(`${ROOT}/`, ""),
        });
      } catch (error) {
        results.push({ variant: variant.name, status: "error", message: error instanceof Error ? error.message.split("\n")[0] : String(error) });
      }
    }
  } finally {
    await browser.close();
    storybook.close();
  }

  await writeFile(join(outDir, "report.json"), `${JSON.stringify({ name, threshold, results }, null, 2)}\n`);
  const icon = { pass: "✓", fail: "✗", skipped: "-", unmapped: "?", error: "!" } as const;
  for (const r of results) {
    const detail =
      r.status === "pass" || r.status === "fail"
        ? `${String(r.mismatch).padStart(6)}%  figma ${r.figmaSize}  code ${r.codeSize}${r.figmaSize !== r.codeSize ? "  (size differs)" : ""}  ${r.image}`
        : (r.message ?? r.status);
    console.log(`${icon[r.status]} ${r.variant}  ${detail}`);
  }
  const failed = results.filter((r) => r.status === "fail" || r.status === "error").length;
  const unmapped = results.filter((r) => r.status === "unmapped").length;
  console.log(`\n${results.filter((r) => r.status === "pass").length} pass, ${failed} fail/error, ${unmapped} unmapped (threshold ${threshold}%). Images: .cache/visual/${name}/`);
  if (failed > 0) process.exit(1);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
