import { useEffect } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";

/**
 * カードを押した時、そのカードが画面いっぱいに広がって次の画面になる動き(2026-12-01)。
 *
 * 参考: X の uixalamin「Interactive Widgets」(押したカードが広がる)。ブラウザの View Transitions を使い、
 * 押したカードの絵を、次の画面の中身(.page-transition)の大きさまで伸ばしながら入れ替える。
 *
 * - 対象は EXPAND_SELECTOR のリンク(ホームのお金・旅行のカード、旅行の一覧のカード、data-expand を付けた所)だけ。
 * - 使えないブラウザ・「視差効果を減らす」・修飾キー付き・新しいタブ・外のサイト・カードの中のボタンでは何もしない
 *   (いつもの React Router の移動になる)。
 * - 画面の中身はまだ読み込み中(PageSkeleton)のこともあるので、少しだけ(最大 0.5 秒)待ってから入れ替える。
 */
export const EXPAND_SELECTOR = "a.lh-money, a.warm-trip, a.trip-slide, a.trip-archive__row, a[data-expand]";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => Promise<void> | void) => { finished: Promise<void> };
};

/** 短く待つ。入れ替えの途中はブラウザが描画を止めているので、requestAnimationFrame は呼ばれない
 * (それで待つと、入れ替えが時間切れで打ち切られた)。時計で待つ。 */
function pause(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

/** 次の画面の中身が出るまで待つ(読み込み中の骨組みが出ている間は、最大 0.5 秒まで)。 */
async function waitForPage() {
  const start = performance.now();
  await pause(16);
  while (performance.now() - start < 500 && document.querySelector(".page-transition .page-skeleton")) {
    await pause(16);
  }
}

/** このクリックを、広がる動きで移る対象として扱うか。対象なら移り先を返す。 */
export function expandTarget(event: MouseEvent, here: string): { card: HTMLAnchorElement; to: string } | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target instanceof Element ? event.target : null;
  const card = target?.closest<HTMLAnchorElement>(EXPAND_SELECTOR) ?? null;
  if (!card || !target) return null;
  // カードの中のボタン(旅行の「削除」など)は、そのボタンの仕事をさせる。
  const button = target.closest("button");
  if (button && card.contains(button)) return null;
  if (card.target && card.target !== "_self") return null;
  if (card.hasAttribute("download")) return null;
  const url = new URL(card.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  const to = `${url.pathname}${url.search}${url.hash}`;
  if (to === here) return null;
  return { card, to };
}

export function useExpandNavigation() {
  const navigate = useNavigate();

  useEffect(() => {
    const doc = document as ViewTransitionDocument;
    if (typeof doc.startViewTransition !== "function") return;

    const handleClick = (event: MouseEvent) => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const found = expandTarget(event, here);
      if (!found) return;
      const { card, to } = found;
      // React Router の Link は、既に止められたクリックでは移らない(移るのはこちらで行う)。
      event.preventDefault();

      const root = document.documentElement;
      card.style.setProperty("view-transition-name", "lh-expand");
      const transition = doc.startViewTransition!(async () => {
        card.style.removeProperty("view-transition-name");
        root.classList.add("is-expanding");
        flushSync(() => navigate(to));
        window.scrollTo(0, 0);
        document.querySelector<HTMLElement>(".app-main")?.scrollTo?.(0, 0);
        await waitForPage();
      });
      void transition.finished.finally(() => {
        root.classList.remove("is-expanding");
        card.style.removeProperty("view-transition-name");
      });
    };

    // 捕捉の段階で受ける(React の Link が移る前に、止めておくため)。
    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [navigate]);
}
