import type { Preview } from "@storybook/react";
import "../src/app/globals.css";

const preview: Preview = {
  parameters: {
    controls: { matchers: { color: /(background|color)$/i, date: /Date$/i } },
    backgrounds: {
      default: "page",
      values: [
        { name: "page", value: "var(--surface-page, #ffffff)" },
        { name: "canvas", value: "var(--surface-l1, #f3f3f3)" },
      ],
    },
  },
};

export default preview;
