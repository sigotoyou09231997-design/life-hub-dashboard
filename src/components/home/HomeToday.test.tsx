/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { TodayList, TodayRow } from "../../lib/homeLayout";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("../../lib/reducedMotion", () => ({ prefersReducedMotion: () => motion.reduced }));

const { HomeToday } = await import("./HomeToday");

beforeEach(() => {
  motion.reduced = false;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const row = (extra: Partial<TodayRow> & Pick<TodayRow, "key" | "title">): TodayRow => ({ kind: "event", date: "2026-12-14", lead: "10:00", leadTone: "time", sub: "", ...extra });
const list = (rows: TodayRow[], extra: Partial<TodayList> = {}): TodayList => ({ rows, overdueMore: 0, fallback: false, ...extra });

function renderToday(value: TodayList, handlers: { onComplete?: (id: string) => void; onAdd?: (kind: "event" | "task") => void; ready?: boolean } = {}) {
  return render(
    <MemoryRouter>
      <HomeToday list={value} ready={handlers.ready ?? true} onComplete={handlers.onComplete ?? (() => undefined)} onAdd={handlers.onAdd ?? (() => undefined)} />
    </MemoryRouter>,
  );
}

describe("ホームの「今日」", () => {
  it("予定の行はその日のカレンダーへ、やることの行は一覧へ移る。丸が付くのは、やることだけ", () => {
    renderToday(
      list([
        row({ key: "e1", title: "チームの定例", sub: "会議室A・1時間", badge: "あと19分", leadTone: "next" }),
        row({ key: "t1", kind: "task", title: "請求書を送る", lead: "17:00", sub: "仕事", taskId: "task-1" }),
      ]),
    );
    expect(screen.getByRole("link", { name: /10:00\s*チームの定例/ }).getAttribute("href")).toBe("/schedule?view=calendar&date=2026-12-14");
    expect(screen.getByText("あと19分")).toBeTruthy();
    expect(screen.getByRole("link", { name: /17:00\s*請求書を送る/ }).getAttribute("href")).toBe("/schedule?view=list");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "「請求書を送る」を完了にする" })).toBeTruthy();
    // 読み上げでは「一覧・2項目」と分かる。
    expect(screen.getByRole("list")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("丸を押すと、線を引いて行をたたんでから、完了を伝える(その前には伝えない)", () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    const { container } = renderToday(list([row({ key: "t1", kind: "task", title: "請求書を送る", lead: "17:00", taskId: "task-1" })]), { onComplete });
    const check = screen.getByRole("button", { name: "「請求書を送る」を完了にする" });
    fireEvent.click(check);
    expect(check.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".task-strike.is-striking")).toBeTruthy();
    expect(container.querySelector(".hm-burst")).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(470);
    });
    expect(container.querySelector(".task-row--collapsing")).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(270);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("task-1");
    // 続けて押しても、2回は伝えない。
    fireEvent.click(check);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("動きを減らす設定の時は、演出を飛ばしてすぐ完了を伝える", () => {
    motion.reduced = true;
    const onComplete = vi.fn();
    const { container } = renderToday(list([row({ key: "t1", kind: "task", title: "請求書を送る", lead: "17:00", taskId: "task-1" })]), { onComplete });
    fireEvent.click(screen.getByRole("button", { name: "「請求書を送る」を完了にする" }));
    expect(onComplete).toHaveBeenCalledWith("task-1");
    expect(container.querySelector(".hm-burst")).toBeNull();
  });

  it("演出の途中で画面ごと消えても、完了にしたことは落とさない", () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    const view = renderToday(list([row({ key: "t1", kind: "task", title: "請求書を送る", lead: "17:00", taskId: "task-1" })]), { onComplete });
    fireEvent.click(screen.getByRole("button", { name: "「請求書を送る」を完了にする" }));
    view.unmount();
    expect(onComplete).toHaveBeenCalledWith("task-1");
  });

  it("演出の途中で画面が隠れたら(別のアプリへ移った・閉じた)、待たずに完了を伝える。あとで2回目は伝えない", () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    renderToday(list([row({ key: "t1", kind: "task", title: "請求書を送る", lead: "17:00", taskId: "task-1" })]), { onComplete });
    fireEvent.click(screen.getByRole("button", { name: "「請求書を送る」を完了にする" }));
    expect(onComplete).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("task-1");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("会議のリンクがある予定には「参加」、期限切れが出し切れない時は「ほかN件」", () => {
    renderToday(
      list([row({ key: "e1", title: "面談", meeting: { service: "Google Meet", url: "https://meet.google.com/abc-defg-hij" } })], { overdueMore: 2 }),
    );
    const join = screen.getByRole("link", { name: /Google Meetで参加/ });
    expect(join.getAttribute("href")).toBe("https://meet.google.com/abc-defg-hij");
    expect(screen.getByRole("link", { name: /期限切れのやること ほか2件/ }).getAttribute("href")).toBe("/schedule?view=list");
  });

  it("今日が空で、この先の行を出している時は、そのことを1行で言う", () => {
    renderToday(list([row({ key: "e1", title: "面談", lead: "あした", leadTone: "muted", sub: "14:00", date: "2026-12-15" })], { fallback: true }));
    expect(screen.getByText("今日は予定もやることもありません。この先の予定です。")).toBeTruthy();
    expect(screen.getByRole("link", { name: /あした\s*面談/ }).getAttribute("href")).toBe("/schedule?view=calendar&date=2026-12-15");
  });

  it("1週間なにも無ければ、1行の文と「予定」「やること」を足すボタン。読み込み中は何も言わない", () => {
    const onAdd = vi.fn();
    const view = renderToday(list([]), { onAdd });
    expect(screen.getByText("この1週間、予定もやることもありません。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "予定" }));
    fireEvent.click(screen.getByRole("button", { name: "やること" }));
    expect(onAdd.mock.calls.map((call) => call[0])).toEqual(["event", "task"]);
    view.unmount();
    renderToday(list([]), { ready: false });
    expect(screen.queryByText("この1週間、予定もやることもありません。")).toBeNull();
  });
});
