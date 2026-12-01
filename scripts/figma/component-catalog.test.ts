import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildManualCatalog,
  createNamedEntry,
  mergeSavedNodeIds,
  toComponentName,
  type CatalogEntry,
} from "./component-catalog.js";

test("toComponentName and createNamedEntry make a folder-ready entry", () => {
  assert.equal(toComponentName("button"), "Button");
  assert.equal(toComponentName("icon button"), "IconButton");
  const entry = createNamedEntry("button");
  assert.equal(entry.name, "Button");
  assert.equal(entry.tier, "small");
  assert.equal(entry.isComponentSet, true);
});

test("mergeSavedNodeIds copies nodeId and nodeUrl onto matching names", () => {
  const catalog = buildManualCatalog(["Button", "Badge"]);
  const saved: CatalogEntry[] = [
    {
      ...catalog[0]!,
      name: "Button",
      nodeId: "12:34",
      nodeUrl: "https://www.figma.com/design/abc?node-id=12-34",
    },
  ];

  mergeSavedNodeIds(catalog, saved);

  const button = catalog.find((entry) => entry.name === "Button");
  const badge = catalog.find((entry) => entry.name === "Badge");
  assert.equal(button?.nodeId, "12:34");
  assert.equal(button?.nodeUrl, "https://www.figma.com/design/abc?node-id=12-34");
  assert.equal(badge?.nodeId, undefined);
});

test("mergeSavedNodeIds is a no-op when nothing was saved", () => {
  const catalog = buildManualCatalog(["Button"]);
  mergeSavedNodeIds(catalog, undefined);
  mergeSavedNodeIds(catalog, []);
  assert.equal(catalog[0]?.nodeId, undefined);
});
