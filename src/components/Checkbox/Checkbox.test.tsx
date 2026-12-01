import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { expectNoA11yViolations } from "@/test/a11y";

import { Checkbox } from "./Checkbox.component";

describe("Checkbox", () => {
  it("is a checkbox named by its label", () => {
    render(<Checkbox label="Subscribe" />);
    const box = screen.getByRole("checkbox", { name: "Subscribe" });
    expect(box).not.toBeChecked();
    expect(box).toHaveClass("size-20");
  });

  it("toggles with a click on the label and with the Space key", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Checkbox label="Subscribe" onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole("checkbox", { name: "Subscribe" });

    await user.click(screen.getByText("Subscribe"));
    expect(box).toBeChecked();

    box.focus();
    await user.keyboard(" ");
    expect(box).not.toBeChecked();
    expect(onCheckedChange).toHaveBeenNthCalledWith(1, true);
    expect(onCheckedChange).toHaveBeenNthCalledWith(2, false);
  });

  it("supports the indeterminate state", () => {
    render(<Checkbox label="Select all" checked="indeterminate" />);
    expect(screen.getByRole("checkbox", { name: "Select all" })).toHaveAttribute("aria-checked", "mixed");
  });

  it("uses the native disabled attribute", async () => {
    const user = userEvent.setup();
    render(<Checkbox label="Locked" disabled />);
    const box = screen.getByRole("checkbox", { name: "Locked" });
    expect(box).toBeDisabled();
    await user.click(box);
    expect(box).not.toBeChecked();
  });

  it("keeps disabled + checked out of the brand fill", () => {
    render(<Checkbox label="Locked on" disabled defaultChecked />);
    const box = screen.getByRole("checkbox", { name: "Locked on" });
    expect(box).toBeChecked();
    expect(box).toHaveClass("enabled:aria-checked:bg-background-brand-default", "disabled:bg-background-disabled-disabled");
    expect(box).not.toHaveClass("aria-checked:bg-background-brand-default");
  });

  it("accepts aria-label when there is no visible label", () => {
    render(<Checkbox aria-label="Select row" />);
    expect(screen.getByRole("checkbox", { name: "Select row" })).toBeInTheDocument();
  });

  it("applies the size variant and merges className", () => {
    render(<Checkbox aria-label="Small" size="sm" className="custom" />);
    const box = screen.getByRole("checkbox", { name: "Small" });
    expect(box).toHaveClass("size-16", "custom");
  });

  it("submits its value inside a form", () => {
    render(
      <form aria-label="Prefs">
        <Checkbox label="Newsletter" name="newsletter" value="yes" defaultChecked />
      </form>,
    );
    const form = screen.getByRole("form", { name: "Prefs" }) as HTMLFormElement;
    expect(new FormData(form).get("newsletter")).toBe("yes");
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <div>
        <Checkbox label="Labelled" />
        <Checkbox aria-label="Icon only" defaultChecked />
      </div>,
    );
    await expectNoA11yViolations(container);
  });
});
