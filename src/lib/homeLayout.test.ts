import { describe, expect, it } from "vitest";
import type { CalendarEvent, FixedCost, Task } from "../types";
import {
  aheadDates,
  buildConcerns,
  dayLead,
  durationLabel,
  nextBilling,
  quickSpendPresets,
  spendPace,
  todayRows,
  tripBandNote,
  tripCountdown,
  tripPrepLead,
  tripPrepSteps,
  tripRing,
  untilLabel,
  upcomingRows,
} from "./homeLayout";

const ev = (id: string, date: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title: id, date, createdAt: 0, ...extra });
const tk = (id: string, dueDate: string, extra: Partial<Task> = {}): Task => ({ id, title: id, dueDate, completed: false, priority: "medium", repeat: "none", createdAt: 0, ...extra });

describe("ホームの土台(日付・旅行の数え方)", () => {
  it("この先を探すのは今日から7日", () => {
    expect(aheadDates("2026-10-17")).toHaveLength(7);
    expect(aheadDates("2026-10-17").slice(0, 3)).toEqual(["2026-10-17", "2026-10-18", "2026-10-19"]);
    expect(aheadDates("2026-10-17").at(-1)).toBe("2026-10-23");
  });

  it("旅行の大きな文字: あと◯日・本日出発・旅行中はN日目", () => {
    const today = "2026-10-17";
    expect(tripCountdown({ status: "planning", startDate: "2026-12-26", endDate: "2026-12-30" }, today)).toBe("あと70日");
    expect(tripCountdown({ status: "planning", startDate: "2026-10-17", endDate: "2026-10-18" }, today)).toBe("本日出発");
    expect(tripCountdown({ status: "planning", startDate: "2026-10-16", endDate: "2026-10-18" }, today)).toBe("2日目");
    expect(tripCountdown({ status: "ongoing", startDate: "2026-10-17", endDate: "2026-10-18" }, today)).toBe("1日目");
    expect(tripCountdown({ status: "completed", startDate: "2026-10-01", endDate: "2026-10-03" }, today)).toBe("");
  });

  it("旅行の輪: 出発の30日前から満ちていく。当日は「本日 出発」、旅行中は何日目か。終わった旅行は出さない", () => {
    const today = "2026-12-14";
    expect(tripRing({ status: "planning", startDate: "2026-12-19", endDate: "2026-12-22" }, today)).toEqual({ top: "あと", value: "5", unit: "日", ratio: 25 / 30 });
    // 30日より先は、輪がほぼ空(細い印だけ)。
    expect(tripRing({ status: "planning", startDate: "2027-03-01", endDate: "2027-03-03" }, today)?.ratio).toBe(0.04);
    expect(tripRing({ status: "planning", startDate: today, endDate: "2026-12-16" }, today)).toEqual({ top: "本日", value: "出発", unit: "", ratio: 1 });
    // 旅行中は「いま 2日目」(帯の札に「旅行中」と出るので、輪では言い直さない)。
    expect(tripRing({ status: "ongoing", startDate: "2026-12-13", endDate: "2026-12-16" }, today)).toEqual({ top: "いま", value: "2", unit: "日目", ratio: 0.5 });
    expect(tripRing({ status: "completed", startDate: "2026-12-01", endDate: "2026-12-03" }, today)).toBeNull();
  });

  it("この先の行: 日付の近い順・時刻順に最大3行。終わったやることは出さない", () => {
    const dates = aheadDates("2026-10-17");
    const rows = upcomingRows(
      [ev("歯医者", "2026-10-17", { startTime: "18:30" }), ev("会議", "2026-10-17", { startTime: "10:00" }), ev("出張", "2026-10-19", { allDay: true })],
      [tk("ゴミ出し", "2026-10-17", { dueTime: "07:00" }), tk("済み", "2026-10-17", { completed: true }), tk("提出", "2026-10-18"), tk("予約", "2026-10-20")],
      dates,
    );
    expect(rows.map((r) => `${r.date.slice(5)} ${r.time ?? "--"} ${r.title}`)).toEqual(["10-17 07:00 ゴミ出し", "10-17 10:00 会議", "10-17 18:30 歯医者"]);
    expect(upcomingRows([], [], dates)).toEqual([]);
  });
});

describe("ホームの「今日」(2026-12-17: 予定とやることを1つの一覧に)", () => {
  const today = "2026-12-14";
  const nineForty = 9 * 60 + 41;

  it("期限切れ → 終日 → 時刻の順(予定とやることを混ぜる)→ 時刻の無いやること", () => {
    const list = todayRows({
      events: [
        ev("歯医者", today, { startTime: "18:30", endTime: "19:00", location: "駅前" }),
        ev("チームの定例", today, { startTime: "10:00", endTime: "11:00", location: "会議室A" }),
        ev("出張", today, { allDay: true, location: "大阪" }),
        ev("あしたの予定", "2026-12-15", { startTime: "09:00" }),
      ],
      tasks: [tk("請求書を送る", today, { dueTime: "17:00", category: "work" }), tk("更新の書類を出す", today), tk("済み", today, { completed: true }), tk("あしたのやること", "2026-12-15")],
      overdue: [tk("図書館の本を返す", "2026-12-13")],
      today,
      nowMinutes: nineForty,
    });
    expect(list.fallback).toBe(false);
    expect(list.rows.map((r) => `${r.lead}|${r.title}|${r.sub}`)).toEqual([
      "期限切れ|図書館の本を返す|きのうまで",
      "終日|出張|大阪",
      "10:00|チームの定例|会議室A・1時間",
      "17:00|請求書を送る|仕事",
      "18:30|歯医者|駅前・30分",
      "今日中|更新の書類を出す|その他",
    ]);
    // 丸を出すのは、やることの行だけ。
    expect(list.rows.map((r) => (r.taskId ? "○" : "-")).join("")).toBe("○--○-○");
  });

  it("次の予定に「あと19分」の印(1件だけ)。始まっている予定は「進行中」。終わった予定は薄くして、これからの物の下へ回す", () => {
    const events = [
      ev("朝会", today, { startTime: "08:00", endTime: "08:30" }),
      ev("作業", today, { startTime: "09:00", endTime: "10:00" }),
      ev("定例", today, { startTime: "10:00", endTime: "11:00" }),
      ev("歯医者", today, { startTime: "18:30" }),
    ];
    const rows = todayRows({ events, tasks: [], overdue: [], today, nowMinutes: nineForty }).rows;
    expect(rows.map((r) => `${r.title}:${r.badge ?? ""}:${r.leadTone}:${r.past ? "past" : ""}`)).toEqual(["作業:進行中:time:", "定例:あと19分:next:", "歯医者::time:", "朝会::time:past"]);
    // 時刻の無いやることは、終わった予定より上。
    const withTask = todayRows({ events, tasks: [tk("買い物", today)], overdue: [], today, nowMinutes: nineForty }).rows;
    expect(withTask.map((r) => r.title)).toEqual(["作業", "定例", "歯医者", "買い物", "朝会"]);
    // 夜になって今日の予定が全部終わったら、印は付かない。
    expect(todayRows({ events, tasks: [], overdue: [], today, nowMinutes: 23 * 60 }).rows.some((r) => r.badge)).toBe(false);
  });

  it("期日が今日より前の期限切れは、古い順に3件まで。残りは件数だけ返す(「ほかN件」)", () => {
    const overdue = [tk("d", "2026-12-13"), tk("a", "2026-11-20"), tk("b", "2026-12-01"), tk("c", "2026-12-10"), tk("e", "2026-12-12")];
    const list = todayRows({ events: [], tasks: [tk("f", today)], overdue, today, nowMinutes: nineForty });
    expect(list.rows.map((r) => `${r.lead}:${r.title}:${r.sub}`)).toEqual(["期限切れ:a:11/20 まで", "期限切れ:b:12/1 まで", "期限切れ:c:12/10 まで", "今日中:f:その他"]);
    expect(list.overdueMore).toBe(2);
  });

  it("今日の時刻を過ぎたやることは、今日の用事なので「ほかN件」に隠さず全部出す(期限切れの方にだけ。時刻の行には重ねない)", () => {
    const overdue = [tk("d", today, { dueTime: "08:00" }), tk("a", "2026-12-01"), tk("b", "2026-12-10"), tk("c", "2026-12-13"), tk("e", today, { dueTime: "09:00" })];
    const list = todayRows({ events: [], tasks: [...overdue, tk("f", today)], overdue, today, nowMinutes: nineForty });
    expect(list.rows.map((r) => `${r.lead}:${r.title}:${r.sub}`)).toEqual([
      "期限切れ:a:12/1 まで",
      "期限切れ:b:12/10 まで",
      "期限切れ:c:きのうまで",
      "期限切れ:d:今日 08:00 まで",
      "期限切れ:e:今日 09:00 まで",
      "今日中:f:その他",
    ]);
    expect(list.overdueMore).toBe(0);
  });

  it("場所に会議の URL がそのまま入っている予定は、ひとことに URL を出さない(その行には「参加」が出る)", () => {
    const rows = todayRows({
      events: [ev("面談", today, { startTime: "14:00", endTime: "14:30", location: "https://meet.google.com/abc-defg-hij" }), ev("出張", today, { allDay: true, location: "https://example.com/x" })],
      tasks: [],
      overdue: [],
      today,
      nowMinutes: nineForty,
    }).rows;
    expect(rows.map((r) => `${r.title}|${r.sub}`)).toEqual(["出張|", "面談|30分"]);
    expect(rows[1].meeting?.url).toBe("https://meet.google.com/abc-defg-hij");
  });

  it("優先度の高いやることは、ひとことの先頭に書く", () => {
    const rows = todayRows({ events: [], tasks: [tk("提出", today, { priority: "high", category: "work" })], overdue: [], today, nowMinutes: 0 }).rows;
    expect(rows[0].sub).toBe("優先度 高・仕事");
  });

  it("今日が空なら、この先の予定とやることを3行まで(左に「あした」などの日。丸は出さない)", () => {
    const list = todayRows({
      events: [ev("面談", "2026-12-15", { startTime: "14:00" }), ev("旅行", "2026-12-19", { allDay: true })],
      tasks: [tk("書類", "2026-12-16"), tk("買い物", "2026-12-20")],
      overdue: [],
      today,
      nowMinutes: nineForty,
    });
    expect(list.fallback).toBe(true);
    expect(list.rows.map((r) => `${r.lead}|${r.title}|${r.sub}|${r.taskId ?? ""}`)).toEqual(["あした|面談|14:00|", "あさって|書類||", "12/19|旅行|終日|"]);
    expect(todayRows({ events: [], tasks: [], overdue: [], today, nowMinutes: 0 })).toEqual({ rows: [], overdueMore: 0, fallback: true });
  });

  it("小さな書き方: 予定の長さ・次の予定までの時間・この先の日の呼び名", () => {
    expect(durationLabel("10:00", "11:00")).toBe("1時間");
    expect(durationLabel("18:30", "19:00")).toBe("30分");
    expect(durationLabel("09:00", "10:30")).toBe("1時間30分");
    expect(durationLabel("10:00", undefined)).toBe("");
    expect(durationLabel("10:00", "09:00")).toBe("");
    expect(untilLabel(19)).toBe("あと19分");
    expect(untilLabel(0)).toBe("あと1分");
    expect(untilLabel(60)).toBe("あと1時間");
    expect(untilLabel(119)).toBe("あと1時間半");
    expect(untilLabel(130)).toBe("あと2時間");
    expect(dayLead("2026-12-15", today)).toBe("あした");
    expect(dayLead("2026-12-16", today)).toBe("あさって");
    expect(dayLead("2026-12-19", today)).toBe("12/19");
  });
});

describe("ホームのお金(2026-12-17: 使うペースと、いつもの支出)", () => {
  it("使うペース: 使った割合を、給料日までの日の進み具合と比べる", () => {
    // 30日のうち18日が過ぎて(60%)、使ったのは19% → いいペース。
    expect(spendPace({ remaining: 140251, spent: 32899, periodDays: 30, daysLeft: 12 })).toEqual({ label: "いいペース", tone: "good" });
    // 30日のうち3日(10%)で 25% → 少し早い。
    expect(spendPace({ remaining: 75000, spent: 25000, periodDays: 30, daysLeft: 27 })).toEqual({ label: "少し早いペース", tone: "watch" });
    // 30日のうち3日(10%)で 60% → 使いすぎ気味。
    expect(spendPace({ remaining: 40000, spent: 60000, periodDays: 30, daysLeft: 27 })).toEqual({ label: "使いすぎ気味", tone: "over" });
    expect(spendPace({ remaining: -500, spent: 100000, periodDays: 30, daysLeft: 5 })).toEqual({ label: "予算を超えています", tone: "over" });
    // まだ何も使っていない・期間が読めない時も落ちない。
    expect(spendPace({ remaining: 100000, spent: 0, periodDays: 30, daysLeft: 30 }).tone).toBe("good");
    expect(spendPace({ remaining: 0, spent: 0, periodDays: 0, daysLeft: 0 }).tone).toBe("good");
  });

  const row = (store: string, amount: number, date: string, createdAt: number, extra: Record<string, unknown> = {}) => ({
    type: "expense",
    amount,
    category: "食費",
    method: "現金",
    store,
    date,
    isFixed: false,
    createdAt,
    ...extra,
  });

  it("いつもの支出: 2回以上入れた物を、回数の多い順(同じなら日付の新しい順)に、名前の違う物を2つ。店の名前が長ければ分類の名前で出す", () => {
    const today = "2026-12-14";
    const presets = quickSpendPresets(
      [
        row("ランチ", 900, "2026-12-10", 5),
        row("ランチ", 900, "2026-12-11", 6),
        row("ランチ", 900, "2026-12-12", 7, { method: "PayPay" }),
        row("ランチ", 850, "2026-12-13", 8),
        row("コンビニ", 500, "2026-12-01", 1),
        row("コンビニ", 500, "2026-12-02", 2),
        row("とても長い名前のスーパーマーケット", 1280, "2026-12-13", 9, { category: "日用品" }),
      ],
      today,
    );
    expect(presets.map((p) => `${p.label} ¥${p.amount}`)).toEqual(["ランチ ¥900", "コンビニ ¥500"]);
    // 記録に使うのは、いちばん新しい回の支払い方法と店の名前。
    expect(presets[0]).toMatchObject({ category: "食費", method: "PayPay", store: "ランチ" });
    const long = (date: string, at: number) => row("とても長い名前のスーパーマーケット", 1280, date, at, { category: "日用品" });
    expect(quickSpendPresets([long("2026-12-12", 8), long("2026-12-13", 9)], today)[0].label).toBe("日用品");
  });

  it("いつもの支出: 1回きりの買い物は入れない。回数が同じなら、最近使った方が先", () => {
    const today = "2026-12-14";
    expect(quickSpendPresets([row("映画", 1900, "2026-12-13", 9)], today)).toEqual([]);
    const presets = quickSpendPresets(
      [row("パン屋", 480, "2026-11-01", 1), row("パン屋", 480, "2026-11-02", 2), row("カフェ", 620, "2026-12-01", 3), row("カフェ", 620, "2026-12-10", 4)],
      today,
    );
    expect(presets.map((p) => p.label)).toEqual(["カフェ", "パン屋"]);
  });

  it("いつもの支出に入れない物: 固定費・収入・5,000円を超える物・90日より前・先の日付", () => {
    const today = "2026-12-14";
    expect(
      quickSpendPresets(
        // どれも2回ずつ入っている(回数の決まりではなく、それぞれの理由で外れることを確かめる)。
        [
          row("家賃", 4000, "2026-12-01", 1, { isFixed: true }),
          row("給与", 3000, "2026-12-01", 2, { type: "income" }),
          row("家電", 30000, "2026-12-01", 3),
          row("古い", 500, "2026-08-01", 4),
          row("先", 500, "2026-12-20", 5),
          row("0円", 0, "2026-12-01", 6),
        ].flatMap((item) => [item, { ...item, createdAt: item.createdAt + 100 }]),
        today,
      ),
    ).toEqual([]);
  });
});

describe("ホームの「気になること」(2026-12-17: 当てはまる物だけを1件1行)", () => {
  const cost = (id: string, title: string, amount: number, dueDay: number, active = true): FixedCost => ({ id, title, category: "entertainment", amount, dueDay, active });

  it("引き落とし: 7日以内でいちばん近い1件と、7日以内の件数・合計。止めている物は数えない", () => {
    const items = [
      { cost: cost("a", "Netflix", 1490, 25) },
      { cost: cost("b", "Spotify", 980, 20) },
      { cost: cost("c", "iCloud", 130, 18) },
      { cost: cost("d", "Adobe", 6480, 1) },
      { cost: cost("e", "止めた", 500, 18, false) },
    ];
    expect(nextBilling(items, "2026-10-17")).toMatchObject({ id: "c", title: "iCloud", amount: 130, date: "2026-10-18", days: 1, soonCount: 2, soonTotal: 130 + 980 });
    // 7日以内に何も無ければ出さない。
    expect(nextBilling([{ cost: cost("a", "Netflix", 1490, 28) }], "2026-10-17")).toBeNull();
    expect(nextBilling([], "2026-10-17")).toBeNull();
  });

  it("困る物(メール・返信待ち・予算)を先に、近い引き落としと設定の残りを後に。無ければ空", () => {
    const rows = buildConcerns({
      mail: { count: 4, important: 1, latest: { name: "山田", subject: "打ち合わせ日程のご相談" } },
      waiting: [{ emailId: "m1", name: "山田", waitingDays: 5 }],
      forecasts: [{ category: "食費", projectedOver: 3200.4 }],
      billing: { id: "n", title: "Netflix", amount: 1490, date: "2026-12-15", days: 1, tab: "subs", soonCount: 2, soonTotal: 7690 },
      reauthEmails: ["me@example.com"],
      setupItems: [{ id: "homeAddress", label: "自宅の住所を入れる", to: "/settings" }],
    });
    expect(rows.map((r) => `${r.kind}:${r.tone}:${r.text}`)).toEqual([
      "mail:red:未処理のメール 4通",
      "waiting:red:山田 からの返信を 5日待っています",
      "budget:red:食費が給料日までに予算を超えそう",
      "billing:amber:あした Netflix ¥1,490",
      "reauth:amber:me@example.com の連携が切れています",
      "setup:amber:自宅の住所を入れる",
    ]);
    expect(rows[0]).toMatchObject({ note: "山田「打ち合わせ日程のご相談」", action: "mail", cta: "開く" });
    expect(rows[1].to).toBe("/gmail/mail/m1");
    expect(rows[2].note).toBe("このままだと約¥3,200超え");
    expect(rows[3]).toMatchObject({ note: "7日以内の引き落とし 2件・合計 ¥7,690", to: "/records/expense?tab=subs" });
    expect(buildConcerns({ waiting: [], forecasts: [], reauthEmails: [], setupItems: [] })).toEqual([]);
  });

  it("メールの行: 未処理が無く重要な未読だけの時はその数。1通も読めていない(中身が無い)時は受信トレイへ移るだけ", () => {
    const important = buildConcerns({ mail: { count: 0, important: 2 }, waiting: [], forecasts: [], reauthEmails: [], setupItems: [] });
    expect(important[0]).toMatchObject({ text: "重要な未読メール 2通", to: "/gmail" });
    expect(important[0].action).toBeUndefined();
    expect(buildConcerns({ mail: { count: 0, important: 0 }, waiting: [], forecasts: [], reauthEmails: [], setupItems: [] })).toEqual([]);
  });

  it("引き落としが1件だけの時は、ひとことに日付を書く。今日・あさって・それより先の呼び名", () => {
    const one = (days: number, date: string) =>
      buildConcerns({ waiting: [], forecasts: [], billing: { id: "x", title: "電気代", amount: 6200, date, days, tab: "fixed", soonCount: 1, soonTotal: 6200 }, reauthEmails: [], setupItems: [] })[0];
    expect(one(0, "2026-12-14")).toMatchObject({ text: "今日 電気代 ¥6,200", note: "12/14 に引き落とし", to: "/records/expense?tab=fixed" });
    expect(one(2, "2026-12-16").text).toBe("あさって 電気代 ¥6,200");
    expect(one(5, "2026-12-19").text).toBe("5日後 電気代 ¥6,200");
  });
});

describe("ホームの旅行の帯(2026-12-17: 押すと準備の進み具合)", () => {
  it("準備の節: 宿 → 移動 → 日程 → 持ち物。線は、先頭から続けて済んでいる所まで", () => {
    const steps = tripPrepSteps({ lodging: 1, transport: 2, plans: 0, packed: 2, packingTotal: 4 });
    expect(steps.map((s) => `${s.label}:${s.done ? "済" : "未"}:${s.note}`)).toEqual(["宿:済:登録済み", "移動:済:登録済み", "日程:未:まだ", "持ち物:未:2/4"]);
    expect(tripPrepLead(steps)).toBe(2);
    const all = tripPrepSteps({ lodging: 1, transport: 1, plans: 5, packed: 3, packingTotal: 3 });
    expect(all.every((s) => s.done)).toBe(true);
    expect(tripPrepLead(all)).toBe(4);
    expect(tripPrepLead(tripPrepSteps({ lodging: 0, transport: 1, plans: 1, packed: 0, packingTotal: 0 }))).toBe(0);
  });

  it("帯のひとこと: 持ち物の残り → そろった → 予定の数、の順で1つだけ", () => {
    expect(tripBandNote({ lodging: 1, transport: 1, plans: 5, packed: 2, packingTotal: 4 })).toBe("持ち物 あと2つ");
    expect(tripBandNote({ lodging: 1, transport: 1, plans: 5, packed: 4, packingTotal: 4 })).toBe("持ち物 そろいました");
    expect(tripBandNote({ lodging: 1, transport: 1, plans: 5, packed: 0, packingTotal: 0 })).toBe("予定 7件");
    expect(tripBandNote({ lodging: 0, transport: 0, plans: 0, packed: 0, packingTotal: 0 })).toBe("");
    expect(tripBandNote(null)).toBe("");
  });
});
