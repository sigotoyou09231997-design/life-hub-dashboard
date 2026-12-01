import { useLayoutEffect } from "react";

/**
 * 写真の上に乗る「白いシート」の始まりを決める(2026-12-02)。
 *
 * 本人「背景画像を入れたら見にくい・ごちゃごちゃ」→ X で海外の作例を見て、写真は上の見出しの所だけに見せ、
 * その下は角の丸い白い1枚のシートに中身を全部のせる形にした(@dodoo_darling の天気アプリなど、中身の多い
 * アプリはこの形)。前は写真の上にカード・見出し・小さな字がばらばらに乗っていた。
 *
 * 各画面の見出し(下の HEADER_SELECTOR の最初の1つ)の下端を測り、.page-transition の --sheet-top に書く。
 * 白いシート自体は CSS(src/styles/look/current/photo-canvas.css の .page-transition::before)が描く。
 * 見出しが見つからない画面は 0(上から全部シート)。
 */
export const HEADER_SELECTOR = ".lh-today, .spatial-page-header, .mail-page-header, .trip-detail-hero";

/** 見出しの下端が、入れ物の上端から何 px か(見出しが無ければ 0)。 */
export function sheetTopOf(container: { top: number }, header: { bottom: number } | null): number {
  if (!header) return 0;
  return Math.max(0, Math.round(header.bottom - container.top));
}

export function usePageSheet(pathname: string): void {
  useLayoutEffect(() => {
    const container = document.querySelector<HTMLElement>(".page-transition");
    if (!container) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const header = container.querySelector<HTMLElement>(HEADER_SELECTOR);
      const top = sheetTopOf(container.getBoundingClientRect(), header?.getBoundingClientRect() ?? null);
      container.style.setProperty("--sheet-top", `${top}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    // 画面が後から読み込まれる(遅延読み込み)・見出しの高さが変わる(副題が出る・文字の大きさ)時に測り直す。
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resize?.observe(container);
    const mutation = new MutationObserver(schedule);
    mutation.observe(container, { childList: true, subtree: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      mutation.disconnect();
    };
  }, [pathname]);
}
