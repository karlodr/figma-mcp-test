# Reference: a Radix-based component (Checkbox)

Copy this structure for any interactive widget (checkbox, switch, radio group, select, tabs, dialog, popover, tooltip, menu, accordion…):
- `"use client"`.
- Radix does the behaviour and ARIA (`radix-ui`).
- cva and token utilities do the look.
- Radix states are styled with `aria-*:` and `data-[state=…]:` variants.
- `enabled:` goes in front of interactive colours, so a disabled control stays grey.

The token class names below are examples from an earlier design system. Use the client's tokens from `pnpm ds:spec <Name>` and `src/styles/tokens.css` instead.

## Checkbox.component.tsx
```tsx
"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { Check, Minus } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { useId, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/utils/cn";

/**
 * Reference pattern for interactive components: behaviour and ARIA come from a
 * Radix primitive (`radix-ui`), styling comes from our token utilities.
 * Radix sets `aria-checked` and `data-state`, so states are styled with the
 * `aria-checked:` and `data-[state=…]:` variants.
 */
const checkboxVariants = cva(
  [
    "peer inline-flex shrink-0 items-center justify-center rounded-sm border transition-colors",
    "border-border-default-tertiary bg-background text-primary-foreground",
    // enabled: keeps the brand fill off disabled boxes, so disabled + checked stays grey.
    "enabled:hover:border-border-brand-default",
    "enabled:aria-checked:border-border-brand-default enabled:aria-checked:bg-background-brand-default",
    "enabled:data-[state=indeterminate]:border-border-brand-default enabled:data-[state=indeterminate]:bg-background-brand-default",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-default-tertiary focus-visible:ring-offset-2",
    "disabled:cursor-not-allowed disabled:border-border-disabled-disabled disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
  ],
  {
    variants: {
      size: {
        sm: "size-16",
        md: "size-20",
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

export type CheckboxSize = NonNullable<VariantProps<typeof checkboxVariants>["size"]>;

export type CheckboxProps = ComponentProps<typeof CheckboxPrimitive.Root> & {
  /** Box size. */
  size?: CheckboxSize;
  /** Visible label. Without it, pass `aria-label` or point a `<label htmlFor>` at `id`. */
  label?: ReactNode;
};

export function Checkbox({ size = "md", label, id, className, ...props }: CheckboxProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;

  const control = (
    <CheckboxPrimitive.Root
      id={controlId}
      className={cn(checkboxVariants({ size }), className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="group flex items-center justify-center">
        <Check aria-hidden className="size-full group-data-[state=indeterminate]:hidden" strokeWidth={3} />
        <Minus aria-hidden className="hidden size-full group-data-[state=indeterminate]:block" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );

  if (!label) return control;

  return (
    <span className="inline-flex items-center gap-8">
      {control}
      <label
        htmlFor={controlId}
        className="text-label-m text-content-default-default peer-disabled:cursor-not-allowed peer-disabled:text-content-disabled-disabled"
      >
        {label}
      </label>
    </span>
  );
}

export { checkboxVariants };
```

## Checkbox.test.tsx
```tsx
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
```

## Checkbox.stories.tsx
```tsx
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Checkbox } from "./Checkbox.component";

const meta = {
  title: "Components/Checkbox",
  component: Checkbox,
  tags: ["autodocs"],
  argTypes: {
    size: { control: "select", options: ["sm", "md"] },
    checked: { control: "select", options: [false, true, "indeterminate"] },
    disabled: { control: "boolean" },
  },
  args: {
    label: "Accept terms and conditions",
  },
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Checked: Story = { args: { defaultChecked: true } };

export const Indeterminate: Story = { args: { checked: "indeterminate" } };

export const Disabled: Story = { args: { disabled: true } };

export const WithoutVisibleLabel: Story = {
  args: { label: undefined, "aria-label": "Select row" },
};

export const AllVariants: Story = {
  render: () => (
    <div className="flex flex-col gap-16">
      {(["sm", "md"] as const).map((size) => (
        <div key={size} className="flex flex-wrap gap-24">
          <Checkbox size={size} label={`${size} unchecked`} />
          <Checkbox size={size} label={`${size} checked`} defaultChecked />
          <Checkbox size={size} label={`${size} indeterminate`} checked="indeterminate" />
          <Checkbox size={size} label={`${size} disabled`} disabled />
          <Checkbox size={size} label={`${size} disabled checked`} disabled defaultChecked />
        </div>
      ))}
    </div>
  ),
};
```
