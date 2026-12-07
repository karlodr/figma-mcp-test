import assert from "node:assert/strict";
import { test } from "node:test";

import { PNG } from "pngjs";

import {
  compare,
  crop,
  DEFAULT_THRESHOLD,
  explainLaunchError,
  initMapping,
  isFresh,
  matchesFilter,
  onWhite,
  resolveThreshold,
  type VisualSpec,
} from "./visual.js";

function solid(width: number, height: number, rgba: [number, number, number, number]): PNG {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) png.data.set(rgba, i * 4);
  return png;
}

test("initMapping turns Figma variant props into camelCase args and states", () => {
  const spec: VisualSpec = {
    name: "IconButton",
    sets: [{
      name: "Icon Button",
      variants: [
        { name: "Type=Outline Rounded, Size=Lg, State=Default", props: { Type: "Outline Rounded", Size: "Lg", State: "Default" } },
        { name: "Type=Outline Rounded, Size=Lg, State=Hover", props: { Type: "Outline Rounded", Size: "Lg", State: "Hover" } },
        { name: "Type=Outline Rounded, Size=Lg, State=Disabled", props: { Type: "Outline Rounded", Size: "Lg", State: "Disabled" } },
        { name: "Type=Outline Rounded, Size=Lg, State=Loading", props: { Type: "Outline Rounded", Size: "Lg", State: "Loading" } },
        { name: "Icon Only=True", props: { "Icon Only": "True" } },
      ],
    }],
  };
  assert.deepEqual(initMapping(spec), {
    story: "components-icon-button--default",
    variants: {
      "Type=Outline Rounded, Size=Lg, State=Default": { args: { type: "outlineRounded", size: "lg" } },
      "Type=Outline Rounded, Size=Lg, State=Hover": { args: { type: "outlineRounded", size: "lg" }, state: "hover" },
      "Type=Outline Rounded, Size=Lg, State=Disabled": { args: { type: "outlineRounded", size: "lg", disabled: true } },
      "Type=Outline Rounded, Size=Lg, State=Loading": "skip",
      "Icon Only=True": { args: { iconOnly: true } },
    },
  });
});

test("matchesFilter selects variants by prop=value pairs", () => {
  const props = { Type: "Brand", Size: "Lg" };
  assert.ok(matchesFilter(props));
  assert.ok(matchesFilter(props, "size=lg"));
  assert.ok(matchesFilter(props, "Type=Brand,Size=Lg"));
  assert.ok(!matchesFilter(props, "Size=Md"));
});

test("crop uses bounds × scale and rejects bounds outside the image", () => {
  const image = solid(100, 60, [0, 0, 0, 255]);
  const out = crop(image, { x: 10, y: 5, width: 20, height: 10 }, 2);
  assert.deepEqual([out.width, out.height], [40, 20]);
  assert.throws(() => crop(image, { x: 60, y: 0, width: 10, height: 10 }, 2), /outside the Figma image/);
});

test("onWhite flattens transparency onto white", () => {
  const flat = onWhite(solid(1, 1, [0, 0, 0, 0]), 2, 1);
  assert.deepEqual([...flat.data], [255, 255, 255, 255, 255, 255, 255, 255]);
});

test("compare: identical images are 0%, a different color is ~100%, size differences count", () => {
  const purple = solid(20, 10, [150, 41, 204, 255]);
  assert.equal(compare(purple, solid(20, 10, [150, 41, 204, 255])).mismatch, 0);
  assert.equal(compare(purple, solid(20, 10, [26, 26, 26, 255])).mismatch, 100);

  const narrower = compare(purple, solid(18, 10, [150, 41, 204, 255]));
  assert.equal(narrower.mismatch, 10, "the 2px column missing in code differs");
  assert.deepEqual([narrower.sideBySide.width, narrower.sideBySide.height], [20 * 3 + 16, 10]);
});

test("initMapping maps a Mode/Theme prop to theme, with light/default meaning no theme", () => {
  const spec: VisualSpec = {
    name: "Button",
    sets: [{
      name: "Button",
      variants: [
        { name: "Mode=Light, Size=Md", props: { Mode: "Light", Size: "Md" } },
        { name: "Mode=Dark, Size=Md", props: { Mode: "Dark", Size: "Md" } },
        { name: "Theme=High Contrast, State=Hover", props: { Theme: "High Contrast", State: "Hover" } },
        { name: "Theme=Default", props: { Theme: "Default" } },
      ],
    }],
  };
  assert.deepEqual(initMapping(spec).variants, {
    "Mode=Light, Size=Md": { args: { size: "md" } },
    "Mode=Dark, Size=Md": { args: { size: "md" }, theme: "dark" },
    "Theme=High Contrast, State=Hover": { args: {}, state: "hover", theme: "high-contrast" },
    "Theme=Default": { args: {} },
  });
});

test("resolveThreshold: --threshold beats the mapping, which beats the default", () => {
  assert.equal(resolveThreshold(undefined, {}), DEFAULT_THRESHOLD);
  assert.equal(DEFAULT_THRESHOLD, 2);
  assert.equal(resolveThreshold(undefined, { threshold: 5 }), 5);
  assert.equal(resolveThreshold("0.5", { threshold: 5 }), 0.5);
  assert.equal(resolveThreshold("0", {}), 0);
  assert.throws(() => resolveThreshold("abc", {}), /Invalid threshold/);
  assert.throws(() => resolveThreshold("", {}), /Invalid threshold/);
  assert.throws(() => resolveThreshold(undefined, { threshold: -1 }), /Invalid threshold/);
});

test("isFresh: reuse the static Storybook only when built after the newest source change", () => {
  assert.equal(isFresh(undefined, 0), false, "never built");
  assert.equal(isFresh(2000, 1000), true);
  assert.equal(isFresh(1000, 2000), false);
  assert.equal(isFresh(1000, 1000), false);
});

test("explainLaunchError turns a missing Chromium into the install command", () => {
  const missing = new Error("browserType.launch: Executable doesn't exist at /x/chrome-mac/Chromium\n╔══ Looks like Playwright…");
  assert.match(explainLaunchError(missing).message, /pnpm exec playwright install chromium/);
  const other = new Error("something else");
  assert.equal(explainLaunchError(other), other);
});
