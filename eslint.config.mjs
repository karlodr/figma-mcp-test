import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";
import storybook from "eslint-plugin-storybook";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  ...storybook.configs["flat/recommended"],
  {
    // Full jsx-a11y recommended set (Next only enables a few). The plugin itself
    // is already registered by eslint-config-next, so only the rules are added.
    files: ["src/**/*.tsx"],
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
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
