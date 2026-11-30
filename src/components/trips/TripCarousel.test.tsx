/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Trip } from "../../types";

// 表紙の写真は取りに行かない(写真なしの表紙で描く)。
vi.mock("../../hooks/useTripCover", () => ({
  useTripCover: (name: string, destination: string) => ({ url: "", tone: "teal", place: destination || name }),
}));
// 旅程・費用・持ち物の件数は端末の DB から読む。ここではカードの組み立てだけを見るので、読み込み中(—)のまま。
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: () => undefined }));
vi.mock("../../hooks/useTripCollab", () => ({ useIsSharedWithMe: () => false }));
vi.mock("../ui/ConfirmProvider", () => ({ useConfirm: () => async () => false }));

import { TripCarousel } from "./TripCarousel";

const trip = (id: string, name: string, destination: string, startDate: string, endDate: string): Trip =>
  ({ id, name, destination, startDate, endDate, status: "planning", createdAt: 1 }) as Trip;

function renderCarousel(trips: Trip[], onCreate = vi.fn()) {
  render(
    <MemoryRouter>
      <TripCarousel trips={trips} onDelete={vi.fn()} onCreate={onCreate} />
    </MemoryRouter>,
  );
  return onCreate;
}

afterEach(cleanup);

describe("TripCarousel(旅行一覧の写真カードの横すべり)", () => {
  it("旅行ごとに1枚のカードを並べ、それぞれ旅行の詳細へリンクする", () => {
    renderCarousel([
      trip("t1", "秋の京都", "京都", "2099-12-06", "2099-12-09"),
      trip("t2", "冬の温泉", "草津", "2100-01-29", "2100-01-31"),
    ]);
    const list = screen.getByRole("list", { name: "これから行く旅行" });
    const items = within(list).getAllByRole("listitem");
    // 旅行2件＋最後に「新しい旅行」。
    expect(items).toHaveLength(3);

    const first = within(items[0]).getByRole("link");
    expect(first.getAttribute("href")).toBe("/trips/t1");
    expect(within(first).getByRole("heading", { name: "秋の京都" })).toBeTruthy();
    expect(first.querySelector(".trip-slide__place")?.textContent).toBe("京都");
    expect(within(first).getByText("詳しく見る")).toBeTruthy();
    // 先頭は「次の旅行」、2枚目以降は「計画中」。
    expect(within(first).getByText("次の旅行")).toBeTruthy();
    expect(within(within(items[1]).getByRole("link")).getByText("計画中")).toBeTruthy();
  });

  it("帯の最後の「新しい旅行」で、旅行を足す画面を開く", () => {
    const onCreate = renderCarousel([trip("t1", "秋の京都", "京都", "2099-12-06", "2099-12-09")]);
    fireEvent.click(screen.getByRole("button", { name: /新しい旅行/ }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("横にはみ出していない時は、前後へ送るボタンを出さない", () => {
    renderCarousel([trip("t1", "秋の京都", "京都", "2099-12-06", "2099-12-09")]);
    expect(screen.queryByRole("button", { name: "前の旅行" })).toBeNull();
    expect(screen.queryByRole("button", { name: "次の旅行" })).toBeNull();
  });

  it("参考にあった ♡ や評価は出さない(LIFE HUB に無い機能の飾りを置かない)", () => {
    renderCarousel([trip("t1", "秋の京都", "京都", "2099-12-06", "2099-12-09")]);
    expect(screen.queryByRole("button", { name: /お気に入り|いいね/ })).toBeNull();
    expect(screen.queryByText(/★|評価/)).toBeNull();
  });
});
