import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

/** 单文件行数硬上限；常规文件控制在 500 行以内。 */
const MAX_FILE_LINES = 1000;
/** 单个函数的认知复杂度上限，超过就该拆。 */
const MAX_COGNITIVE_COMPLEXITY = 15;
/** 字面量里的 Tailwind 任意值：[12px]、[var(--x)]。 */
const ARBITRARY_TAILWIND = "/\\[[0-9.]+px\\]|\\[var\\(--/";
const ARBITRARY_TAILWIND_MESSAGE =
  "不写 Tailwind 任意值：用现有刻度，或先在 src/styles/index.css 的 @theme 里定义 token。";

export default tseslint.config(
  { ignores: [".tool", "dist", "coverage", "node_modules", "public"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "mock/**/*.{ts,tsx}", "test/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 2022,
      sourceType: "module",
      globals: globals.browser,
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportDeclaration[source.value='react'][importKind='value'] > ImportSpecifier",
          message: "用命名空间写法：import * as React，再写 React.useState；类型用 import type。",
        },
        { selector: `Literal[value=${ARBITRARY_TAILWIND}]`, message: ARBITRARY_TAILWIND_MESSAGE },
        {
          selector: `TemplateElement[value.raw=${ARBITRARY_TAILWIND}]`,
          message: ARBITRARY_TAILWIND_MESSAGE,
        },
      ],
    },
  },
  {
    files: ["scripts/**/*.mjs", "*.config.{js,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    plugins: { sonarjs },
    rules: {
      curly: "error",
      "no-nested-ternary": "error",
      "max-lines": ["error", { max: MAX_FILE_LINES }],
      "sonarjs/cognitive-complexity": ["error", MAX_COGNITIVE_COMPLEXITY],
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
);
