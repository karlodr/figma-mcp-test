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
