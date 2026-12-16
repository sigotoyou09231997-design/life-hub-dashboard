import { addDays, differenceInCalendarDays, parseISO } from "date-fns";
import { toDateStr } from "./date";
import { occursOn, spanDayIndex, type TimedSpan } from "./eventSpan";
import { eventMeetingLink, type MeetingLink } from "./meetingLink";
import { getScheduleCategory } from "./scheduleCategories";
import { daysUntil, nextBillingDate, type SubscriptionItem } from "./subscriptions";
import { isFixedExpense } from "./fixedCosts";
import type { ScheduleCategory } from "../types";

/**
 * ホーム(TOP)に「何を出すか」の決め方だけ(通信も描画もしない)。
 *
 * 2026-12-17 に、かたまりを4つにまとめ直した(その前は 2026-10-17 の組み直し: あいさつ・お金・気になること・
 * 7日の帯・旅行・次の請求・Gmail・AI ニュース):
 *   1. お金 … 今月あと使える額・使うペース・いつもの支出(1回押すと記録)
 *   2. 今日 … 期限切れのやること → 今日の予定とやることを、時刻の順に1つの一覧で
 *   3. 気になること … その時に当てはまる物だけを1件1行(メール・返信待ち・予算・引き落とし・連携切れ・設定の残り)
 *   4. 次の旅行 … 写真の帯。押すと準備の進み具合
 * 行の形は1つ: 左に時刻かアイコン、まん中に1行とひとこと、右に押す所は1つ。
 */

/** 今日が空の時に、この先を探す日数(今日を含む)。 */
export const AHEAD_DAYS = 7;
/** 「今日」に出す、期限切れのやることの上限。残りは「ほかN件」。 */
export const OVERDUE_ROWS = 3;
/** 今日が空の時に出す、この先の行の数。 */
export const UPCOMING_ROWS = 3;
/** 引き落としを「気になること」に出す、請求日までの日数。 */
export const BILLING_SOON_DAYS = 7;
/** 「いつもの支出」のボタンの数。 */
export const SPEND_PRESETS = 2;
/** 旅行の輪が満ちていく日数(出発の30日前から)。 */
export const TRIP_RING_DAYS = 30;

export function aheadDates(today: string, days = AHEAD_DAYS): string[] {
  const base = parseISO(today);
  return Array.from({ length: days }, (_, i) => toDateStr(addDays(base, i)));
}

/** 旅行の「あと70日」「本日出発」「2日目」。終わった旅行は空(旅行の詳細の画面でも使う)。 */
export function tripCountdown(trip: { status: string; startDate: string; endDate: string }, today: string): string {
  const days = differenceInCalendarDays(parseISO(trip.startDate), parseISO(today));
  if (trip.status !== "ongoing") {
    if (days === 0) return "本日出発";
    if (days > 0) return `あと${days}日`;
  }
  if (trip.status === "ongoing" || today <= trip.endDate) return `${Math.max(1, 1 - days)}日目`;
  return "";
}

export interface TripRing {
  /** 数字の上の小さな字(「あと」「旅行中」「本日」)。 */
  top: string;
  /** 大きな字(「5」「2」「出発」)。 */
  value: string;
  /** 数字の右の小さな字(「日」「日目」)。 */
  unit: string;
  /** 輪の満ち具合(0〜1)。出発の30日前から満ちていき、旅行中は何日目かの割合。 */
  ratio: number;
}

/** 旅行の帯の右の輪。終わった旅行は null(輪を出さない)。 */
export function tripRing(trip: { status: string; startDate: string; endDate: string }, today: string): TripRing | null {
  const days = differenceInCalendarDays(parseISO(trip.startDate), parseISO(today));
  if (trip.status !== "ongoing" && days > 0) {
    return { top: "あと", value: String(days), unit: "日", ratio: Math.min(1, Math.max(0.04, (TRIP_RING_DAYS - days) / TRIP_RING_DAYS)) };
  }
  if (trip.status !== "ongoing" && days === 0) return { top: "本日", value: "出発", unit: "", ratio: 1 };
  if (trip.status === "ongoing" || today <= trip.endDate) {
    const nth = Math.max(1, 1 - days);
    const total = Math.max(1, differenceInCalendarDays(parseISO(trip.endDate), parseISO(trip.startDate)) + 1);
    // 帯の札に「旅行中」と出るので、輪の上の字は「いま」(同じ言葉を2回出さない)。
    return { top: "いま", value: String(nth), unit: "日目", ratio: Math.min(1, nth / total) };
  }
  return null;
}

interface EventLike extends TimedSpan {
  id?: string;
  title: string;
  location?: string;
  memo?: string;
}

interface TaskLike {
  id?: string;
  title: string;
  dueDate?: string;
  dueTime?: string;
  completed: boolean;
  parentTaskId?: string;
  priority?: string;
  category?: ScheduleCategory;
}

export interface UpcomingRow {
  key: string;
  kind: "event" | "task";
  date: string;
  time?: string;
  title: string;
  /** 予定の場所・メモ・名前にオンライン会議のリンクがあれば、その行に「参加」を出す(2026-11-26)。 */
  meeting?: MeetingLink;
}

function eventTime(event: TimedSpan, date: string): string | undefined {
  if (event.allDay || spanDayIndex(event, date) !== 1) return undefined;
  return event.startTime;
}

/** この先の予定と(まだ終わっていない)やることを、日付の近い順・時刻順に最大 limit 行。 */
export function upcomingRows<E extends EventLike, T extends TaskLike>(events: E[], tasks: T[], dates: string[], limit = UPCOMING_ROWS): UpcomingRow[] {
  const rows: UpcomingRow[] = [];
  for (const date of dates) {
    const dayEvents = events
      .filter((event) => occursOn(event, date))
      .map((event) => {
        const meeting = eventMeetingLink(event);
        return {
          key: `e:${event.id ?? event.title}:${date}`,
          kind: "event" as const,
          date,
          time: eventTime(event, date),
          title: event.title,
          ...(meeting ? { meeting } : {}),
        };
      });
    const dayTasks = tasks
      .filter((task) => !task.completed && !task.parentTaskId && task.dueDate === date)
      .map((task) => ({ key: `t:${task.id ?? task.title}:${date}`, kind: "task" as const, date, time: task.dueTime, title: task.title }));
    rows.push(...[...dayEvents, ...dayTasks].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? "")));
    if (rows.length >= limit) break;
  }
  return rows.slice(0, limit);
}

function toMinutes(time: string | undefined): number | null {
  if (!time) return null;
  const [hour, minute] = time.split(":").map(Number);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : null;
}

/** 予定の長さ(「1時間」「30分」「1時間30分」)。終わりの時刻が無い・逆さまなら空。 */
export function durationLabel(start: string | undefined, end: string | undefined): string {
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (from === null || to === null || to <= from) return "";
  const hours = Math.floor((to - from) / 60);
  const minutes = (to - from) % 60;
  if (hours === 0) return `${minutes}分`;
  return minutes > 0 ? `${hours}時間${minutes}分` : `${hours}時間`;
}

/** 次の予定までの時間(「あと19分」「あと2時間」「あと1時間半」)。札に入る短さにする。 */
export function untilLabel(minutes: number): string {
  if (minutes < 60) return `あと${Math.max(1, minutes)}分`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 >= 30 ? `あと${hours}時間半` : `あと${hours}時間`;
}

/** 今日が空の時の、行の左の字(「あした」「あさって」「12/19」)。 */
export function dayLead(date: string, today: string): string {
  const diff = differenceInCalendarDays(parseISO(date), parseISO(today));
  if (diff === 1) return "あした";
  if (diff === 2) return "あさって";
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

/** 予定の場所。会議の URL がそのまま入っている時は出さない(その行には「参加」が出る)。 */
function placeText(location: string | undefined): string {
  const text = location?.trim() ?? "";
  return /^https?:\/\//i.test(text) ? "" : text;
}

function overdueSub(task: TaskLike, today: string): string {
  if (!task.dueDate) return "";
  const days = differenceInCalendarDays(parseISO(today), parseISO(task.dueDate));
  if (days <= 0) return task.dueTime ? `今日 ${task.dueTime} まで` : "今日まで";
  if (days === 1) return "きのうまで";
  return `${Number(task.dueDate.slice(5, 7))}/${Number(task.dueDate.slice(8, 10))} まで`;
}

/** 左の列の字の役目。time=時刻、next=次の予定(青緑)、muted=「終日」「今日中」「あした」、late=期限切れ(赤)。 */
export type LeadTone = "time" | "next" | "muted" | "late";

export interface TodayRow {
  key: string;
  kind: "event" | "task";
  date: string;
  lead: string;
  leadTone: LeadTone;
  title: string;
  /** 題の下のひとこと(場所・長さ／分類／いつまで)。無ければ空。 */
  sub: string;
  /** 次の予定の印(「あと19分」「進行中」)。 */
  badge?: string;
  meeting?: MeetingLink;
  /** やることの行だけ: 丸を押す・右へ払うと終わりにするタスクの id。 */
  taskId?: string;
  /** 今日のうちで、もう終わった予定(薄く出す)。 */
  past?: boolean;
}

export interface TodayList {
  rows: TodayRow[];
  /** 出し切れなかった期限切れのやることの数(「ほかN件」)。 */
  overdueMore: number;
  /** 今日が空で、この先の行を代わりに出している。 */
  fallback: boolean;
}

interface TodayInput<E, T> {
  /** 今日からこの先7日にかかる予定(今日のぶんだけを選ぶのはこの中)。 */
  events: E[];
  /** 今日からこの先7日が期日のやること。 */
  tasks: T[];
  /** 期限を過ぎた、まだ終わっていないやること(今日の時刻を過ぎた物も含む)。 */
  overdue: T[];
  today: string;
  /** いまの時刻(0時からの分)。次の予定の印と、終わった予定の見分けに使う。 */
  nowMinutes: number;
}

/**
 * 「今日」の一覧。上から:
 *   1. 期限切れのやること … 期日が今日より前の物は古い順に3件まで(残りは「ほかN件」)。今日の時刻を過ぎた物は、今日の用事なので全部出す
 *   2. 終日の予定
 *   3. これからの予定とやること(時刻順。進行中の予定もここ。次の予定に「あと19分」の印)
 *   4. 時刻の無いやること(「今日中」)
 *   5. もう終わった今日の予定(薄く。これからの物を先に見せるため、下へ回す)
 * 1つも無い日は、この先の予定とやることを3行まで(左に「あした」などの日)。
 */
export function todayRows<E extends EventLike, T extends TaskLike>({ events, tasks, overdue, today, nowMinutes }: TodayInput<E, T>): TodayList {
  const late = overdue
    .filter((task) => !task.completed && !task.parentTaskId)
    .sort((a, b) => `${a.dueDate ?? ""} ${a.dueTime ?? ""}`.localeCompare(`${b.dueDate ?? ""} ${b.dueTime ?? ""}`));
  const lateIds = new Set(late.map((task) => task.id).filter(Boolean));
  const lateBefore = late.filter((task) => (task.dueDate ?? "") < today);
  const lateToday = late.filter((task) => task.dueDate === today);
  const lateRows: TodayRow[] = [...lateBefore.slice(0, OVERDUE_ROWS), ...lateToday].map((task) => ({
    key: `late:${task.id ?? task.title}`,
    kind: "task",
    date: task.dueDate ?? today,
    lead: "期限切れ",
    leadTone: "late",
    title: task.title,
    sub: overdueSub(task, today),
    taskId: task.id,
  }));

  const allDay: TodayRow[] = [];
  const timed: { at: number; order: number; row: TodayRow }[] = [];
  let nextAt: number | null = null;
  for (const event of events.filter((item) => occursOn(item, today))) {
    const time = eventTime(event, today);
    const start = toMinutes(time);
    const meeting = eventMeetingLink(event);
    const base = { key: `e:${event.id ?? event.title}`, kind: "event" as const, date: today, title: event.title, ...(meeting ? { meeting } : {}) };
    if (start === null) {
      allDay.push({ ...base, lead: "終日", leadTone: "muted", sub: placeText(event.location) });
      continue;
    }
    const end = toMinutes(event.endTime);
    const ongoing = start <= nowMinutes && nowMinutes < (end !== null && end > start ? end : start + 60);
    const past = start <= nowMinutes && !ongoing;
    if (start > nowMinutes && (nextAt === null || start < nextAt)) nextAt = start;
    timed.push({
      at: start,
      order: 0,
      row: {
        ...base,
        lead: time ?? "",
        leadTone: "time",
        sub: [placeText(event.location), durationLabel(time, event.endTime)].filter(Boolean).join("・"),
        ...(ongoing ? { badge: "進行中" } : {}),
        ...(past ? { past: true } : {}),
      },
    });
  }
  // 次の予定(いまより後で、いちばん近い1件)に「あと19分」の印。
  if (nextAt !== null) {
    const next = timed.find((entry) => entry.at === nextAt && entry.row.kind === "event");
    if (next) {
      next.row.badge = untilLabel(nextAt - nowMinutes);
      next.row.leadTone = "next";
    }
  }

  const untimed: TodayRow[] = [];
  for (const task of tasks) {
    if (task.completed || task.parentTaskId || task.dueDate !== today || (task.id && lateIds.has(task.id))) continue;
    const category = getScheduleCategory(task.category).label;
    const row = {
      key: `t:${task.id ?? task.title}`,
      kind: "task" as const,
      date: today,
      title: task.title,
      sub: task.priority === "high" ? `優先度 高・${category}` : category,
      taskId: task.id,
    };
    const at = toMinutes(task.dueTime);
    if (at === null) untimed.push({ ...row, lead: "今日中", leadTone: "muted" });
    else timed.push({ at, order: 1, row: { ...row, lead: task.dueTime ?? "", leadTone: "time" } });
  }

  const timedRows = timed.sort((a, b) => a.at - b.at || a.order - b.order).map((entry) => entry.row);
  const rows = [...lateRows, ...allDay, ...timedRows.filter((row) => !row.past), ...untimed, ...timedRows.filter((row) => row.past)];
  if (rows.length > 0) return { rows, overdueMore: Math.max(0, lateBefore.length - OVERDUE_ROWS), fallback: false };

  const ahead = upcomingRows(events, tasks, aheadDates(today).slice(1), UPCOMING_ROWS).map<TodayRow>((row) => ({
    key: row.key,
    kind: row.kind,
    date: row.date,
    lead: dayLead(row.date, today),
    leadTone: "muted",
    title: row.title,
    sub: row.time ?? (row.kind === "event" ? "終日" : ""),
    ...(row.meeting ? { meeting: row.meeting } : {}),
  }));
  return { rows: ahead, overdueMore: 0, fallback: true };
}

export type PaceTone = "good" | "watch" | "over";

/**
 * 使うペースのひとこと。使った割合(使った額 ÷ 使える額の全部)を、給料日までの日の進み具合と比べる。
 * 日の進みより 5 ポイントまで多いなら「いいペース」、20 ポイントまでなら「少し早いペース」、それより多ければ「使いすぎ気味」。
 */
export function spendPace(input: { remaining: number; spent: number; periodDays: number; daysLeft: number }): { label: string; tone: PaceTone } {
  if (input.remaining < 0) return { label: "予算を超えています", tone: "over" };
  const usable = input.spent + input.remaining;
  const used = usable > 0 ? input.spent / usable : 0;
  const elapsed = input.periodDays > 0 ? Math.min(1, Math.max(0, (input.periodDays - input.daysLeft) / input.periodDays)) : 0;
  const ahead = used - elapsed;
  if (ahead <= 0.05) return { label: "いいペース", tone: "good" };
  if (ahead <= 0.2) return { label: "少し早いペース", tone: "watch" };
  return { label: "使いすぎ気味", tone: "over" };
}

export interface SpendPreset {
  key: string;
  /** ボタンに出す名前(店の名前が短ければ店、長ければ分類)。 */
  label: string;
  amount: number;
  category: string;
  method?: string;
  store?: string;
}

/** いつもの支出を探す日数・1回押すだけで入れてよい金額の上限・店の名前をそのまま出す長さの上限・「いつもの」と呼ぶ回数。 */
const PRESET_LOOKBACK_DAYS = 90;
const PRESET_MAX_AMOUNT = 5000;
const PRESET_LABEL_MAX = 6;
const PRESET_MIN_COUNT = 2;

interface SpendRow {
  type: string;
  amount: number;
  category: string;
  method?: string;
  store?: string;
  date: string;
  isFixed: boolean;
  createdAt: number;
}

/**
 * 「いつもの支出」: 直近90日の支出を「名前＋金額」でまとめ、2回以上入れた物を、回数の多い順(同じなら日付の新しい順)に、
 * 名前の違う物を limit 件。1回きりの買い物は「いつもの」にしない。
 * 固定費と、5,000円を超える物は入れない(1回押すだけで記録するので、間違えても小さく済む物だけ)。
 */
export function quickSpendPresets(rows: SpendRow[], today: string, limit = SPEND_PRESETS): SpendPreset[] {
  const since = toDateStr(addDays(parseISO(today), -PRESET_LOOKBACK_DAYS));
  const groups = new Map<string, { preset: SpendPreset; count: number; lastDate: string; last: number }>();
  for (const row of rows) {
    if (row.type !== "expense" || row.isFixed || !(row.amount > 0) || row.amount > PRESET_MAX_AMOUNT) continue;
    if (row.date < since || row.date > today) continue;
    const store = row.store?.trim() ?? "";
    const label = store && [...store].length <= PRESET_LABEL_MAX ? store : row.category?.trim() || "その他";
    const key = `${label}|${row.amount}`;
    const preset: SpendPreset = { key, label, amount: row.amount, category: row.category, method: row.method, store: store || undefined };
    const group = groups.get(key);
    if (!group) groups.set(key, { preset, count: 1, lastDate: row.date, last: row.createdAt });
    else {
      group.count += 1;
      // 記録に使う支払い方法と店の名前は、いちばん新しい回の物。
      if (row.date > group.lastDate || (row.date === group.lastDate && row.createdAt > group.last)) {
        group.lastDate = row.date;
        group.last = row.createdAt;
        group.preset = preset;
      }
    }
  }
  const picked: SpendPreset[] = [];
  const names = new Set<string>();
  const usual = [...groups.values()].filter((group) => group.count >= PRESET_MIN_COUNT);
  for (const group of usual.sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate) || b.last - a.last)) {
    if (names.has(group.preset.label)) continue;
    names.add(group.preset.label);
    picked.push(group.preset);
    if (picked.length === limit) break;
  }
  return picked;
}

export interface BillingSoon {
  id: string;
  title: string;
  amount: number;
  date: string;
  days: number;
  /** 押した時に開くお金管理のタブ。家賃などの固定費は「固定費」、それ以外は「サブスク」。 */
  tab: "fixed" | "subs";
  /** 7日以内に引き落とされる件数と合計(この1件を含む)。 */
  soonCount: number;
  soonTotal: number;
}

/** 7日以内に引き落とされる物のうち、いちばん近い1件(同じ日なら金額の大きい方)。止めている物は数えない。無ければ null。 */
export function nextBilling(items: SubscriptionItem[], today: string, withinDays = BILLING_SOON_DAYS): BillingSoon | null {
  const soon = items
    .map((item) => ({ item, next: nextBillingDate(item, today) }))
    .filter((entry): entry is { item: SubscriptionItem; next: string } => entry.next !== null)
    .map((entry) => ({ ...entry, days: daysUntil(entry.next, today) }))
    .filter((entry) => entry.days >= 0 && entry.days <= withinDays)
    .sort((a, b) => a.next.localeCompare(b.next) || b.item.cost.amount - a.item.cost.amount);
  const first = soon[0];
  if (!first) return null;
  return {
    id: first.item.cost.id ?? first.item.cost.title,
    title: first.item.cost.title,
    amount: first.item.cost.amount,
    date: first.next,
    days: first.days,
    tab: isFixedExpense(first.item.cost) ? "fixed" : "subs",
    soonCount: soon.length,
    soonTotal: soon.reduce((sum, entry) => sum + entry.item.cost.amount, 0),
  };
}

function billingDay(days: number): string {
  if (days <= 0) return "今日";
  if (days === 1) return "あした";
  if (days === 2) return "あさって";
  return `${days}日後`;
}

export type ConcernKind = "mail" | "waiting" | "budget" | "billing" | "reauth" | "setup";

export interface Concern {
  id: string;
  /** 何の行か(左のアイコンを決める)。 */
  kind: ConcernKind;
  /** 赤＝放っておくと困る(メール・返信待ち・予算超え)。琥珀＝近い予定と、設定の残り(引き落とし・連携・住所)。 */
  tone: "red" | "amber";
  text: string;
  note?: string;
  /** 右の押す所の字。 */
  cta: string;
  to?: string;
  /** 画面を移らずに開く物。expense / event は足す画面、mail はメールの中身のシート。 */
  action?: "expense" | "event" | "mail";
}

export interface ConcernInput {
  /** まだ手を付けていないメール(受信トレイの「すべて」と同じ数え方)と、重要な未読。latest はシートに出す1通。 */
  mail?: { count: number; important: number; latest?: { name: string; subject: string } } | null;
  /** 返信待ち(src/lib/replyWaiting.ts)。待っている日数の長い順。 */
  waiting: { emailId: string; name: string; waitingDays: number }[];
  /** 今のペースだと給料日までに超えそうなカテゴリ予算。 */
  forecasts: { category: string; projectedOver: number }[];
  /** 7日以内の引き落とし(nextBilling)。 */
  billing?: BillingSoon | null;
  /** 連携が切れている Gmail のアカウント。 */
  reauthEmails: string[];
  /** 「LIFE HUB をそろえる」のまだ済んでいない項目。 */
  setupItems: { id: string; label: string; to?: string; action?: "expense" | "event" }[];
}

/**
 * 「気になること」の行。その時に当てはまる物だけを、困る物から順に。無ければ空(欄ごと出さない)。
 * 期限切れのやることは「今日」の一覧の先頭に出すので、ここには入れない(2026-12-17)。
 */
export function buildConcerns(input: ConcernInput): Concern[] {
  const rows: Concern[] = [];
  const mail = input.mail;
  if (mail && (mail.count > 0 || mail.important > 0)) {
    rows.push({
      id: "mail",
      kind: "mail",
      tone: "red",
      text: mail.count > 0 ? `未処理のメール ${mail.count}通` : `重要な未読メール ${mail.important}通`,
      ...(mail.latest ? { note: `${mail.latest.name}「${mail.latest.subject}」` } : {}),
      cta: "開く",
      to: "/gmail",
      ...(mail.latest ? { action: "mail" as const } : {}),
    });
  }
  for (const item of input.waiting) {
    rows.push({
      id: `waiting:${item.emailId}`,
      kind: "waiting",
      tone: "red",
      text: `${item.name} からの返信を ${item.waitingDays}日待っています`,
      cta: "開く",
      to: `/gmail/mail/${item.emailId}`,
    });
  }
  for (const forecast of input.forecasts) {
    rows.push({
      id: `budget:${forecast.category}`,
      kind: "budget",
      tone: "red",
      text: `${forecast.category}が給料日までに予算を超えそう`,
      note: `このままだと約¥${Math.round(forecast.projectedOver).toLocaleString()}超え`,
      cta: "見る",
      to: "/records/expense",
    });
  }
  const billing = input.billing;
  if (billing) {
    rows.push({
      id: `billing:${billing.id}`,
      kind: "billing",
      tone: "amber",
      text: `${billingDay(billing.days)} ${billing.title} ¥${Math.round(billing.amount).toLocaleString()}`,
      note:
        billing.soonCount > 1
          ? `7日以内の引き落とし ${billing.soonCount}件・合計 ¥${Math.round(billing.soonTotal).toLocaleString()}`
          : `${Number(billing.date.slice(5, 7))}/${Number(billing.date.slice(8, 10))} に引き落とし`,
      cta: "見る",
      to: `/records/expense?tab=${billing.tab}`,
    });
  }
  for (const email of input.reauthEmails) {
    rows.push({ id: `reauth:${email}`, kind: "reauth", tone: "amber", text: `${email} の連携が切れています`, cta: "つなぐ", to: "/settings?section=settings-gmail" });
  }
  for (const item of input.setupItems) {
    rows.push({ id: `setup:${item.id}`, kind: "setup", tone: "amber", text: item.label, cta: "入れる", to: item.to, action: item.action });
  }
  return rows;
}

export interface TripPrepStep {
  key: "lodging" | "transport" | "plan" | "packing";
  label: string;
  done: boolean;
  /** 名前の下の小さな字(「登録済み」「7件」「2/4」「まだ」)。 */
  note: string;
}

export interface TripFacts {
  /** しおりに入っている「宿泊」「移動」の予定の数と、それ以外(観光・食事など)の数。 */
  lodging: number;
  transport: number;
  plans: number;
  packed: number;
  packingTotal: number;
}

/** 旅行の準備の進み具合(帯を押すと開く、節のある線): 宿 → 移動 → 日程 → 持ち物。 */
export function tripPrepSteps(facts: TripFacts): TripPrepStep[] {
  const packedAll = facts.packingTotal > 0 && facts.packed >= facts.packingTotal;
  return [
    { key: "lodging", label: "宿", done: facts.lodging > 0, note: facts.lodging > 0 ? "登録済み" : "まだ" },
    { key: "transport", label: "移動", done: facts.transport > 0, note: facts.transport > 0 ? "登録済み" : "まだ" },
    { key: "plan", label: "日程", done: facts.plans > 0, note: facts.plans > 0 ? `${facts.plans}件` : "まだ" },
    { key: "packing", label: "持ち物", done: packedAll, note: facts.packingTotal > 0 ? `${facts.packed}/${facts.packingTotal}` : "まだ" },
  ];
}

/** 線を緑に伸ばす所: 先頭から続けて済んでいる節の数(0〜4)。 */
export function tripPrepLead(steps: TripPrepStep[]): number {
  const firstOpen = steps.findIndex((step) => !step.done);
  return firstOpen === -1 ? steps.length : firstOpen;
}

/** 旅行の帯の、名前の下のひとこと(日付の右)。持ち物の残り → そろった → 予定の数、の順で1つだけ。 */
export function tripBandNote(facts: TripFacts | null | undefined): string {
  if (!facts) return "";
  const left = facts.packingTotal - facts.packed;
  if (facts.packingTotal > 0 && left > 0) return `持ち物 あと${left}つ`;
  if (facts.packingTotal > 0) return "持ち物 そろいました";
  const plans = facts.lodging + facts.transport + facts.plans;
  return plans > 0 ? `予定 ${plans}件` : "";
}
