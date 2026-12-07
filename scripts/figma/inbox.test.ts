import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { applyInbox, describeExport, normalizeExportName, scanInbox } from "./inbox.js";

const dirs: string[] = [];
after(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

test("normalizeExportName understands browser duplicates and ignores other files", () => {
  assert.deepEqual(normalizeExportName("colors.tokens.json"), { name: "colors.tokens.json", kind: "tokens" });
  assert.deepEqual(normalizeExportName("colors.tokens (1).json"), { name: "colors.tokens.json", kind: "tokens" });
  assert.deepEqual(normalizeExportName("Button (2).figma.png"), { name: "Button.figma.png", kind: "image" });
  assert.deepEqual(normalizeExportName("Button.figma.json"), { name: "Button.figma.json", kind: "spec" });
  assert.equal(normalizeExportName("report.json"), null);
  assert.equal(normalizeExportName("photo.png"), null);
});

test("describeExport validates the content", () => {
  assert.deepEqual(describeExport("tokens", Buffer.from('{"colors":{}}')), { ok: true, detail: "collection colors" });
  assert.equal(describeExport("tokens", Buffer.from("{")).ok, false);
  assert.equal(describeExport("spec", Buffer.from('{"name":"Button","sets":[{}]}')).detail, "component Button, 1 set(s)");
  assert.equal(describeExport("spec", Buffer.from('{"name":"Button"}')).ok, false);
  assert.equal(describeExport("image", PNG).ok, true);
  assert.equal(describeExport("image", Buffer.from("nope")).ok, false);
});

test("scan picks the newest copy, compares with the project, skips old files; apply copies new/changed only", async () => {
  const downloads = await mkdtemp(join(tmpdir(), "inbox-dl-"));
  const root = await mkdtemp(join(tmpdir(), "inbox-root-"));
  dirs.push(downloads, root);
  await mkdir(join(root, "tokens"), { recursive: true });
  await writeFile(join(root, "tokens/spacing.tokens.json"), '{"spacing":{}}');

  const now = Date.now();
  const put = async (name: string, content: string | Buffer, hoursAgo: number) => {
    await writeFile(join(downloads, name), content);
    const t = new Date(now - hoursAgo * 3600_000);
    await utimes(join(downloads, name), t, t);
  };
  await put("colors.tokens.json", '{"colors":{"a":1}}', 5);
  await put("colors.tokens (1).json", '{"colors":{"a":2}}', 1); // newer duplicate wins
  await put("spacing.tokens.json", '{"spacing":{}}', 1); // same as the project
  await put("old.tokens.json", '{"old":{}}', 500); // too old
  await put("Button.figma.json", '{"name":"Button","sets":[]}', 1);
  await put("Button.figma.png", PNG, 1);
  await put("broken.tokens.json", "{", 1);

  const items = await scanInbox(downloads, { root, now });
  assert.deepEqual(
    items.map((i) => [i.name, i.state]),
    [
      ["broken.tokens.json", "invalid"],
      ["Button.figma.json", "new"],
      ["Button.figma.png", "new"],
      ["colors.tokens.json", "new"],
      ["spacing.tokens.json", "same"],
    ],
  );
  assert.ok(items.find((i) => i.name === "colors.tokens.json")?.source.endsWith("colors.tokens (1).json"));

  const copied = await applyInbox(items);
  assert.deepEqual(copied.map((c) => c.name), ["Button.figma.json", "Button.figma.png", "colors.tokens.json"]);
  assert.equal(await readFile(join(root, "tokens/colors.tokens.json"), "utf8"), '{"colors":{"a":2}}');
  assert.ok(await readFile(join(root, "design/components/Button.figma.png")));
  await assert.rejects(readFile(join(root, "tokens/broken.tokens.json")));
});
