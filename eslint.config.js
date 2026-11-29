// ESLint(2026-11-30)。型チェック(tsc)に加えて、型では見つからない書き方の誤りを CI で止める。
// 決まりは推奨の組み合わせ(@eslint/js・typescript-eslint・React の hooks)を土台にして、
// このリポジトリの書き方に合わせて少しだけ変えている(変えた理由は各行に)。
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "dist/**",
      "dev-dist/**",
      "storybook-static/**",
      "coverage/**",
      "public/**",
      "docs/**",
      "md/**",
      "artifacts/**",
      "_to_delete/**",
      "Claude outputs/**",
      "node_modules.nosync/**",
      ".wt-*/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["api/**/*.ts", "*.config.{js,ts}"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // 開発用の道具と画面のテスト。Node で動くが、Playwright の page.evaluate(…) の中身はブラウザで動くので、両方を許す。
    files: ["scripts/**/*.{js,mjs}", "e2e/**/*.{ts,mjs}"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // テストでは、わざと形の合わない値を渡して確かめることがあるので any を許す。
    files: ["**/*.test.{ts,tsx}", "**/__tests__/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    rules: {
      // 日本語の文章には全角の空白(U+3000)を普通に使う。文字列・コメント・JSX の文・正規表現の中は許す。
      "no-irregular-whitespace": ["error", { skipStrings: true, skipComments: true, skipRegExps: true, skipTemplates: true, skipJSXText: true }],
      // メールの本文や表示名から制御文字を取り除く正規表現を、わざと書いている(src/lib/gmail.ts など)。
      "no-control-regex": "off",
      // 使わない引数・変数は「_」で始めれば許す(コールバックの形を合わせるために受け取るだけの引数があるため)。
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
    },
  },
);
