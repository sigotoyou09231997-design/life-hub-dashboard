import type { MouseEvent } from "react";

/** 本文に移す(フォーカスだけ。URL は変えない)。 */
export function focusMainContent(targetId = "main-content"): boolean {
  const main = document.getElementById(targetId);
  if (!main) return false;
  // 本文はふだんフォーカスを受けない(tabIndex を付けたままだと、本文の空いた所を押すたびに本文が選ばれる)。
  // 移す時だけ一時的に受けられるようにして、離れたら外す。
  if (!main.hasAttribute("tabindex")) {
    main.setAttribute("tabindex", "-1");
    main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
  }
  main.focus();
  return true;
}

/**
 * キーボードで開いた時、最初の Tab で出る「本文へ移動」(2026-11-29)。PC はサイドバーの11個を飛ばせる。
 * 2026-11-30: 押しても URL を `/#main-content` に変えず、履歴も増やさない(フォーカスを本文へ移すだけ)。
 * JavaScript が動かない時だけ、ふつうのページ内リンクとして働く。
 */
export function SkipLink() {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (focusMainContent()) event.preventDefault();
  }
  return (
    <a href="#main-content" className="skip-link" onClick={handleClick}>
      本文へ移動
    </a>
  );
}
