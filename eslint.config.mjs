import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import storybook from "eslint-plugin-storybook";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  ...storybook.configs["flat/recommended"],
  {
    // Figma plugin sandbox: plain JS with Figma globals, no build step.
    files: ["figma-plugin/**/*.js"],
    languageOptions: {
      globals: { figma: "readonly", __html__: "readonly" },
    },
  },
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "storybook-static/**",
      "coverage/**",
      ".cache/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
