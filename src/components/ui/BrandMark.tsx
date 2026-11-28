import { useId } from "react";

/**
 * LIFE HUB のロゴの印(2026-11-29 決定 v14「屋根の下の時計」= 家×時間)。タイル無しの印だけ。
 * 原本は ~/Documents/LIFEHUBロゴ/V4.svg(512 の白タイルの中の印)。アプリのアイコン・タブのアイコンは
 * public/favicon-v2.svg ほか(白タイル版)。ここは画面の中で「LIFE HUB」の文字の横・空の表示・旅行の表紙に使う。
 *
 * - 色は currentColor(置き場所の CSS が --brand-500 などを当てる)。
 * - 時計の針は白で塗らず、くり抜く(<mask>)。色の面・写真の上に置いても、針が地の色で見える。
 * - 座標は原本と同じ(512 の中の 100〜412 × 94〜408)。viewBox で印の外枠に切り詰めている。
 * - 飾りなので既定は読み上げない。リンクの名前は呼ぶ側(aria-label)で付ける。
 */
export function BrandMark({ size, className }: { size?: number | string; className?: string }) {
  const maskId = `brand-mark-hands-${useId().replace(/:/g, "")}`;
  return (
    <svg
      className={className}
      viewBox="100 94 312 314"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <mask id={maskId} maskUnits="userSpaceOnUse" x="100" y="94" width="312" height="314">
        <rect x="100" y="94" width="312" height="314" fill="#fff" />
        <path d="M256 240 L273 308 L256 326 L239 308Z" fill="#000" />
        <path d="M321.82 346 L247.5 322.72 L240.41 299 L264.5 293.28Z" fill="#000" />
      </mask>
      <path d="M256 94 L412 203.2 L412 254.47 L256 145.27 L100 254.47 L100 203.2Z" />
      <circle cx="256" cy="308" r="100" mask={`url(#${maskId})`} />
    </svg>
  );
}

