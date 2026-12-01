import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 横に送るカードの列(2026-12-02、本人「地図のダイナミックなイメージで、ほかの画面も」)。
 * 列の真ん中に来たカードを「いま選んでいるもの」にし、上の表示(地図・7日の帯・カレンダー)をそれに合わせる。
 * 使う所: 大きな地図(TripMapExplorer)・ホームの「今日と、この先」(HomeWeekStrip)・サブスクのカレンダー。
 *
 * カードには data-deck-index="0,1,2…" を付ける。真ん中に一番近いカードを、スクロールのたびに(1コマに1回)測る。
 * 「どれだけ見えているか」で決めると、PC のように何枚も全部見えている時に選ぶカードが揺れたため、距離で決める。
 */
export function nearestToCenter(trackCenter: number, cards: Array<{ index: number; center: number }>): number | null {
  let best: { index: number; distance: number } | null = null;
  for (const card of cards) {
    const distance = Math.abs(card.center - trackCenter);
    if (!best || distance < best.distance) best = { index: card.index, distance };
  }
  return best ? best.index : null;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useSwipeDeck(count: number, initialIndex = 0) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(initialIndex);
  /** ボタンで送っている途中は、スクロールの途中の位置で選び直さない(行き過ぎたカードが一瞬選ばれて上の表示がちらつく)。 */
  const programmatic = useRef(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (Date.now() < programmatic.current) return;
      const box = track.getBoundingClientRect();
      const all = Array.from(track.querySelectorAll<HTMLElement>("[data-deck-index]"));
      // カードを止める位置(CSS の scroll-snap-align)が start の時(PC で左から並べる時)は、左端に一番近いカード。
      const alignStart = all[0] ? getComputedStyle(all[0]).scrollSnapAlign.split(" ")[0] === "start" : false;
      const anchor = alignStart ? box.left + parseFloat(getComputedStyle(track).paddingLeft || "0") : box.left + box.width / 2;
      const cards = all.map((card) => {
        const rect = card.getBoundingClientRect();
        return { index: Number(card.dataset.deckIndex), center: alignStart ? rect.left : rect.left + rect.width / 2 };
      });
      const at = nearestToCenter(anchor, cards);
      if (at !== null) setIndex(at);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      track.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [count]);

  /** その番号のカードを真ん中(PC で左から並べる時は左端)へ送る(帯の日・カレンダーの日を押した時)。ページ全体は縦に動かさない。 */
  const scrollToIndex = useCallback((at: number, smooth = true) => {
    setIndex(at);
    const track = trackRef.current;
    const card = track?.querySelector<HTMLElement>(`[data-deck-index="${at}"]`);
    if (!track || !card) return;
    const alignStart = getComputedStyle(card).scrollSnapAlign.split(" ")[0] === "start";
    // 列の中での位置は、画面上の位置の差から出す(offsetLeft は列ではなく外の入れ物が基準で、PC で左端が切れた)。
    // 選んでいないカードは少し縮めて(scale)あるので、縮める前の左端に直す。
    const cardBox = card.getBoundingClientRect();
    const trackBox = track.getBoundingClientRect();
    const naturalLeft = cardBox.left - (card.offsetWidth - cardBox.width) / 2 - trackBox.left + track.scrollLeft;
    const left = alignStart
      ? naturalLeft - parseFloat(getComputedStyle(track).paddingLeft || "0")
      : naturalLeft - (track.clientWidth - card.offsetWidth) / 2;
    const behavior = smooth && !prefersReducedMotion() ? "smooth" : "auto";
    programmatic.current = Date.now() + (behavior === "smooth" ? 600 : 0);
    if (typeof track.scrollTo === "function") track.scrollTo({ left: Math.max(0, left), behavior });
    else track.scrollLeft = Math.max(0, left);
  }, []);

  return { trackRef, index, scrollToIndex };
}
