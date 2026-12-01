/**
 * Accessibility assertion for component tests.
 *
 *   await expectNoA11yViolations(container);
 *
 * Runs axe-core (the engine behind Storybook's a11y addon) on the rendered DOM.
 * jsdom has no layout, so rules that need real rendering (color contrast) are
 * off here; Storybook's a11y panel checks those in a real browser.
 */
import axe, { type Result, type RunOptions } from "axe-core";
import { expect } from "vitest";

const JSDOM_RULES: RunOptions["rules"] = {
  "color-contrast": { enabled: false },
  // A component rendered on its own is not a full page.
  region: { enabled: false },
};

function describeViolation(violation: Result): string {
  const targets = violation.nodes.map((node) => `    ${node.target.join(" ")}`).join("\n");
  return `  [${violation.impact ?? "?"}] ${violation.id}: ${violation.help}\n${targets}\n    ${violation.helpUrl}`;
}

export async function expectNoA11yViolations(
  container: Element,
  rules: RunOptions["rules"] = {},
): Promise<void> {
  const results = await axe.run(container, { rules: { ...JSDOM_RULES, ...rules } });
  const report = results.violations.map(describeViolation).join("\n");
  expect(results.violations, `Accessibility violations:\n${report}`).toHaveLength(0);
}
