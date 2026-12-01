import type { PageBackground } from "../../lib/pageBackground";

/**
 * アプリの一番下に敷く地。
 *
 * 2026-12-02「海外アプリ風」: 画面ごとの背景写真をもう一度敷く(本人「アプリ全体の背景に画像を、各ページに」)。
 * どの写真かは src/lib/pageBackground.ts、見た目(暗い薄膜・切り替えの動き)は src/styles/look/current/photo-canvas.css。
 * 写真の上に直接のる字は白にし、カードはほぼ不透明の白のまま(8月の「写真の上の黒い字が読めない」を繰り返さないため)。
 * key で写真が替わるたびに作り直し、ふわっと入れ替える。
 */
export function AmbientBackground({ photo }: { photo?: PageBackground }) {
  // ログイン・連携の確認の画面は写真なし(白)のまま。
  if (!photo) return <div className="ambient-background" aria-hidden="true" />;
  return (
    <div className="ambient-background" data-bg={photo} aria-hidden="true">
      <div key={photo} className="ambient-photo" />
    </div>
  );
}
