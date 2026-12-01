import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { DesignTokens } from "./DesignTokens.component";

const meta = {
  title: "Foundations/Variables",
  component: DesignTokens,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    backgrounds: { default: "page" },
    docs: {
      description: {
        component:
          "Visual catalog of all Figma variables synced to `src/styles/tokens.css`, grouped by collection.",
      },
    },
  },
} satisfies Meta<typeof DesignTokens>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AllVariables: Story = {};
