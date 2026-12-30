/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TripScheduleItem } from "../../types";
import { TripDayNavi } from "./TripDayNavi";

const DAY = "2026-12-30";

function item(title: string, startTime: string, endTime: string, partial: Partial<TripScheduleItem> = {}): TripScheduleItem {
  return { id: title, tripId: "t", date: DAY, title, startTime, endTime, location: title, type: "sightseeing", createdAt: 1, ...partial };
}
const DAY_ITEMS = [
  item("雲辺寺", "11:45", "13:15"),
  item("銭形砂絵", "13:40", "14:00"),
  item("栗林公園", "15:00", "16:00"),
  item("屋島", "16:30", "17:25"),
  item("ホテル", "17:50", "18:05"),
  item("レンタカー", "18:15", "18:30"),
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 30, 10, 20));
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const open = (items = DAY_ITEMS) => {
  render(<TripDayNavi items={items} date={DAY} />);
  fireEvent.click(screen.getByRole("button", { name: "この日をまとめてナビ" }));
};
const waypoints = () =>
  new URL(screen.getByRole("link", { name: /^ナビを始める/ }).getAttribute("href")!).searchParams.get("waypoints")?.split("|");

describe("TripDayNavi", () => {
  it("その日の場所を全部つないだ案内を1つのリンクで出す", () => {
    open();
    expect(screen.getByRole("link", { name: "ナビを始める（6か所）" })).toBeTruthy();
    expect(waypoints()).toEqual(["雲辺寺", "銭形砂絵", "栗林公園", "屋島", "ホテル"]);
  });

  it("チェックを外した場所は案内に入れない", () => {
    open();
    fireEvent.click(screen.getByRole("checkbox", { name: /屋島/ }));
    expect(waypoints()).toEqual(["雲辺寺", "銭形砂絵", "栗林公園", "ホテル"]);
  });

  it("今日は、時刻を過ぎた場所をはじめから外す。遅れて寄る時は戻せる", () => {
    vi.setSystemTime(new Date(2026, 11, 30, 14, 10));
    open();
    expect(waypoints()?.[0]).toBe("栗林公園");
    fireEvent.click(screen.getByRole("checkbox", { name: /銭形砂絵/ }));
    expect(waypoints()?.[0]).toBe("銭形砂絵");
  });

  it("ブラウザで開いた時のために、4か所ずつに分けたリンクも出す", () => {
    open();
    expect(screen.getByRole("link", { name: "雲辺寺から屋島まで", hidden: true })).toBeTruthy();
    expect(screen.getByRole("link", { name: "ホテルからレンタカーまで", hidden: true })).toBeTruthy();
  });

  it("全部外したら、リンクの代わりに選ぶよう伝える", () => {
    open([DAY_ITEMS[0]]);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("案内する場所を1つ以上選んでください。")).toBeTruthy();
  });

  it("電車だけの日には出さない", () => {
    render(<TripDayNavi items={[item("琴平→丸亀", "09:20", "09:50", { type: "transport", transportMode: "train" })]} date={DAY} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
