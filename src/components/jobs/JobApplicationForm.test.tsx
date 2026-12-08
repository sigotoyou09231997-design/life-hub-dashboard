/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JobApplication } from "../../types";
import { ToastProvider } from "../ui/ToastProvider";

const mocks = vi.hoisted(() => ({
  added: [] as JobApplication[],
  updated: [] as JobApplication[],
}));

vi.mock("../../db/schema", () => ({
  db: {
    jobApplications: {
      add: async (row: JobApplication) => {
        mocks.added.push(row);
        return "new-job";
      },
      update: async (_id: string, row: JobApplication) => {
        mocks.updated.push(row);
        return 1;
      },
    },
    calendarEvents: { add: async () => "new-event" },
    tasks: { add: async () => "new-task" },
  },
}));

import { JobApplicationForm } from "./JobApplicationForm";

function renderForm(initial?: JobApplication, existing?: JobApplication[]) {
  return render(
    <ToastProvider>
      <JobApplicationForm initial={initial} existing={existing} onSaved={() => {}} onCancel={() => {}} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  mocks.added = [];
  mocks.updated = [];
});

afterEach(cleanup);

// iPhone ではシートの中のプルダウンの選択肢が欄から離れた所に出るので(2026-10-12)、ボタンにしてある。
describe("応募先の「今の段階」", () => {
  it("プルダウンではなくボタンで選び、保存される値は今までと同じ", async () => {
    const user = userEvent.setup();
    renderForm();
    expect(screen.queryByRole("combobox")).toBeNull();
    // 新しく足す時の既定は「応募済み」。
    expect(screen.getByRole("button", { name: "応募済み" }).getAttribute("aria-pressed")).toBe("true");

    await user.type(screen.getByLabelText("会社名"), "株式会社ABC");
    await user.click(screen.getByRole("button", { name: "一次面接" }));
    await user.click(screen.getByRole("button", { name: "応募を保存" }));

    expect(mocks.added[0]).toMatchObject({ companyName: "株式会社ABC", stage: "interview1" });
  });

  it("開いた応募先の段階が、選ばれた状態で出る", async () => {
    const user = userEvent.setup();
    renderForm({ id: "job-1", companyName: "株式会社XYZ", stage: "final", createdAt: 1_000 });
    expect(screen.getByRole("button", { name: "最終面接" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "応募済み" }).getAttribute("aria-pressed")).toBe("false");

    await user.click(screen.getByRole("button", { name: "内定" }));
    await user.click(screen.getByRole("button", { name: "応募を保存" }));
    expect(mocks.updated[0].stage).toBe("offer");
  });
});

// 2026-12-08: お見送りになった会社へ気づかずもう一度応募した例があったので、会社名を入れた時点で知らせる。
describe("同じ会社がすでにある時", () => {
  const existing: JobApplication[] = [
    { id: "old-1", companyName: "株式会社SHIP", role: "Webエンジニア", stage: "rejected", createdAt: new Date(2026, 10, 27).getTime() },
    { id: "old-2", companyName: "Qasee株式会社", stage: "applied", createdAt: new Date(2026, 11, 8).getTime() },
  ];

  it("書き方が違っても、同じ会社の今の段階を出す(保存は止めない)", async () => {
    const user = userEvent.setup();
    renderForm(undefined, existing);
    expect(screen.queryByText(/同じ会社がすでに/)).toBeNull();

    await user.type(screen.getByLabelText("会社名"), "SHIP株式会社");
    expect(screen.getByText("同じ会社がすでに1件あります")).toBeTruthy();
    // 段階のボタンにも「お見送り」があるので、知らせの枠の中で探す。
    expect(within(screen.getByRole("status", { name: "同じ会社の応募先" })).getByText("お見送り")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "応募を保存" }));
    expect(mocks.added[0]).toMatchObject({ companyName: "SHIP株式会社" });
  });

  it("編集で開いた応募先自身は数えない", () => {
    renderForm(existing[1], existing);
    expect(screen.queryByText(/同じ会社がすでに/)).toBeNull();
  });
});
