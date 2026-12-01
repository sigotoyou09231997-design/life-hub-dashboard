/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TripMapExplorer } from "./TripMapExplorer";
import type { TripRoutePlace } from "../../types";

afterEach(cleanup);

const place = (id: string, name: string, address: string, sortOrder: number): TripRoutePlace => ({
  id,
  tripId: "t1",
  name,
  address,
  sortOrder,
  visited: false,
  createdAt: 0,
});

const places = [place("a", "清水寺", "京都市東山区清水1丁目294", 1), place("b", "八坂神社", "京都市東山区祇園町北側625", 2)];

function mapSrc(): string {
  return (document.querySelector("iframe") as HTMLIFrameElement).src;
}

describe("全画面の地図(TripMapExplorer)", () => {
  it("最初は1か所目の地図。カードを選ぶと、その場所の地図に切り替わる", () => {
    render(<TripMapExplorer places={places} schedule={[]} label="12/9(水)" onClose={() => {}} />);
    expect(decodeURIComponent(mapSrc())).toContain("京都市東山区清水1丁目294");
    fireEvent.click(screen.getByRole("button", { name: "八坂神社を地図に出す" }));
    expect(decodeURIComponent(mapSrc())).toContain("京都市東山区祇園町北側625");
  });

  it("右上のボタンで全体の経路に切り替わる", () => {
    render(<TripMapExplorer places={places} schedule={[]} label="12/9(水)" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "全体の経路を見る" }));
    expect(mapSrc()).toContain("saddr=");
    expect(screen.getByRole("button", { name: "選んだ場所の地図にする" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("Esc と戻るボタンで閉じる。開いた時は戻るボタンにカーソルがある", () => {
    const onClose = vi.fn();
    render(<TripMapExplorer places={places} schedule={[]} label="12/9(水)" onClose={onClose} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "地図を閉じる" }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "地図を閉じる" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
