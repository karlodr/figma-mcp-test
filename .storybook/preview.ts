import type { Preview } from "@storybook/nextjs-vite";
import "../src/app/globals.css";

const preview: Preview = {
  tags: ["autodocs"],
  parameters: {
    // axe-core checks in the "Accessibility" panel. "error" makes violations fail
    // Storybook test runs; switch a story to "todo" only with a written reason.
    a11y: { test: "error" },
    docs: {
      toc: true,
      canvas: { sourceState: "shown" },
    },
    controls: {
      expanded: true,
      matchers: { color: /(background|color)$/i, date: /Date$/i },
    },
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
