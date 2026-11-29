/**
 * 点を並べて描いた、ロゴの形(屋根の下に時計)の小さな絵。ホームの見出しの横に置く飾り。
 *
 * 写真やグラデーションの代わりに、同じ大きさの点だけで形を作る(点描・ドットマトリクス)。
 * 形の点はロゴの青緑(--brand-500、絵・線だけに使う色)、それ以外の点はごく薄く打って、方眼の地を見せる。
 * 形は座標の式で決めているので、画像ファイルは増えない。飾りなので読み上げない(aria-hidden)。
 */

const COLS = 17;
const ROWS = 17;
const CELL = 6;
const CENTER_X = 8;
/** 時計の中心の行。屋根は 1 行目から下がり、時計の輪の上(7 行目)で終わる。上下に 1 行ずつ余白。 */
const CLOCK_Y = 11;

/** 屋根(45° の山形)と、時計(輪と2本の針)にかかる点か。座標は点の番号(左上が 0,0)。 */
function isOn(x: number, y: number): boolean {
  const dx = Math.abs(x - CENTER_X);
  // 屋根: 頂点 (8,1) から左右へ1つずつ下がる。斜めをちょうど 45° にすると、点の並びが段にならない。
  if (dx <= 6 && y === dx + 1) return true;
  // 時計: 半径 4 の輪。
  if (Math.abs(Math.hypot(x - CENTER_X, y - CLOCK_Y) - 4) <= 0.5) return true;
  // 針: 中心から上へ(長針)と右へ(短針)。
  if (x === CENTER_X && y >= CLOCK_Y - 2 && y <= CLOCK_Y) return true;
  if (y === CLOCK_Y && x > CENTER_X && x <= CENTER_X + 2) return true;
  return false;
}

const DOTS = Array.from({ length: ROWS * COLS }, (_, i) => {
  const x = i % COLS;
  const y = Math.floor(i / COLS);
  return { x, y, on: isOn(x, y) };
});

export function DotMatrix({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`dot-matrix ${className}`.trim()}
      viewBox={`0 0 ${COLS * CELL} ${ROWS * CELL}`}
      aria-hidden="true"
      focusable="false"
    >
      {DOTS.map(({ x, y, on }) => (
        <circle
          key={`${x}-${y}`}
          className={on ? "dot-matrix__on" : "dot-matrix__off"}
          cx={x * CELL + CELL / 2}
          cy={y * CELL + CELL / 2}
          r={on ? 1.9 : 1.1}
        />
      ))}
    </svg>
  );
}
