import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertComponentNodeUrl,
  parseFigmaUrl,
  toFigmaNodeUrl,
  validateComponentNodeUrl,
} from "./client.js";

const FILE_KEY = "AbcDefGhiJklMnoPqrStu";

test("parseFigmaUrl extracts file key and converts node-id hyphens to colons", () => {
  const parsed = parseFigmaUrl(
    `https://www.figma.com/design/${FILE_KEY}/Library?node-id=12-34`,
  );
  assert.equal(parsed.fileKey, FILE_KEY);
  assert.equal(parsed.nodeId, "12:34");
});

test("parseFigmaUrl allows a file-only URL", () => {
  const parsed = parseFigmaUrl(`https://www.figma.com/design/${FILE_KEY}`);
  assert.equal(parsed.fileKey, FILE_KEY);
  assert.equal(parsed.nodeId, undefined);
});

test("assertComponentNodeUrl accepts a same-file component link", () => {
  const url = `https://www.figma.com/design/${FILE_KEY}/Library?node-id=12-34`;
  const result = assertComponentNodeUrl(url, FILE_KEY);
  assert.equal(result.fileKey, FILE_KEY);
  assert.equal(result.nodeId, "12:34");
  assert.equal(result.url, url);
});

test("assertComponentNodeUrl rejects a file link with no node-id", () => {
  assert.throws(
    () => assertComponentNodeUrl(`https://www.figma.com/design/${FILE_KEY}`, FILE_KEY),
    /file link/,
  );
});

test("assertComponentNodeUrl rejects a different file", () => {
  assert.throws(
    () =>
      assertComponentNodeUrl(
        "https://www.figma.com/design/OtherFileKey00000000?node-id=1-2",
        FILE_KEY,
      ),
    /different Figma file/,
  );
});

test("validateComponentNodeUrl returns an error string instead of throwing", () => {
  const error = validateComponentNodeUrl(
    `https://www.figma.com/design/${FILE_KEY}`,
    FILE_KEY,
  );
  assert.match(error ?? "", /file link/);
  assert.equal(
    validateComponentNodeUrl(
      `https://www.figma.com/design/${FILE_KEY}?node-id=9-8`,
      FILE_KEY,
    ),
    undefined,
  );
});

test("toFigmaNodeUrl writes hyphenated node-id query", () => {
  assert.equal(
    toFigmaNodeUrl(FILE_KEY, "12:34"),
    `https://www.figma.com/design/${FILE_KEY}?node-id=12-34`,
  );
});
