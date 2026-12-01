import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button.component";

describe("Button", () => {
  it("renders label and defaults to type button", () => {
    render(<Button>Save</Button>);
    const control = screen.getByRole("button", { name: "Save" });
    expect(control).toHaveAttribute("type", "button");
    expect(control).toHaveClass("bg-background-brand-default");
  });

  it("maps disabled to the native disabled attribute", () => {
    render(<Button disabled>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("applies outline type styles", () => {
    render(
      <Button type="outline" size="md">
        Outline
      </Button>,
    );
    const control = screen.getByRole("button", { name: "Outline" });
    expect(control).toHaveClass("border-border-default-tertiary");
    expect(control).toHaveClass("h-10");
  });

  it("uses pill radius for rounded types", () => {
    render(<Button type="brandRounded">Pill</Button>);
    expect(screen.getByRole("button", { name: "Pill" })).toHaveClass("rounded-full");
  });

  it("forwards click handlers", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Click</Button>);
    await user.click(screen.getByRole("button", { name: "Click" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders optional icons without replacing the label", () => {
    render(
      <Button iconLeft={<span data-testid="left-icon" />} iconRight={<span data-testid="right-icon" />}>
        Label
      </Button>,
    );
    expect(screen.getByTestId("left-icon")).toBeInTheDocument();
    expect(screen.getByTestId("right-icon")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Label" })).toBeInTheDocument();
  });
});
