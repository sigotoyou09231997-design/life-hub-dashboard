import { formatYenDigits, yenSign } from "../../lib/yen";

/**
 * 大きな金額の組み方(2026-11-29、X の参考 UI から)。
 * 「¥」は数字より小さく・上にそろえ、数字だけを大きく見せる(@saifgeeky の家計アプリ・@marcelkargul の fintech の「$143,465.80」)。
 * マイナスは「−¥2,309,749」(印は ¥ の前。src/lib/yen.ts と同じ書き方)。読み上げは「−¥2,309,749」のまま続けて読まれる。
 * 見た目は src/styles/look/current/numbers-and-nav.css の .yen-figure。
 */
export function YenFigure({ amount, className = "" }: { amount: number; className?: string }) {
  const sign = yenSign(amount);
  return (
    <span className={`yen-figure ${className}`.trim()}>
      {sign && <span className="yen-figure__sign">{sign}</span>}
      <span className="yen-figure__mark">¥</span>
      <span className="yen-figure__digits">{formatYenDigits(amount)}</span>
    </span>
  );
}
