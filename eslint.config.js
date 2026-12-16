import js from "@eslint/js";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

const vitestGlobals = {
  test: "readonly",
  expect: "readonly",
  describe: "readonly",
  it: "readonly",
  beforeEach: "readonly",
  afterEach: "readonly",
  vi: "readonly",
};

export default [
  {
    ignores: [
      "**/node_modules/**",
      "client/build/**",
      "client/.react-router/**",
      "coverage/**",
      "tmp/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["client/**/*.{js,jsx}"],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { react, "react-hooks": reactHooks },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat["jsx-runtime"].rules,
      "react/prop-types": "off",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["client/tests/**/*.{js,jsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...vitestGlobals },
    },
  },
  {
    files: ["server/**/*.js"],
    languageOptions: { globals: globals.node },
  },
];
