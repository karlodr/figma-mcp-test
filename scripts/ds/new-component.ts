/**
 * pnpm ds:new <Name> [--element button|a|span|div|…]
 *
 * Creates src/components/<Name>/ with the required files (component, stories,
 * tests, usage docs, index) and adds the export to src/components/index.ts. The skeleton
 * passes typecheck, tests and ds:audit, so the agent only fills in the design.
 */
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "../..");

const ELEMENT_TYPES: Record<string, string> = {
  button: "HTMLButtonElement",
  a: "HTMLAnchorElement",
  span: "HTMLSpanElement",
  div: "HTMLDivElement",
  p: "HTMLParagraphElement",
  label: "HTMLLabelElement",
  input: "HTMLInputElement",
  section: "HTMLElement",
  nav: "HTMLElement",
};

const ATTRIBUTE_TYPES: Record<string, string> = {
  button: "ButtonHTMLAttributes",
  a: "AnchorHTMLAttributes",
  label: "LabelHTMLAttributes",
  input: "InputHTMLAttributes",
};

export type ScaffoldFile = { path: string; content: string };

export function scaffoldFiles(name: string, element = "div"): ScaffoldFile[] {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
    throw new Error(`"${name}" must be PascalCase, e.g. Badge or IconButton.`);
  }
  const elementType = ELEMENT_TYPES[element];
  if (!elementType) {
    throw new Error(`Unsupported element "${element}". Use one of: ${Object.keys(ELEMENT_TYPES).join(", ")}.`);
  }
  const attributes = ATTRIBUTE_TYPES[element] ?? "HTMLAttributes";
  const camel = name.charAt(0).toLowerCase() + name.slice(1);
  const isButton = element === "button";
  const dir = `src/components/${name}`;

  const component = `import { cva, type VariantProps } from "class-variance-authority";
import type { ${attributes} } from "react";

import { cn } from "@/utils/cn";

// Base classes + variants. Use token utilities only (see src/styles/tokens.css).
const ${camel}Variants = cva("inline-flex items-center", {
  variants: {
    variant: {
      default: "",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

export type ${name}Variant = NonNullable<VariantProps<typeof ${camel}Variants>["variant"]>;

export type ${name}Props = ${attributes}<${elementType}> &
  VariantProps<typeof ${camel}Variants>;

export function ${name}({ variant, className, ${isButton ? 'type = "button", ' : ""}...props }: ${name}Props) {
  return <${element} ${isButton ? "type={type} " : ""}className={cn(${camel}Variants({ variant }), className)} {...props} />;
}

export { ${camel}Variants };
`;

  const stories = `import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { ${name} } from "./${name}.component";

const meta = {
  title: "Components/${name}",
  component: ${name},
  tags: ["autodocs"],
  args: {
    children: "${name}",
  },
} satisfies Meta<typeof ${name}>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
`;

  const test = `import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoA11yViolations } from "@/test/a11y";

import { ${name} } from "./${name}.component";

describe("${name}", () => {
  it("renders its children", () => {
    render(<${name}>Hello</${name}>);
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  it("merges a custom className", () => {
    render(<${name} className="custom">Hello</${name}>);
    expect(screen.getByText("Hello")).toHaveClass("custom");
  });

  it("has no axe violations", async () => {
    const { container } = render(<${name}>Hello</${name}>);
    await expectNoA11yViolations(container);
  });
});
`;

  // Usage docs. Attached to the stories with <Meta of>, so they replace the autodocs page.
  // /component fills the sections from the Figma description (ds:spec shows it).
  const docs = `import { Canvas, Controls, Meta } from "@storybook/addon-docs/blocks";

import * as Stories from "./${name}.stories";

<Meta of={Stories} />

# ${name}

One or two sentences: what ${name} is for.

<Canvas of={Stories.Default} />

<Controls />

## When to use

- …

## When not to use

- …

## Do and don't

| Do | Don't |
|---|---|
| … | … |

## Accessibility

- Keyboard and screen reader behaviour.
`;

  const index = `export {
  ${name},
  ${camel}Variants,
  type ${name}Props,
  type ${name}Variant,
} from "./${name}.component";
`;

  return [
    { path: `${dir}/${name}.component.tsx`, content: component },
    { path: `${dir}/${name}.stories.tsx`, content: stories },
    { path: `${dir}/${name}.test.tsx`, content: test },
    { path: `${dir}/${name}.mdx`, content: docs },
    { path: `${dir}/index.ts`, content: index },
  ];
}

/** Adds `export * from "./Name"` style line to the barrel, keeping exports sorted. */
export function addToBarrel(barrel: string, name: string): string {
  const line = `export * from "./${name}";`;
  if (barrel.includes(`"./${name}"`)) return barrel;
  // Drop the empty-barrel placeholder once a real export exists.
  const lines = barrel.trimEnd().split("\n").filter((l) => l.trim() !== "export {};");
  const exportLines = lines.filter((l) => l.startsWith("export "));
  const header = lines.filter((l) => !l.startsWith("export "));
  const sorted = [...exportLines, line].sort((a, b) => {
    const key = (l: string) => l.match(/"\.\/(\w+)"/)?.[1] ?? l;
    return key(a).localeCompare(key(b));
  });
  return `${[...header, ...sorted].join("\n")}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const name = args.find((a) => !a.startsWith("--"));
  const elementIndex = args.indexOf("--element");
  const element = elementIndex >= 0 ? args[elementIndex + 1] : "div";
  if (!name) throw new Error("Usage: pnpm ds:new <Name> [--element button|a|span|div|…]");

  const files = scaffoldFiles(name, element);
  const dir = join(ROOT, "src/components", name);
  if (await access(dir).then(() => true, () => false)) {
    throw new Error(`src/components/${name} already exists.`);
  }

  await mkdir(dir, { recursive: true });
  for (const file of files) await writeFile(join(ROOT, file.path), file.content);

  const barrelPath = join(ROOT, "src/components/index.ts");
  await writeFile(barrelPath, addToBarrel(await readFile(barrelPath, "utf8"), name));

  console.log(`✓ Created src/components/${name}/ (${files.length} files) and exported it from src/components/index.ts`);
}

if (import.meta.filename === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
