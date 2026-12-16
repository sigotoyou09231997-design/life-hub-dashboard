/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ToastProvider } from "../ui/ToastProvider";
import type { PayPeriodBudget } from "../../hooks/usePayPeriodBudget";
import { toDateStr } from "../../lib/date";

const mocks = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  added: [] as Record<string, unknown>[],
  deleted: [] as string[],
  quickAdd: [] as string[],
  /** true の間、書き込みは失敗する(端末の空きが無い時など)。 */
  failAdd: false,
  /** 読み直しの合図(同期で記録が後から届いた時のまね)。 */
  rerun: new Set<() => void>(),
}));

vi.mock("../../db/schema", () => ({
  db: {
    transactions: {
      where: () => ({ between: () => ({ toArray: async () => mocks.rows }) }),
      add: async (record: Record<string, unknown>) => {
        if (mocks.failAdd) throw new Error("QuotaExceededError");
        mocks.added.push(record);
        return "t1";
      },
      delete: async (id: string) => {
        mocks.deleted.push(id);
      },
    },
  },
}));
vi.mock("../../lib/projectTags", () => ({ deleteProjectTagFor: async () => undefined }));
vi.mock("../../lib/reducedMotion", () => ({ prefersReducedMotion: () => true }));
vi.mock("../layout/AddChooser", () => ({ openQuickAdd: (kind: string) => mocks.quickAdd.push(kind) }));
vi.mock("dexie-react-hooks", async () => {
  const { useEffect, useState } = await import("react");
  return {
    useLiveQuery: (querier: () => unknown, deps: unknown[] = []) => {
      const [value, setValue] = useState<unknown>(undefined);
      useEffect(() => {
        let active = true;
        const run = () => void Promise.resolve(querier()).then((next) => active && setValue(next));
        run();
        mocks.rerun.add(run);
        return () => {
          active = false;
          mocks.rerun.delete(run);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return value;
    },
  };
});

const { HomeMoney } = await import("./HomeMoney");

const today = toDateStr(new Date());
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date;
};
/** 30日の期間のうち18日が過ぎ、使える額の約19%を使った所(いいペース)。残りの割合は切り捨てで 81%。 */
const budget = (extra: Partial<PayPeriodBudget> = {}): PayPeriodBudget => ({
  period: { payday: 25, periodStart: day(-18), periodStartMonth: "2026-11", nextPayday: day(12), daysUntilNextPayday: 12, salaryAmount: 262000, hasSalaryForPeriod: true },
  totalFixedCosts: 88850,
  fixedExpenseTotal: 81980,
  subscriptionTotal: 6870,
  actualSpending: 32000,
  pendingCardSpending: 0,
  bonusAmount: 0,
  remaining: 140251,
  perDayUsable: 11688,
  ...extra,
});
const spend = (store: string, amount: number, createdAt: number) => ({ type: "expense", amount, category: "食費", method: "現金", store, date: today, isFixed: false, createdAt });

beforeEach(() => {
  mocks.rows = [];
  mocks.added = [];
  mocks.deleted = [];
  mocks.quickAdd = [];
  mocks.failAdd = false;
});
afterEach(cleanup);

function renderMoney(value: PayPeriodBudget) {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <HomeMoney budget={value} />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("ホームの「お金」", () => {
  it("あと使える額・給料日まで・残りの割合・1日あたり・使うペースが出る。上の面を押すとお金管理へ", () => {
    renderMoney(budget());
    const main = screen.getByRole("link", { name: /今月あと使える/ });
    expect(main.getAttribute("href")).toBe("/records/expense");
    expect(main.textContent).toContain("140,251");
    expect(main.textContent).toContain("給料日まで 12日");
    expect(main.textContent).toContain("残り 81%・1日あたり ¥11,688");
    expect(main.textContent).toContain("いいペース");
  });

  it("使いすぎた時は「−¥」と「予算を超えています」。棒は空", () => {
    const { container } = renderMoney(budget({ remaining: -2309, perDayUsable: -192 }));
    expect(screen.getByRole("link", { name: /今月あと使える/ }).textContent).toContain("−¥2,309");
    expect(screen.getByText("予算を超えています")).toBeTruthy();
    expect((container.querySelector(".hm-money__bar i") as HTMLElement).style.width).toBe("0%");
  });

  it("「記録」は金額を入れる画面を開く。いつもの支出がまだ無い時は「履歴を見る」が並ぶ", async () => {
    renderMoney(budget());
    await userEvent.click(screen.getByRole("button", { name: /記録/ }));
    expect(mocks.quickAdd).toEqual(["expense"]);
    expect(screen.getByRole("link", { name: "履歴を見る" }).getAttribute("href")).toBe("/records/expense?tab=history");
  });

  it("いつもの支出を押すと、その金額で今日の支出を1件記録する。「元に戻す」でその1件を消す", async () => {
    mocks.rows = [spend("ランチ", 900, 1), spend("ランチ", 900, 2), spend("ランチ", 900, 3), spend("コンビニ", 500, 4), spend("コンビニ", 500, 5), spend("映画", 1900, 6)];
    renderMoney(budget());
    const lunch = await screen.findByRole("button", { name: /ランチ\s*¥900\s*を記録/ });
    // 1回きりの買い物(映画)は、いつもの支出にしない。
    expect(screen.queryByRole("button", { name: /映画/ })).toBeNull();
    expect(screen.getByRole("button", { name: /コンビニ\s*¥500\s*を記録/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "履歴を見る" })).toBeNull();
    await userEvent.click(lunch);
    await waitFor(() => expect(mocks.added).toHaveLength(1));
    expect(mocks.added[0]).toMatchObject({ type: "expense", amount: 900, category: "食費", method: "現金", store: "ランチ", memo: "", date: today, isFixed: false });
    expect(await screen.findByText("ランチ ¥900 を記録しました")).toBeTruthy();
    // 同じボタンを続けて押しても、2件は入らない。
    await userEvent.click(lunch);
    expect(mocks.added).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    await waitFor(() => expect(mocks.deleted).toEqual(["t1"]));
  });

  it("開いた時に記録が無くても、あとから届いたら「いつもの支出」を出す。出たあとは、記録が増えても並びを変えない", async () => {
    renderMoney(budget());
    expect(await screen.findByRole("link", { name: "履歴を見る" })).toBeTruthy();
    // 同期で記録が届いた。
    mocks.rows = [spend("ランチ", 900, 1), spend("ランチ", 900, 2), spend("コンビニ", 500, 3), spend("コンビニ", 500, 4)];
    act(() => mocks.rerun.forEach((run) => run()));
    const lunch = await screen.findByRole("button", { name: /ランチ\s*¥900\s*を記録/ });
    const names = () => screen.getAllByRole("button", { name: /を記録$/ }).map((button) => button.textContent);
    const before = names();
    expect(before).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "履歴を見る" })).toBeNull();
    // コンビニの方が多くなっても、開いている間は入れ替えない(押しまちがいを防ぐ)。
    mocks.rows = [...mocks.rows, spend("コンビニ", 500, 5), spend("コンビニ", 500, 6)];
    act(() => mocks.rerun.forEach((run) => run()));
    await waitFor(() => expect(lunch.isConnected).toBe(true));
    expect(names()).toEqual(before);
  });

  it("書き込めなかった時は「記録しました」とは言わず、できなかったことを知らせる", async () => {
    mocks.rows = [spend("ランチ", 900, 1), spend("ランチ", 900, 2)];
    mocks.failAdd = true;
    renderMoney(budget());
    await userEvent.click(await screen.findByRole("button", { name: /ランチ\s*¥900\s*を記録/ }));
    expect(await screen.findByText("記録できませんでした。もう一度お試しください")).toBeTruthy();
    expect(screen.queryByText(/を記録しました/)).toBeNull();
    expect(mocks.added).toHaveLength(0);
  });
});
