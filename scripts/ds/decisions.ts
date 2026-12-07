/**
 * Reads design/decisions.md (the design decisions log the skills keep).
 * Entries are "## <date> · <scope> · <topic>" headings; an open question has "**Status:** open".
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
export const DECISIONS_FILE = "design/decisions.md";

export type Decision = { date: string; scope: string; topic: string; open: boolean; body: string };

export function parseDecisions(markdown: string): Decision[] {
  const withoutComments = markdown.replace(/<!--[\s\S]*?-->/g, "");
  const entries: Decision[] = [];
  const parts = withoutComments.split(/^## /m).slice(1);
  for (const part of parts) {
    const [heading = "", ...rest] = part.split("\n");
    const [date = "", scope = "", ...topic] = heading.split("·").map((s) => s.trim());
    const body = rest.join("\n").trim();
    entries.push({ date, scope, topic: topic.join(" · "), open: /\*\*Status:\*\*\s*open/i.test(body), body });
  }
  return entries;
}

export async function readDecisions(root = ROOT): Promise<Decision[]> {
  const markdown = await readFile(join(root, DECISIONS_FILE), "utf8").catch(() => "");
  return parseDecisions(markdown);
}
