/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { MonthSpending } from "./HomeMoneyUnset";

// その場で入れる欄は、それ自身のテスト(InlineExpenseEntry.test.tsx)で確かめる。ここでは出し分けだけを見る。
vi.mock("./InlineExpenseEntry", () => ({ InlineExpenseEntry: () => <form aria-label="その場で入れる欄" /> }));

const { HomeMoneyUnset } = await import("./HomeMoneyUnset");

afterEach(cleanup);

function renderCard(spending: MonthSpending | undefined) {
  return render(
    <MemoryRouter>
      <HomeMoneyUnset spending={spending} monthStart="2026-12-01" />
    </MemoryRouter>,
  );
}

describe("HomeMoneyUnset(ホームのお金。給与がまだ無い時)", () => {
  it("支出がある月は、合計・件数・今日の額・さいごの店を出す", () => {
    renderCard({ total: 28890, count: 12, today: 1280, latest: "コンビニ" });
    expect(screen.getByText("今月の支出")).toBeTruthy();
    expect(screen.getByText("28,890")).toBeTruthy();
    expect(screen.getByText("記録 12件")).toBeTruthy();
    expect(screen.getByText("今日 ¥1,280・さいご コンビニ")).toBeTruthy();
  });

  it("給与の登録と、支出の履歴への入口がある", () => {
    renderCard({ total: 500, count: 1, today: 0, latest: null });
    expect(screen.getByRole("link", { name: "給与を登録する" }).getAttribute("href")).toBe("/records/expense?new=salary");
    expect(screen.getByRole("link", { name: "支出を見る" }).getAttribute("href")).toBe("/records/expense?tab=history");
    // さいごの店が分からない時は、今日の額だけ。
    expect(screen.getByText("今日 ¥0")).toBeTruthy();
  });

  it("今月の記録が1件も無い間は、合計の代わりに、その場で入れる欄を出す", () => {
    renderCard({ total: 0, count: 0, today: 0, latest: null });
    expect(screen.getByRole("form", { name: "その場で入れる欄" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "支出を見る" })).toBeNull();
  });

  it("読み込み中は、件数や今日の額を 0 と見せない", () => {
    renderCard(undefined);
    expect(screen.getByText("今月の支出")).toBeTruthy();
    expect(screen.queryByText(/記録 \d+件/)).toBeNull();
    expect(screen.queryByText(/今日 ¥/)).toBeNull();
  });
});
