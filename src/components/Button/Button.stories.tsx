import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Button, type ButtonType } from "./Button.component";

const meta = {
  title: "Components/Button",
  component: Button,
  tags: ["autodocs"],
  argTypes: {
    type: {
      control: "select",
      options: [
        "brand",
        "brandRounded",
        "mono",
        "monoRounded",
        "outline",
        "outlineRounded",
        "transparent",
        "transparentRounded",
        "inverse",
        "inverseRounded",
        "inverseOutline",
        "inverseOutlineRounded",
      ] satisfies ButtonType[],
    },
    size: { control: "select", options: ["sm", "md", "lg"] },
    disabled: { control: "boolean" },
  },
  args: {
    children: "Button",
    type: "brand",
    size: "lg",
    disabled: false,
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Brand: Story = {};

export const Outline: Story = {
  args: { type: "outline" },
};

export const WithIcons: Story = {
  args: {
    iconLeft: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
        <path
          d="M10 4L6 8L10 12"
          stroke="currentColor"
          strokeWidth="1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
    iconRight: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
        <path
          d="M6 4L10 8L6 12"
          stroke="currentColor"
          strokeWidth="1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
};

export const Sizes: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-4">
      <Button {...args} size="sm">
        Small
      </Button>
      <Button {...args} size="md">
        Medium
      </Button>
      <Button {...args} size="lg">
        Large
      </Button>
    </div>
  ),
};

export const Types: Story = {
  render: (args) => (
    <div className="flex max-w-3xl flex-col gap-8">
      <div className="flex flex-wrap gap-3">
        <Button {...args} type="brand" />
        <Button {...args} type="outline" />
        <Button {...args} type="mono" />
        <Button {...args} type="transparent" />
        <Button {...args} type="brandRounded" />
        <Button {...args} type="outlineRounded" />
      </div>
      <div className="flex flex-wrap gap-3 rounded-md bg-background-mono-default p-6">
        <Button {...args} type="inverse" />
        <Button {...args} type="inverseRounded" />
        <Button {...args} type="inverseOutline" />
        <Button {...args} type="inverseOutlineRounded" />
      </div>
    </div>
  ),
};

export const Disabled: Story = {
  args: { disabled: true },
};
