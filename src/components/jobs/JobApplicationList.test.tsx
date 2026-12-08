/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { JobApplication } from "../../types";
import { JobApplicationList } from "./JobApplicationList";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

const applications: JobApplication[] = [
  { id: "1", companyName: "株式会社Relic", role: "プロダクト開発エンジニア", stage: "applied", createdAt: now - 2 * DAY },
  { id: "2", companyName: "Qasee株式会社", stage: "interview1", nextDate: "2099-01-10", createdAt: now - 5 * DAY },
  { id: "3", companyName: "株式会社SHIP", stage: "rejected", createdAt: now - 20 * DAY },
  { id: "4", companyName: "OKAN", stage: "applied", createdAt: now - 20 * DAY },
];

function renderList() {
  return render(
    <MemoryRouter>
      <JobApplicationList applications={applications} onEdit={() => {}} onDelete={() => {}} onAdd={() => {}} />
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("応募先の一覧を探す・絞る", () => {
  it("会社名で探すと、畳んである終わった応募の中からも見つかる", async () => {
    const user = userEvent.setup();
    renderList();
    expect(screen.queryByText("株式会社SHIP")).toBeNull();

    await user.type(screen.getByLabelText("応募先を探す"), "ship");
    expect(screen.getByText("株式会社SHIP")).toBeTruthy();
    expect(screen.queryByText("株式会社Relic")).toBeNull();
    expect(screen.getByText("1件見つかりました")).toBeTruthy();
  });

  it("段階のボタンで絞り、件数がボタンに出る。0件の段階のボタンは出さない", async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole("button", { name: /^一次面接\s*1$/ }));
    expect(screen.getByText("Qasee株式会社")).toBeTruthy();
    expect(screen.queryByText("株式会社Relic")).toBeNull();
    expect(screen.queryByRole("button", { name: /^内定/ })).toBeNull();
  });

  it("当てはまらない時は、そう伝える", async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByLabelText("応募先を探す"), "存在しない会社");
    expect(screen.getByText("当てはまる応募先はありません")).toBeTruthy();
  });
});

describe("応募からの日数", () => {
  it("応募済みは日数を出し、14日以上動きの無いものに印を付ける", () => {
    renderList();
    expect(screen.getByText(/応募から2日/)).toBeTruthy();
    expect(screen.getByText(/応募から20日/).textContent).toContain("14日以上動きなし");
  });
});
