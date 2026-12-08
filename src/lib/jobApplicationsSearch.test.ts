import { describe, expect, it } from "vitest";
import type { JobApplication } from "../types";
import {
  daysSinceApplied,
  filterJobApplications,
  findSameCompany,
  isStaleApplication,
  normalizeCompanyName,
} from "./jobApplications";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 8, 23, 0).getTime();

function app(partial: Partial<JobApplication>): JobApplication {
  return { companyName: "株式会社ABC", stage: "applied", createdAt: NOW, ...partial };
}

describe("normalizeCompanyName", () => {
  it("法人の種類・空白・全角半角・大文字小文字の違いを無視する", () => {
    expect(normalizeCompanyName("株式会社ABC")).toBe("abc");
    expect(normalizeCompanyName("ABC株式会社")).toBe("abc");
    expect(normalizeCompanyName("（株）ＡＢＣ")).toBe("abc");
    expect(normalizeCompanyName("㈱ A B C")).toBe("abc");
    expect(normalizeCompanyName("合同会社Legion")).toBe("legion");
  });
});

describe("findSameCompany", () => {
  const list = [
    app({ id: "1", companyName: "株式会社SHIP", stage: "rejected" }),
    app({ id: "2", companyName: "ヒューマネージ株式会社" }),
    app({ id: "3", companyName: "A" }),
  ];

  it("書き方が違っても同じ会社を見つける", () => {
    expect(findSameCompany("SHIP株式会社", list).map((a) => a.id)).toEqual(["1"]);
    expect(findSameCompany("ｓｈｉｐ", list).map((a) => a.id)).toEqual(["1"]);
  });

  it("片方がもう片方を含むものも拾う", () => {
    expect(findSameCompany("株式会社ヒューマネージ 大阪", list).map((a) => a.id)).toEqual(["2"]);
  });

  it("1文字の名前では、含むかどうかで当てない", () => {
    expect(findSameCompany("Apple", list)).toEqual([]);
    expect(findSameCompany("A", list).map((a) => a.id)).toEqual(["3"]);
  });

  it("編集中の応募先自身は外す・空の名前は何も返さない", () => {
    expect(findSameCompany("SHIP", list, "1")).toEqual([]);
    expect(findSameCompany("  株式会社 ", list)).toEqual([]);
  });
});

describe("daysSinceApplied / isStaleApplication", () => {
  it("登録してからの日数を数える", () => {
    expect(daysSinceApplied(app({ createdAt: NOW }), NOW)).toBe(0);
    expect(daysSinceApplied(app({ createdAt: NOW - 3 * DAY - 1000 }), NOW)).toBe(3);
    // 時計がずれて未来の登録日になっていても、負の日数にはしない
    expect(daysSinceApplied(app({ createdAt: NOW + DAY }), NOW)).toBe(0);
  });

  it("応募済み・書類選考のまま14日以上で、次の予定が無いものだけ止まっているとみなす", () => {
    const old = NOW - 14 * DAY;
    expect(isStaleApplication(app({ createdAt: old }), NOW)).toBe(true);
    expect(isStaleApplication(app({ createdAt: old, stage: "document" }), NOW)).toBe(true);
    expect(isStaleApplication(app({ createdAt: NOW - 13 * DAY }), NOW)).toBe(false);
    expect(isStaleApplication(app({ createdAt: old, nextDate: "2026-12-20" }), NOW)).toBe(false);
    expect(isStaleApplication(app({ createdAt: old, stage: "interview1" }), NOW)).toBe(false);
    expect(isStaleApplication(app({ createdAt: old, stage: "rejected" }), NOW)).toBe(false);
  });
});

describe("filterJobApplications", () => {
  const list = [
    app({ id: "1", companyName: "株式会社Relic", role: "プロダクト開発エンジニア", stage: "applied" }),
    app({ id: "2", companyName: "Qasee株式会社", memo: "Green 経由", stage: "interview1" }),
    app({ id: "3", companyName: "株式会社SHIP", stage: "rejected" }),
    app({ id: "4", companyName: "OKAN", stage: "declined" }),
  ];
  const ids = (rows: JobApplication[]) => rows.map((a) => a.id);

  it("段階で絞る", () => {
    expect(ids(filterJobApplications(list, "", "all"))).toEqual(["1", "2", "3", "4"]);
    expect(ids(filterJobApplications(list, "", "active"))).toEqual(["1", "2"]);
    expect(ids(filterJobApplications(list, "", "rejected"))).toEqual(["3"]);
  });

  it("会社名・職種・メモで探す(大文字小文字・全角半角を問わない)", () => {
    expect(ids(filterJobApplications(list, "relic", "all"))).toEqual(["1"]);
    expect(ids(filterJobApplications(list, "エンジニア", "all"))).toEqual(["1"]);
    expect(ids(filterJobApplications(list, "ｇｒｅｅｎ", "all"))).toEqual(["2"]);
    expect(ids(filterJobApplications(list, "株式会社SHIP", "all"))).toEqual(["3"]);
  });

  it("空白で区切った言葉はすべて含むものだけ・段階の絞り込みと重ねられる", () => {
    expect(ids(filterJobApplications(list, "Qasee Green", "all"))).toEqual(["2"]);
    expect(ids(filterJobApplications(list, "Qasee Relic", "all"))).toEqual([]);
    expect(ids(filterJobApplications(list, "SHIP", "active"))).toEqual([]);
  });
});
