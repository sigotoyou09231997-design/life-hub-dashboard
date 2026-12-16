import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { format, parseISO } from "date-fns";
import { ja } from "date-fns/locale";
import { ArrowRight } from "lucide-react";
import { db } from "../db/schema";
import { todayStr } from "../lib/date";
import { occursOn } from "../lib/eventSpan";
import { isUnhandledEmail, parseSender } from "../lib/gmail";
import { pullBlockedSendersIfDue } from "../lib/blockedSenders";
import { useTripCover } from "../hooks/useTripCover";
import { usePayPeriodBudget } from "../hooks/usePayPeriodBudget";
import { useHubMotion } from "../hooks/useHubMotion";
import { useReplyWaiting } from "../hooks/useReplyWaiting";
import { useGoogleCalendarAutoSync } from "../hooks/useGoogleCalendarAutoSync";
import { useSoccerAutoSync } from "../hooks/useSoccerAutoSync";
import { useWithoutPendingDeletes } from "../hooks/usePendingDeletes";
import { useHiddenFeatures } from "../hooks/useHiddenFeatures";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { useNow } from "../hooks/useNow";
import { useNotificationSignals } from "../lib/notificationSignals";
import { useHomeAddress } from "../lib/homePlace";
import { computeSetupProgress, isSetupChecklistSuppressed } from "../lib/setupChecklist";
import { isCalendarSyncEnabled } from "../lib/googleCalendar";
import { pairSubscriptions } from "../lib/subscriptions";
import { aheadDates, buildConcerns, nextBilling, todayRows, tripRing, type TripFacts } from "../lib/homeLayout";
import { CountingAmount } from "../components/ui/CountingAmount";
import { openQuickAdd } from "../components/layout/AddChooser";
import { toggleTaskCompletion } from "../components/tasks/TaskList";
import { TripInviteBanner } from "../components/trips/TripInviteBanner";
import { InlineExpenseEntry } from "../components/home/InlineExpenseEntry";
import { HomeMoney } from "../components/home/HomeMoney";
import { HomeToday } from "../components/home/HomeToday";
import { HomeAttention } from "../components/home/HomeAttention";
import { HomeMailSheet } from "../components/home/HomeMailSheet";
import { HomeTrip, HomeTripInvite } from "../components/home/HomeTrip";

/** 旅行の帯のひとことに出す日付(「12/19〜12/22」)。 */
function shortRange(start: string, end: string): string {
  const day = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
  return start === end ? day(start) : `${day(start)}〜${day(end)}`;
}

/**
 * ホーム(TOP)。2026-12-17 に、かたまりを4つにまとめ直した(何を出すかは src/lib/homeLayout.ts):
 *   1. お金 … 今月あと使える額・使うペース・いつもの支出(HomeMoney)
 *   2. 今日 … 期限切れのやること → 今日の予定とやることを時刻の順に1つの一覧(HomeToday)
 *   3. 気になること … その時に当てはまる物だけを1件1行(HomeAttention。無い日は欄ごと出さない)
 *   4. 次の旅行 … 写真の帯。スマホは押すと準備の進み具合(HomeTrip)
 * 7日の帯・次の請求・Gmail のタイル・AI ニュースは、ホームからは外した(それぞれの画面にある。近い引き落としと
 * 未処理のメールは「気になること」の1行になった)。
 * DOM の順番はスマホの並び順。PC の並び(上の段 = お金＋旅行、下の段 = 今日＋気になること)は pages/home-board.css。
 */
export default function TopPage() {
  const motionRef = useHubMotion<HTMLDivElement>();
  const today = todayStr();
  const dates = aheadDates(today);
  const desktop = useIsDesktop();
  // 「あと19分」を、開いたまま進める(1分ごと)。
  const now = new Date(useNow(60_000));
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  // 何日かにまたがる予定(宿泊など)は初日の date しか索引に載らないので、全部見てから絞る(src/lib/eventSpan.ts)。
  // 「削除しました・元に戻す」の5秒間は、まだ本当には消していない(src/lib/deferredDelete.ts)ので、ホームでも除く。
  const eventsResult = useWithoutPendingDeletes(
    "calendarEvents",
    useLiveQuery(() => db.calendarEvents.filter((event) => dates.some((date) => occursOn(event, date))).toArray(), [today]),
  );
  const tasksResult = useWithoutPendingDeletes(
    "tasks",
    useLiveQuery(() => db.tasks.where("dueDate").anyOf(dates).toArray(), [today]),
  );

  const { data: budget } = usePayPeriodBudget();
  // 給与がまだ無い時の「今月のお金」。給与が無くても分かる今月の支出を出す(UI/UX 調査メモ A-4)。
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthSpending = useLiveQuery(async () => {
    const rows = await db.transactions.where("date").between(monthStart, today, true, true).toArray();
    const expenses = rows.filter((row) => row.type === "expense");
    const latest = [...expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)[0];
    return {
      total: expenses.reduce((sum, row) => sum + row.amount, 0),
      count: expenses.length,
      today: expenses.filter((row) => row.date === today).reduce((sum, row) => sum + row.amount, 0),
      latest: latest ? latest.store || latest.category : null,
    };
  }, [monthStart, today]);

  // 設定の「使う機能」で隠した機能は、ホームのかたまりも出さない(src/lib/hiddenFeatures.ts)。
  const hiddenFeatures = useHiddenFeatures();
  const hide = {
    schedule: hiddenFeatures.includes("schedule"),
    money: hiddenFeatures.includes("money"),
    gmail: hiddenFeatures.includes("gmail"),
    trips: hiddenFeatures.includes("trips"),
  };
  // Googleカレンダーの同期を入にしてあれば、開いた時に同期する(10分に1回まで)。
  useGoogleCalendarAutoSync();
  useSoccerAutoSync();

  // ブロック中の送信者リストは端末ごとのローカルで、同期の対象外。TOP は受信トレイを開かずに眺める画面なので、
  // ここでも取り込む(src/lib/blockedSenders.ts)。
  const gmailAccounts = useLiveQuery(() => db.gmailAccounts.toArray(), []);
  useEffect(() => {
    for (const account of gmailAccounts ?? []) {
      if (account.id) void pullBlockedSendersIfDue(account.id, account.email);
    }
  }, [gmailAccounts]);

  // 「気になること」のメールの行と、そのシートに出す1通。数え方は受信トレイの「すべて」・朝の通知と同じ。
  const mail = useLiveQuery(async () => {
    const accounts = await db.gmailAccounts.toArray();
    if (accounts.length === 0) return null;
    const [blocked, allEmails] = await Promise.all([db.blockedSenders.toArray(), db.syncedEmails.toArray()]);
    const blockedSet = new Set(blocked.map((item) => `${item.accountId}:${item.email}`));
    const visible = allEmails.filter((email) => !blockedSet.has(`${email.accountId}:${parseSender(email.from).email.toLowerCase()}`));
    const newest = (list: typeof visible) => [...list].sort((a, b) => b.receivedAt - a.receivedAt)[0] ?? null;
    const unhandled = visible.filter(isUnhandledEmail);
    const important = visible.filter((email) => email.importantAt && !email.readAt && email.status !== "sent");
    return { count: unhandled.length, important: important.length, latest: newest(unhandled) ?? newest(important) };
  }, []);
  const [mailOpen, setMailOpen] = useState(false);

  // 「気になること」の材料: メール・返信待ち・予算超えの予兆・近い引き落とし・連携切れ・そろえるの残り。
  const replyWaiting = useReplyWaiting();
  const signals = useNotificationSignals();
  const homeAddress = useHomeAddress();
  const [setupSuppressed] = useState(() => isSetupChecklistSuppressed(Date.now()));
  const setupFacts = useLiveQuery(async () => {
    const [salaries, expenses, events, accounts] = await Promise.all([
      db.salaries.count(),
      db.transactions.filter((row) => row.type === "expense").count(),
      db.calendarEvents.count(),
      db.gmailAccounts.toArray(),
    ]);
    return { salary: salaries > 0, expense: expenses > 0, event: events > 0, googleCalendar: accounts.some(isCalendarSyncEnabled) };
  }, []);
  const setupProgress = setupFacts ? computeSetupProgress({ ...setupFacts, homeAddress: homeAddress.trim().length > 0 }, hiddenFeatures) : null;
  const subscriptionItems = useLiveQuery(async () => pairSubscriptions(await db.fixedCosts.toArray(), await db.subscriptionDetails.toArray()), []);
  const concerns = buildConcerns({
    mail:
      hide.gmail || !mail
        ? null
        : { count: mail.count, important: mail.important, ...(mail.latest ? { latest: { name: parseSender(mail.latest.from).name, subject: mail.latest.subject || "(件名なし)" } } : {}) },
    waiting: hide.gmail
      ? []
      : (replyWaiting ?? []).map((item) => ({ emailId: item.email.id ?? "", name: parseSender(item.email.from).name, waitingDays: item.waitingDays })),
    forecasts: hide.money ? [] : signals.budgetForecasts.filter((f) => f.willExceed),
    billing: hide.money || !subscriptionItems ? null : nextBilling(subscriptionItems, today),
    reauthEmails: hide.gmail ? [] : (gmailAccounts ?? []).filter((account) => account.reauthRequiredAt).map((account) => account.email),
    setupItems: setupSuppressed || !setupProgress || setupProgress.complete ? [] : setupProgress.items.filter((item) => !item.done),
  });

  // 「今日」の一覧(src/lib/homeLayout.ts)。期限切れは、まだ終わっていない・期日を過ぎたやること(今日の時刻を過ぎた物も含む)。
  const tasks = useMemo(() => (tasksResult ?? []).filter((task) => !task.parentTaskId), [tasksResult]);
  const todayList = todayRows({ events: eventsResult ?? [], tasks, overdue: signals.overdueTasks, today, nowMinutes });
  const completeTask = (taskId: string) => {
    const task = tasks.find((item) => item.id === taskId) ?? signals.overdueTasks.find((item) => item.id === taskId);
    if (task && !task.completed) void toggleTaskCompletion(task);
  };

  const tripsResult = useLiveQuery(() => db.trips.toArray(), []);
  const featuredTrip =
    tripsResult?.find((trip) => trip.status === "ongoing") ??
    [...(tripsResult ?? [])].filter((trip) => trip.status === "planning").sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  // ホームの写真は帯なので 640px で足りる(表紙と同じ 1400px だと 257KB で、最初の表示を遅らせていた)。
  const tripCover = useTripCover(featuredTrip?.name ?? "", featuredTrip?.destination ?? "", 640);
  const tripFacts = useLiveQuery<TripFacts | null>(async () => {
    const id = featuredTrip?.id;
    if (!id) return null;
    const [packing, schedule] = await Promise.all([db.tripPackingItems.where("tripId").equals(id).toArray(), db.tripSchedule.where("tripId").equals(id).toArray()]);
    const lodging = schedule.filter((item) => item.type === "lodging").length;
    const transport = schedule.filter((item) => item.type === "transport").length;
    return { lodging, transport, plans: schedule.length - lodging - transport, packed: packing.filter((item) => item.checked).length, packingTotal: packing.length };
  }, [featuredTrip?.id]);

  const heading = format(parseISO(today), "M月d日 EEEE", { locale: ja });
  const blocks = `${hide.money ? " no-money" : ""}${hide.schedule ? " no-today" : ""}${hide.trips ? " no-trip" : ""}${concerns.length === 0 ? " no-attention" : ""}`;

  return (
    <div className={`hm-home${blocks}`} ref={motionRef}>
      {/* 1. お金。給与がまだ無い時は、今までどおり「今月の支出」(その場で1件入れる形・給与の登録への入口)。 */}
      {hide.money ? null : budget ? (
        <section className="hm-block hm-block--money" data-reveal="1" aria-label="今月のお金">
          <HomeMoney budget={budget} />
        </section>
      ) : (
        <section className="hm-block hm-block--money lh-home hm-unset" data-reveal="1" aria-label="今月のお金">
          {/* 中にリンクが2つあるので、カードそのものはリンクにしない。 */}
          <div className="warm-card lh-money is-unset">
            {monthSpending?.count === 0 ? (
              <InlineExpenseEntry />
            ) : (
              <>
                <span className="lh-money__label">今月の支出</span>
                <p className="warm-amount">
                  <small>¥</small>
                  <CountingAmount value={monthSpending?.total} resetKey={monthStart} showDelta />
                </p>
                <p className="lh-money__line">
                  <span>
                    記録 <b>{monthSpending?.count ?? 0}件</b>
                  </span>
                  <span aria-hidden="true">・</span>
                  <span>
                    今日 <b>¥{(monthSpending?.today ?? 0).toLocaleString()}</b>
                  </span>
                  {monthSpending?.latest && (
                    <>
                      <span aria-hidden="true">・</span>
                      <span>さいご {monthSpending.latest}</span>
                    </>
                  )}
                </p>
                <p className="warm-amount__note">給与を入れると、給料日まで1日いくら使えるかも出ます</p>
                <div className="lh-money__actions">
                  <Link to="/records/expense?new=salary" className="lh-money__cta">
                    給与を登録する
                  </Link>
                  <Link to="/records/expense?tab=history" className="warm-card__foot">
                    支出を見る <ArrowRight size={14} />
                  </Link>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* 別のアカウントから届いた、旅行への招待(supabase/sql/034)。無い間は何も出ない。 */}
      <TripInviteBanner />

      {/* 2. 今日: 期限切れのやること → 今日の予定とやること(時刻の順)。 */}
      {!hide.schedule && (
        <section className="hm-block hm-block--today" data-reveal="2" aria-labelledby="hm-today-title">
          <div className="hm-sec">
            <h2 id="hm-today-title">今日</h2>
            <span className="hm-sec__note">{heading}</span>
            <Link to="/schedule" className="hm-sec__go">
              すべて見る
            </Link>
          </div>
          <HomeToday list={todayList} ready={eventsResult !== undefined && tasksResult !== undefined} onComplete={completeTask} onAdd={(kind) => openQuickAdd(kind)} />
        </section>
      )}

      {/* 3. 気になること(その時に当てはまる物だけ)。無い日は欄ごと出さない。 */}
      {concerns.length > 0 && (
        <section className="hm-block hm-block--attention" data-reveal="3" aria-labelledby="hm-attention-title">
          <div className="hm-sec">
            <h2 id="hm-attention-title">気になること</h2>
            <span className="hm-sec__note">{concerns.length}件</span>
          </div>
          <HomeAttention concerns={concerns} onMail={mail?.latest ? () => setMailOpen(true) : undefined} />
        </section>
      )}

      {/* 4. 次の旅行: 写真の帯。旅行がまだ無ければ、1行の入口。 */}
      {!hide.trips && (
        <section className="hm-block hm-block--trip" data-reveal="4" aria-label="次の旅行">
          {tripsResult === undefined ? (
            <div className="hm-card hm-trip is-loading" aria-hidden="true" />
          ) : featuredTrip ? (
            <HomeTrip
              trip={featuredTrip}
              cover={tripCover}
              ring={tripRing(featuredTrip, today)}
              when={shortRange(featuredTrip.startDate, featuredTrip.endDate)}
              facts={tripFacts}
              desktop={desktop}
            />
          ) : (
            <HomeTripInvite />
          )}
        </section>
      )}

      <HomeMailSheet open={mailOpen} onClose={() => setMailOpen(false)} email={mail?.latest ?? null} count={mail?.count ?? 0} />
    </div>
  );
}
