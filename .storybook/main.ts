import type { StorybookConfig } from "@storybook/react-vite";

// 部品を1つずつ確かめる Storybook(2026-11-28 に入れた)。`npm run storybook` で開く。
// アプリ本体の作り(vite build)には入らない。
const config: StorybookConfig = {
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  framework: { name: "@storybook/react-vite", options: {} },
  // 本体の vite.config.ts の PWA(Service Worker)は Storybook では要らないので外す。
  viteFinal: async (cfg) => {
    cfg.plugins = (cfg.plugins ?? []).flat().filter((p) => !(p && typeof p === "object" && "name" in p && String(p.name).startsWith("vite-plugin-pwa")));
    return cfg;
  },
};
export default config;
