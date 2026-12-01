import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Checkbox } from "@/components/Checkbox";

import { expectNoA11yViolations } from "./a11y";

describe("expectNoA11yViolations", () => {
  it("passes for accessible markup", async () => {
    const { container } = render(<button type="button">Save</button>);
    await expectNoA11yViolations(container);
  });

  it("fails for an icon-only control without a name", async () => {
    const { container } = render(<Checkbox />);
    await expect(expectNoA11yViolations(container)).rejects.toThrow(/button-name|aria-toggle-field-name|label/);
  });
});
