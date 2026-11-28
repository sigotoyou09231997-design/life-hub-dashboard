/**
 * 円の書き方を1つにそろえる(2026-11-29)。
 *
 * マイナスは「−¥2,309,749」(記号は ¥ の前・全角ではない数学のマイナス U+2212)。
 * 前は画面ごとに `¥${n.toLocaleString()}` と書いていたので、使いすぎた時に「¥-2,309,749」と
 * 記号が ¥ の後ろに入り、ほかの所(固定費の「−¥81,980」・増えた額の「−¥1,280」)と食い違っていた。
 */
export function formatYen(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded < 0 ? "−" : ""}¥${Math.abs(rounded).toLocaleString("ja-JP")}`;
}

/** ¥ を外に小さく置く所(大きな金額)用。数字の部分だけを返す。マイナスの印は {@link yenSign} で ¥ の前に置く。 */
export function formatYenDigits(amount: number): string {
  return Math.abs(Math.round(amount)).toLocaleString("ja-JP");
}

/** ¥ の前に置くマイナスの印(0 以上なら空)。 */
export function yenSign(amount: number): string {
  return Math.round(amount) < 0 ? "−" : "";
}
