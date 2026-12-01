/**
 * デザイントークン(色)の書き出し(2026-12-02、Style Dictionary)。
 * X の @e1genqq「UI/UX design studio in 100% free 21 repos」の 03 を取り入れた。
 *
 * 元は tokens/color.json の1か所だけ。ここから
 *   src/styles/base/tokens.generated.css  … CSS 変数(--brand-500 など。src/styles/main.css が読む)
 *   src/styles/tokens.generated.js(.d.ts) … TS・Tailwind 設定から読む値(Brand500 など)
 * を書き出す。前は同じ色が tokens.css・tailwind.config.js・eventPeople.ts・categoryColors.ts に直書きで、
 * 変える時に全部を直す必要があった。値を変えたら `npm run tokens` → 生成物もコミット
 * (src/styles/tokens.generated.test.ts が、元と生成物の食い違いを止める)。
 */
export default {
  source: ["tokens/**/*.json"],
  usesDtcg: true,
  log: { verbosity: "silent" },
  platforms: {
    css: {
      transformGroup: "css",
      buildPath: "src/styles/base/",
      files: [{ destination: "tokens.generated.css", format: "css/variables" }],
    },
    js: {
      transformGroup: "js",
      buildPath: "src/styles/",
      files: [
        { destination: "tokens.generated.js", format: "javascript/es6" },
        { destination: "tokens.generated.d.ts", format: "typescript/es6-declarations" },
      ],
    },
  },
};
