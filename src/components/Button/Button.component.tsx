import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/utils/cn";

const buttonVariants = cva(
  [
    "inline-flex shrink-0 items-center justify-center gap-2",
    "font-medium transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-default-tertiary focus-visible:ring-offset-2",
    "disabled:pointer-events-none disabled:cursor-not-allowed",
  ],
  {
    variants: {
      variant: {
        brand: [
          "bg-background-brand-default text-primary-foreground",
          "hover:bg-background-brand-default-hover",
          "active:bg-background-brand-default-pressed",
          "disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        brandRounded: [
          "bg-background-brand-default text-primary-foreground",
          "hover:bg-background-brand-default-hover",
          "active:bg-background-brand-default-pressed",
          "disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        mono: [
          "bg-background-mono-default text-primary-foreground",
          "hover:bg-background-mono-default-hover",
          "active:bg-background-mono-default-pressed",
          "disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        monoRounded: [
          "bg-background-mono-default text-primary-foreground",
          "hover:bg-background-mono-default-hover",
          "active:bg-background-mono-default-pressed",
          "disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        outline: [
          "border border-border-default-tertiary bg-background text-content-default-default",
          "hover:bg-background-default-default-hover",
          "active:bg-background-default-default-pressed",
          "disabled:border-border-disabled-disabled disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        outlineRounded: [
          "border border-border-default-tertiary bg-background text-content-default-default",
          "hover:bg-background-default-default-hover",
          "active:bg-background-default-default-pressed",
          "disabled:border-border-disabled-disabled disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        transparent: [
          "bg-transparent text-content-default-default",
          "hover:bg-background-default-default-hover",
          "active:border active:border-border-default-tertiary",
          "disabled:border disabled:border-border-disabled-disabled disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        transparentRounded: [
          "bg-transparent text-content-default-default",
          "hover:bg-background-default-default-hover",
          "active:border active:border-border-default-tertiary",
          "disabled:border disabled:border-border-disabled-disabled disabled:bg-background-disabled-disabled disabled:text-content-disabled-disabled",
        ],
        inverse: [
          "bg-background text-content-default-default",
          "hover:bg-background-default-default-hover",
          "active:bg-background-default-default-pressed",
          "disabled:bg-background-mono-default-hover disabled:text-content-default-tertiary",
        ],
        inverseRounded: [
          "bg-background text-content-default-default",
          "hover:bg-background-default-default-hover",
          "active:bg-background-default-default-pressed",
          "disabled:bg-background-mono-default-hover disabled:text-content-default-tertiary",
        ],
        inverseOutline: [
          "border border-background bg-transparent text-primary-foreground",
          "hover:bg-background hover:text-content-default-default",
          "active:bg-background active:text-content-default-default",
          "disabled:border-border-default-secondary disabled:text-content-default-tertiary",
        ],
        inverseOutlineRounded: [
          "border border-background bg-transparent text-primary-foreground",
          "hover:bg-background hover:text-content-default-default",
          "active:bg-background active:text-content-default-default",
          "disabled:border-border-default-secondary disabled:text-content-default-tertiary",
        ],
      },
      size: {
        sm: "h-8 px-2 text-12 leading-16",
        md: "h-10 px-2 text-14 leading-20",
        lg: "h-12 px-4 py-2 text-16 leading-24",
      },
      shape: {
        default: "rounded-sm",
        rounded: "rounded-full",
      },
    },
    defaultVariants: {
      variant: "brand",
      size: "lg",
      shape: "default",
    },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

export type ButtonProps = {
  /** Figma `Type` variant (Brand, Outline, Inverse Outline Rounded, …). */
  variant?: ButtonVariant;
  /** Figma `Size` variant. */
  size?: ButtonSize;
  /** Leading icon slot (Figma `IconLeft`). */
  iconLeft?: ReactNode;
  /** Trailing icon slot (Figma `IconRight`). */
  iconRight?: ReactNode;
  children?: ReactNode;
  className?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>;

function resolveShape(variant: ButtonVariant): "default" | "rounded" {
  return variant.endsWith("Rounded") ? "rounded" : "default";
}

export function Button({
  variant = "brand",
  type = "button",
  size = "lg",
  iconLeft,
  iconRight,
  children = "Button",
  className,
  disabled,
  ...props
}: ButtonProps) {
  const shape = resolveShape(variant);

  return (
    <button
      type={type}
      disabled={disabled}
      className={cn(buttonVariants({ variant, size, shape }), className)}
      {...props}
    >
      {iconLeft ? (
        <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center">
          {iconLeft}
        </span>
      ) : null}
      <span className="truncate">{children}</span>
      {iconRight ? (
        <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center">
          {iconRight}
        </span>
      ) : null}
    </button>
  );
}

export { buttonVariants };
