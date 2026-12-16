/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Concern } from "../../lib/homeLayout";
import { buildConcerns } from "../../lib/homeLayout";
import { HomeAttention, LEAVE_MS } from "./HomeAttention";

vi.mock("../layout/AddChooser", () => ({ openQuickAdd: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderRows(concerns: Concern[], onMail?: () => void) {
  return render(
    <MemoryRouter>
      <HomeAttention concerns={concerns} onMail={onMail} />
    </MemoryRouter>,
  );
}

const none = { waiting: [], forecasts: [], reauthEmails: [], setupItems: [] };

describe("ホームの「気になること」", () => {
  it("0件なら、何も出さない(欄ごと出ない)", () => {
    const { container } = renderRows([]);
    expect(container.firstChild).toBeNull();
  });

  it("返信待ちは、押すとそのメールへ移る行。設定の残りも同じ形の行(右は押す形のボタン)", () => {
    renderRows(buildConcerns({ ...none, waiting: [{ emailId: "m1", name: "山田", waitingDays: 4 }], setupItems: [{ id: "homeAddress", label: "自宅の住所を入れる", to: "/settings" }] }));
    const waiting = screen.getByRole("link", { name: /山田 からの返信を 4日待っています/ });
    expect(waiting.getAttribute("href")).toBe("/gmail/mail/m1");
    expect(waiting.querySelector(".hm-arow__icon.is-waiting")).toBeTruthy();
    expect(waiting.querySelector(".hm-arow__cta")?.textContent).toBe("開く");
    const setup = screen.getByRole("link", { name: /自宅の住所を入れる/ });
    expect(setup.classList.contains("is-amber")).toBe(true);
    expect(setup.querySelector(".hm-arow__icon.is-setup")).toBeTruthy();
    // 読み上げでは「一覧・2項目」と分かる。
    expect(screen.getByRole("list")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("メールの行は、押すと中身のシートを開く(画面は移らない)。引き落としの行は、お金管理へ移る行(右は山かっこ)", () => {
    const onMail = vi.fn();
    renderRows(
      buildConcerns({
        ...none,
        mail: { count: 4, important: 0, latest: { name: "山田", subject: "打ち合わせ日程のご相談" } },
        billing: { id: "n", title: "Netflix", amount: 1490, date: "2026-12-15", days: 1, tab: "subs", soonCount: 2, soonTotal: 7690 },
      }),
      onMail,
    );
    const mail = screen.getByRole("button", { name: /未処理のメール 4通/ });
    expect(mail.textContent).toContain("山田「打ち合わせ日程のご相談」");
    fireEvent.click(mail);
    expect(onMail).toHaveBeenCalledTimes(1);
    const billing = screen.getByRole("link", { name: /あした Netflix ¥1,490/ });
    expect(billing.getAttribute("href")).toBe("/records/expense?tab=subs");
    expect(billing.querySelector(".hm-arow__cta")).toBeNull();
    expect(billing.querySelector(".hm-arow__go")).toBeTruthy();
  });

  it("解消した行は、少しのあいだ右へ流れてから消える", () => {
    vi.useFakeTimers();
    const rows = buildConcerns({ ...none, reauthEmails: ["me@example.com"] });
    const { rerender, container } = renderRows(rows);
    expect(screen.getByText("me@example.com の連携が切れています")).toBeTruthy();
    rerender(
      <MemoryRouter>
        <HomeAttention concerns={[]} />
      </MemoryRouter>,
    );
    const leaving = screen.getByText("me@example.com の連携が切れています").closest(".hm-arow")!;
    expect(leaving.classList.contains("is-leaving")).toBe(true);
    // 消えかけの行は、読み上げの一覧には数えない。
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    act(() => {
      vi.advanceTimersByTime(LEAVE_MS + 10);
    });
    expect(screen.queryByText("me@example.com の連携が切れています")).toBeNull();
    expect(container.firstChild).toBeNull();
  });
});
