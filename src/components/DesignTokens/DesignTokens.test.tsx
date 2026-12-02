import { readFileSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { expectNoA11yViolations } from "@/test/a11y";
import { parseTokensCss, toCssLength } from "@/utils/parse-tokens-css";

import { DesignTokens } from "./DesignTokens.component";

vi.mock("@/styles/tokens.css?raw", () => ({
  default: readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8"),
}));

const EMPTY_CSS = "/* No tokens yet. Export variables and styles with the Figma plugin, then run /sync-tokens. */\n";

const SAMPLE_CSS = `
/* Synced from Figma: Example System */
:root {
  /* Primitive: Color */
  --primitive-green-500: #4EA32D;
  /* Spacing */
  --spacing-4: 4px;
}
@layer base {
  :root {
    --background: var(--color-neutral-white);
    --foreground: var(--color-neutral-900);
  }
}
@theme {
  --color-brand-500: var(--primitive-green-500);
}
@utility text-heading-2xl {
  @apply font-sans text-28 leading-36 -tracking-1;
}
.dark {
  --background: var(--color-neutral-900);
}
`;

describe("toCssLength", () => {
  it("adds px to bare numbers so line-height is not treated as a multiplier", () => {
    expect(toCssLength("28")).toBe("28px");
    expect(toCssLength("28px")).toBe("28px");
    expect(toCssLength("-1")).toBe("-1px");
  });
});

describe("parseTokensCss", () => {
  it("groups variables by section comments", () => {
    const parsed = parseTokensCss(SAMPLE_CSS);

    expect(parsed.sourceComment).toBe("Example System");
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0]?.title).toBe("Primitive: Color");
    expect(parsed.sections[1]?.tokens[0]?.name).toBe("--spacing-4");
    expect(parsed.baseTokens[0]?.name).toBe("--background");
    expect(parsed.themeMappings[0]?.name).toBe("--color-brand-500");
    expect(parsed.typographyUtilities[0]?.name).toBe("text-heading-2xl");
    expect(parsed.modes).toEqual(["dark"]);
  });
});

describe("DesignTokens", () => {
  it("renders every section of a synced token set", async () => {
    const { container } = render(<DesignTokens css={SAMPLE_CSS} />);

    expect(screen.getByRole("heading", { name: /design tokens from figma/i })).toBeInTheDocument();
    expect(screen.getAllByText(/src\/styles\/tokens.css/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/^Total$/i)).toBeInTheDocument();
    expect(screen.getByText(/Shadcn aliases/i)).toBeInTheDocument();
    expect(screen.getByText(/Typography utilities/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /no tokens yet/i })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("explains how to sync when there are no tokens yet", async () => {
    const { container } = render(<DesignTokens css={EMPTY_CSS} />);

    expect(screen.getByRole("heading", { name: /no tokens yet/i })).toBeInTheDocument();
    expect(screen.getByText("/sync-tokens")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
