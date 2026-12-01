import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { loadConfig, loadTokens } from "./build.js";
import {
  downloadGoogleFamily,
  fontNeeds,
  fontReports,
  googleCssUrl,
  parseFontFileName,
  parseGoogleCss,
  renderFontsCss,
  type Fetcher,
} from "./fonts.js";
import type { FlatToken } from "./tailwind-v4.js";

const token = (path: string, type: string, value: unknown): FlatToken => ({ path: path.split("."), type, value, original: value });

test("fontNeeds loads the first family of each stack, with weights and italics", () => {
  const needs = fontNeeds([
    token("typography.font-family.primary", "fontFamily", ["Montserrat", "Inter", "system-ui", "sans-serif"]),
    token("typography.font-family.system", "fontFamily", "system-ui, sans-serif"),
    token("typography.weight.bold", "fontWeight", 700),
    token("styles.text.label", "typography", { fontFamily: "Open Sans", fontWeight: 600, fontStyle: "italic" }),
  ]);
  assert.deepEqual(
    needs.map((n) => [n.family, [...n.weights].sort(), n.italic]),
    [
      ["Montserrat", [700], false],
      ["Open Sans", [600, 700], true],
    ],
  );
});

test("the template's own tokens need Montserrat and Inter", async () => {
  const families = fontNeeds(await loadTokens(await loadConfig())).map((n) => n.family);
  assert.deepEqual(families, ["Inter", "Montserrat"]);
});

test("parseFontFileName reads weight and style from common file names", () => {
  assert.deepEqual(parseFontFileName("Brand-SemiBoldItalic.woff2"), { weight: "600", style: "italic" });
  assert.deepEqual(parseFontFileName("brand-700.woff2"), { weight: "700", style: "normal" });
  assert.deepEqual(parseFontFileName("Brand_ExtraLight.ttf"), { weight: "200", style: "normal" });
  assert.deepEqual(parseFontFileName("Brand-Regular.otf"), { weight: "400", style: "normal" });
  assert.deepEqual(parseFontFileName("Brand[wght].woff2"), { weight: "100 900", style: "normal" });
  assert.deepEqual(parseFontFileName("Brand-Italic[wght].woff2"), { weight: "100 900", style: "italic" });
  assert.deepEqual(parseFontFileName("Brand-Bold.woff2"), { weight: "700", style: "normal" });
});

test("local files become @font-face rules with the token's family name and report missing weights", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fonts-"));
  try {
    await mkdir(join(dir, "brand-sans"));
    for (const file of ["BrandSans-Regular.woff2", "BrandSans-Regular.woff", "BrandSans-Bold.woff2", "notes.txt"]) {
      await writeFile(join(dir, "brand-sans", file), "x");
    }
    const reports = await fontReports([{ family: "Brand Sans", weights: new Set([400, 600, 700]), italic: false }], dir);
    assert.deepEqual(reports[0]?.missingWeights, ["600"]);
    const css = renderFontsCss(reports);
    assert.match(css, /font-family: "Brand Sans";\n {2}src: url\("\/fonts\/brand-sans\/BrandSans-Regular\.woff2"\) format\("woff2"\), url\("\/fonts\/brand-sans\/BrandSans-Regular\.woff"\) format\("woff"\);\n {2}font-weight: 400;/);
    assert.match(css, /BrandSans-Bold\.woff2"\) format\("woff2"\);\n {2}font-weight: 700;\n {2}font-style: normal;\n {2}font-display: swap;/);
    assert.doesNotMatch(css, /notes/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const GOOGLE_CSS = `/* latin-ext */
@font-face {
  font-family: 'Montserrat';
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/montserrat/v1/ext.woff2) format('woff2');
  unicode-range: U+0100-02BA;
}
/* latin */
@font-face {
  font-family: 'Montserrat';
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/montserrat/v1/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131;
}
/* cyrillic */
@font-face {
  font-family: 'Montserrat';
  font-style: normal;
  font-weight: 400 700;
  src: url(https://fonts.gstatic.com/s/montserrat/v1/cyr.woff2) format('woff2');
  unicode-range: U+0400-045F;
}`;

test("Google Fonts: URL, CSS parsing and download into public/fonts with faces.json", async () => {
  const need = { family: "Open Sans", weights: new Set([700, 400]), italic: true };
  assert.equal(
    googleCssUrl(need),
    "https://fonts.googleapis.com/css2?family=Open+Sans:ital,wght@0,400;0,700;1,400;1,700&display=swap",
  );
  assert.equal(parseGoogleCss(GOOGLE_CSS).length, 3);

  const requested: string[] = [];
  const fetcher: Fetcher = async (url) => {
    requested.push(url);
    return {
      ok: true,
      status: 200,
      text: async () => GOOGLE_CSS,
      arrayBuffer: async () => new TextEncoder().encode(`font:${url}`).buffer as ArrayBuffer,
    };
  };
  const dir = await mkdtemp(join(tmpdir(), "fonts-"));
  try {
    const montserrat = { family: "Montserrat", weights: new Set([400, 700]), italic: false };
    const result = await downloadGoogleFamily(montserrat, { subsets: ["latin", "latin-ext"], publicFonts: dir, fetcher });
    assert.deepEqual(result, { files: 2 });
    assert.ok(!requested.some((u) => u.includes("cyr")), "skips subsets that weren't asked for");

    const faces = JSON.parse(await readFile(join(dir, "montserrat/faces.json"), "utf8"));
    assert.equal(faces.faces.length, 2);

    const reports = await fontReports([montserrat], dir);
    assert.deepEqual(reports[0]?.missingWeights, [], "a 400 700 variable face covers both weights");
    const css = renderFontsCss(reports);
    assert.match(css, /src: url\("\/fonts\/montserrat\/montserrat-400-700-latin\.woff2"\) format\("woff2"\);\n {2}font-weight: 400 700;[\s\S]*unicode-range: U\+0000-00FF, U\+0131;/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Google Fonts: a family that isn't there is reported, not thrown", async () => {
  const fetcher: Fetcher = async () => ({ ok: false, status: 400, text: async () => "", arrayBuffer: async () => new ArrayBuffer(0) });
  const result = await downloadGoogleFamily({ family: "Brand Sans", weights: new Set([400]), italic: false }, { subsets: ["latin"], publicFonts: tmpdir(), fetcher });
  assert.match(result.error ?? "", /not found on Google Fonts/);
});
