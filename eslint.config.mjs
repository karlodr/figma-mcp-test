import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import storybook from "eslint-plugin-storybook";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  ...storybook.configs["flat/recommended"],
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
