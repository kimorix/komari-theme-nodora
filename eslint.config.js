import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

/** 单文件行数硬上限；常规文件控制在 500 行以内。 */
const MAX_FILE_LINES = 1000;
/** 单个函数的认知复杂度上限，超过就该拆。 */
const MAX_COGNITIVE_COMPLEXITY = 15;

export default tseslint.config(
  { ignores: ["dist", "coverage", "node_modules", "public"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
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
