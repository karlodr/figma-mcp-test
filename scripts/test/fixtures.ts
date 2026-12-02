/**
 * A sample token set (an earlier Figma export) for script tests. The template
 * itself ships with no tokens, so tests that need a realistic design system
 * load this one instead of the repo's tokens/.
 */
import { join } from "node:path";

import { buildTokensCss, loadConfig, loadTokens } from "../tokens/build.js";

export const FIXTURE_TOKENS = join(import.meta.dirname, "fixtures/tokens");

export const fixtureConfig = () => loadConfig(FIXTURE_TOKENS);

export async function fixtureTokens() {
  return loadTokens(await fixtureConfig(), FIXTURE_TOKENS);
}

export async function fixtureTokensCss() {
  return buildTokensCss(await fixtureConfig(), FIXTURE_TOKENS);
}
