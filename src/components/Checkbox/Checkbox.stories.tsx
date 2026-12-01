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
