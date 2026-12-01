import { Brand300, Brand400, Brand500, Brand700, Brand800, Brand900 } from "../../styles/tokens.generated";

/**
 * 分析の円グラフの色。色は**カテゴリに付ける**(金額の順位には付けない) — 増えたり
 * 減ったりしても、同じカテゴリはいつも同じ色のまま。
 *
 * 8色は見分けやすさ(色覚の違いを含む)を確かめ済みの並び(dataviz の既定パレット)。
 * 8つに入らないカテゴリ(家賃・保険など、サブスクより固定費寄りのもの)は灰色の
 * 「その他」にまとめて1切れにする。一覧の行ではカテゴリごとに金額を出すので、
 * 色だけで見分ける必要は無い。
 */
// 2026-11-27(見せる品質 その3): 虹色の8色から、アプリの色(深い青緑)の濃淡8段に変えた。円グラフだけが
// 派手な色で浮いていたため。切れ目は白い線で分かれ、一覧の行に名前と金額があるので、濃淡でも読み取れる。
// 2026-11-29: ロゴの青緑(#00A493)の段に置き換えた(src/styles/base/tokens.css の --brand-900〜300)。
export const CATEGORY_COLORS: Record<string, string> = {
  動画: Brand900,
  "AI・仕事": Brand800,
  音楽: Brand700,
  クラウド: Brand500,
  買い物: Brand400,
  ゲーム: Brand300,
  "本・雑誌": "#5f6b6a",
  通信費: "#a9b3b1",
};

export const OTHER_COLOR = "#d5dcda";

export function categoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? OTHER_COLOR;
}
