import { IS_DEMO } from "../lib/demoMode";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { parseISO } from "date-fns";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Calendar as CalendarIcon, CheckSquare, Sparkles } from "lucide-react";
import { db } from "../db/schema";
import type { CalendarEvent, JobApplication, Task } from "../types";
import { parseDate, todayStr } from "../lib/date";
import { AREA_ACCENT_STYLE } from "../lib/areaColors";
import { PageHeader } from "../components/ui/PageHeader";
import { Sheet } from "../components/ui/Sheet";
import { PageFab } from "../components/ui/PageFab";
import { Tabs } from "../components/ui/Tabs";
import { EventForm } from "../components/calendar/EventForm";
import { TaskForm } from "../components/tasks/TaskForm";
import { EventScanForm } from "../components/schedule/EventScanForm";
import { ADD_METHOD_OPTIONS, type AddMethod } from "../components/plan/addMethod";
import { TodayView } from "../components/schedule/TodayView";
import { CalendarView } from "../components/schedule/CalendarView";
import { ListView } from "../components/schedule/ListView";
import { JobApplicationList } from "../components/jobs/JobApplicationList";
import { JobDashboard } from "../components/jobs/JobDashboard";
import { JobApplicationForm } from "../components/jobs/JobApplicationForm";
import type { TripAgendaEntry } from "../components/schedule/TripAgendaList";
import { useToast } from "../components/ui/ToastProvider";
import { useConfirm } from "../components/ui/ConfirmProvider";
import { deleteRowWithUndo, quoted } from "../components/ui/undoToast";
import { useWithoutPendingDeletes } from "../hooks/usePendingDeletes";
import { ListSkeleton } from "../components/ui/ListSkeleton";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { useReplyWaiting } from "../hooks/useReplyWaiting";
import { useGoogleCalendarAutoSync } from "../hooks/useGoogleCalendarAutoSync";
import { useSoccerAutoSync } from "../hooks/useSoccerAutoSync";
import { usePullToRefresh } from "../hooks/usePullToRefresh";
import { PullToRefreshIndicator } from "../components/ui/PullToRefreshIndicator";
import { refreshScheduleSources } from "../lib/scheduleRefresh";
import { useScheduleStatus } from "../hooks/usePageStatus";

type Tab = "today" | "calendar" | "list" | "jobs";
type EditingEvent = CalendarEvent | "new" | null;
type EditingJob = JobApplication | "new" | null;
type EditingTask =
  | { mode: "new" }
  | { mode: "edit"; task: Task }
  | { mode: "subtask"; parentId: string }
  | null;

function tabFromView(view: string | null): Tab {
  if (view === "calendar") return "calendar";
  if (view === "list") return "list";
  // デモ(/demo)では就活のタブを出さない(2026-11-27。応募先の企業にも見せる見本なので)。?view=jobs で来ても今日へ。
  if (view === "jobs" && !IS_DEMO) return "jobs";
  return "today";
}

export default function SchedulePage() {
  const scheduleStatus = useScheduleStatus();
  const showToast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => tabFromView(searchParams.get("view")));

  // TopPage's 予定/タスク tiles and AppHeader's overdue-task notices link to
  // /schedule?view=... while this page may already be mounted (same route,
  // only the query changes) — re-sync the tab in that case rather than
  // relying solely on the initial state above.
  useEffect(() => {
    setTab(tabFromView(searchParams.get("view")));
  }, [searchParams]);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(todayStr());
  // ホームの「今日」の予定の行(HomeToday)から ?date=YYYY-MM-DD で来たら、その日を選んだ状態でカレンダーを開く(2026-10-18)。
  useEffect(() => {
    const date = searchParams.get("date");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setSelectedDate(date);
      setCurrentMonth(parseISO(date));
    }
  }, [searchParams]);
  const [addTypeOpen, setAddTypeOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EditingEvent>(null);
  const [editingTask, setEditingTask] = useState<EditingTask>(null);
  const [editingJob, setEditingJob] = useState<EditingJob>(null);
  const [scanOpen, setScanOpen] = useState(false);
  // 「予定を追加」の画面の切り替え(入力して追加 / 文章・写真から)。閉じたら入力側に戻す。
  const [addMethod, setAddMethod] = useState<AddMethod>("form");
  // カレンダーの週表示で時刻の枠を押して開いた時の開始時刻。閉じたら忘れる
  // (残すと、次に「＋」から開いた予定にも同じ時刻が入ってしまう)。
  const [addStartTime, setAddStartTime] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (editingEvent === null) {
      setAddMethod("form");
      setAddStartTime(undefined);
    }
  }, [editingEvent]);

  /** 文章・写真から入れ終わった時(「＋ → 写真・文章」も「予定を追加」の切り替えも同じ)。
   * 入った予定をすぐ見られるよう、カレンダーをその日へ動かす。 */
  function handleScanSaved(message: string, firstDate: string) {
    setScanOpen(false);
    setEditingEvent(null);
    setSelectedDate(firstDate);
    setCurrentMonth(parseDate(firstDate));
    showToast(message);
  }

  // アプリアイコン長押しのショートカット(vite.config.ts の manifest.shortcuts)から
  // ?new=event / ?new=task で来たときは、その追加フォームを開いた状態で始める。
  // 開いたら印はURLから消す — 残すと、閉じたあとの再読み込みや戻るでまた開く。
  useEffect(() => {
    const requested = searchParams.get("new");
    if (requested !== "event" && requested !== "task") return;
    if (requested === "event") setEditingEvent("new");
    else setEditingTask({ mode: "new" });
    const rest = new URLSearchParams(searchParams);
    rest.delete("new");
    setSearchParams(rest, { replace: true });
  }, [searchParams, setSearchParams]);

  const jobsResult = useLiveQuery(() => db.jobApplications.toArray(), []);
  const eventsResult = useLiveQuery(() => db.calendarEvents.toArray(), []);
  const tasksResult = useLiveQuery(() => db.tasks.toArray(), []);
  const tripScheduleResult = useLiveQuery(() => db.tripSchedule.toArray(), []);
  const tripsResult = useLiveQuery(() => db.trips.toArray(), []);
  // 「削除しました・元に戻す」の間は、まだ DB にある行を隠す(UI/UX 調査メモ 第4弾 A-2、
  // src/lib/deferredDelete.ts)。ここで除くと、今日・カレンダーの印・一覧のどれからも一緒に消える。
  const events = useWithoutPendingDeletes("calendarEvents", eventsResult) ?? [];
  const tasks = useWithoutPendingDeletes("tasks", tasksResult) ?? [];
  const showSkeleton = useDelayedFlag(eventsResult === undefined || tasksResult === undefined);

  const tripNameById = new Map((tripsResult ?? []).map((t) => [t.id, t.name]));
  const tripAgenda: TripAgendaEntry[] = (tripScheduleResult ?? []).map((s) => ({
    id: s.id!,
    tripId: s.tripId,
    tripName: tripNameById.get(s.tripId) ?? "旅行",
    date: s.date,
    endDate: s.endDate,
    startTime: s.startTime,
    endTime: s.endTime,
    title: s.title,
    location: s.location,
  }));

  const addDefaultDate = tab === "calendar" ? selectedDate : todayStr();
  // 就活の応募先に、Gmailの返信待ちを添える(src/lib/replyWaiting.ts)。
  const replyWaiting = useReplyWaiting();
  // Googleカレンダーの取り込みを入にしてあれば、開いた時に取り込む(10分に1回まで)。
  useGoogleCalendarAutoSync();
  useSoccerAutoSync();
  // 画面を下へ引っ張ると、端末間の同期と Googleカレンダーの取り込みを今すぐ走らせる
  // (UI/UX 調査メモ 第4弾 A-7。中身は src/lib/scheduleRefresh.ts)。指で触った時だけ。
  const pull = usePullToRefresh(async () => {
    const result = await refreshScheduleSources();
    showToast(result.message, result.tone);
  });

  function handleEditTask(task: Task) {
    setEditingTask({ mode: "edit", task });
  }
  function handleAddSubtask(parentId: string) {
    setEditingTask({ mode: "subtask", parentId });
  }
  // 予定は確認を聞かずに消し、5秒間「元に戻す」を出す(UI/UX 調査メモ 第4弾 A-2)。
  // 本当に消す(元メールのリンクも一緒に。src/lib/undoableDeletes.ts)のは、お知らせが閉じた時。
  function handleDeleteEvent(id: string) {
    const title = events.find((e) => e.id === id)?.title;
    deleteRowWithUndo("calendarEvent", id, `${quoted(title) || "予定"}を削除しました`);
  }
  async function handleDeleteJob(application: JobApplication) {
    if (!application.id) return;
    if (!(await confirm({ title: `「${application.companyName}」を削除します。よろしいですか?` }))) return;
    // カレンダーへ入れた予定は消さない — 応募先の記録をやめても、その日に
    // 面接があった事実は予定表に残しておきたい(消したいなら予定の側で消せる)。
    db.jobApplications.delete(application.id);
    showToast("削除しました");
  }

  return (
    <div ref={pull.containerRef} className="spatial-page planning-page micro-contrast pb-10 lg:pb-8" style={AREA_ACCENT_STYLE.schedule}>
      <PullToRefreshIndicator ref={pull.indicatorRef} phase={pull.phase} />
      <PageHeader title="予定・タスク" subtitle={scheduleStatus ?? ""} backTo="/" />

      <div className="spatial-page-tabs mx-5 mb-4 lg:mx-8 lg:mb-6 lg:max-w-[620px]">
        <Tabs
          options={[
            { value: "today", label: "今日" },
            { value: "calendar", label: "カレンダー" },
            { value: "list", label: "一覧" },
            ...(IS_DEMO ? [] : [{ value: "jobs" as const, label: "就活" }]),
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      <div className="spatial-page-content px-5 lg:px-8">
        {showSkeleton ? (
          <ListSkeleton />
        ) : (
          <div key={tab} className={`planning-workspace planning-workspace--${tab} animate-fade-in motion-reduce:animate-none`}>
        {tab === "today" && (
          <TodayView
            events={events}
            tasks={tasks}
            tripAgenda={tripAgenda}
            onEditEvent={(e) => setEditingEvent(e)}
            onDeleteEvent={handleDeleteEvent}
            onEditTask={handleEditTask}
            onAddSubtask={handleAddSubtask}
            onAddEvent={() => setEditingEvent("new")}
            onAddTask={() => setEditingTask({ mode: "new" })}
          />
        )}

        {tab === "calendar" && (
          <CalendarView
            events={events}
            tasks={tasks}
            tripAgenda={tripAgenda}
            currentMonth={currentMonth}
            onMonthChange={setCurrentMonth}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onEditEvent={(e) => setEditingEvent(e)}
            onDeleteEvent={handleDeleteEvent}
            onEditTask={handleEditTask}
            onAddSubtask={handleAddSubtask}
            onAddEvent={(date, startTime) => {
              // addDefaultDate は selectedDate を見るので、先に選んだ日を確定させてから開く。
              setSelectedDate(date);
              setAddStartTime(startTime);
              setEditingEvent("new");
            }}
          />
        )}

        {tab === "list" && (
          <ListView
            events={events}
            tasks={tasks}
            tripAgenda={tripAgenda}
            onEditEvent={(e) => setEditingEvent(e)}
            onDeleteEvent={handleDeleteEvent}
            onEditTask={handleEditTask}
            onAddSubtask={handleAddSubtask}
            onAddTask={() => setEditingTask({ mode: "new" })}
          />
        )}

        {tab === "jobs" && (
          <div className="space-y-4">
            <JobDashboard applications={jobsResult ?? []} />
            <JobApplicationList
              replyWaiting={replyWaiting}
              applications={jobsResult ?? []}
              onEdit={(application) => setEditingJob(application)}
              onDelete={handleDeleteJob}
              onAdd={() => setEditingJob("new")}
            />
          </div>
        )}
          </div>
        )}
      </div>

      {/* 就活タブにいるときは、選ばせずに応募先の入力へ直行する。「予定・タスク・応募先」の
          3択にすると、予定を足したいだけのときに毎回1つ余分に選ぶことになる。 */}
      <PageFab
        onClick={() => (tab === "jobs" ? setEditingJob("new") : setAddTypeOpen(true))}
        label={tab === "jobs" ? "応募先を追加" : "予定・タスクを追加"}
      >
        <Plus size={24} />
      </PageFab>

      <Sheet open={addTypeOpen} onClose={() => setAddTypeOpen(false)} title="何を追加しますか?">
        {/* 選ぶだけの画面なので、入力欄と同じ面ではなく「押す的」として見せる。 */}
        <div className="choice-grid choice-grid--three choice-grid--tiles">
          <button
            type="button"
            onClick={() => {
              setAddTypeOpen(false);
              setEditingEvent("new");
            }}
            className="choice-grid__option"
          >
            <span className="choice-grid__icon">
              <CalendarIcon size={22} />
            </span>
            <strong>予定</strong>
            <small>時間が決まっているもの</small>
          </button>
          <button
            type="button"
            onClick={() => {
              setAddTypeOpen(false);
              setEditingTask({ mode: "new" });
            }}
            className="choice-grid__option"
          >
            <span className="choice-grid__icon">
              <CheckSquare size={22} />
            </span>
            <strong>タスク</strong>
            <small>終わらせたいこと</small>
          </button>
          {/* 案内の文章・チラシ・スクショから、予定をまとめて起こす(読み取りはAI)。 */}
          <button
            type="button"
            onClick={() => {
              setAddTypeOpen(false);
              setScanOpen(true);
            }}
            className="choice-grid__option"
          >
            <span className="choice-grid__icon">
              <Sparkles size={22} />
            </span>
            <strong>写真・文章</strong>
            <small>から読み取る</small>
          </button>
        </div>
      </Sheet>

      <Sheet
        open={editingEvent !== null}
        onClose={() => setEditingEvent(null)}
        title={editingEvent === "new" ? "予定を追加" : "予定を編集"}
      >
        {editingEvent === "new" && (
          <Tabs className="mb-4" options={ADD_METHOD_OPTIONS} value={addMethod} onChange={setAddMethod} />
        )}
        {editingEvent === "new" && addMethod === "scan" ? (
          <EventScanForm onSaved={handleScanSaved} onCancel={() => setEditingEvent(null)} />
        ) : (
          editingEvent && (
            <EventForm
              initial={editingEvent === "new" ? undefined : editingEvent}
              defaultDate={addDefaultDate}
              defaultStartTime={editingEvent === "new" ? addStartTime : undefined}
              onSaved={(mode) => {
                setEditingEvent(null);
                // 編集して開いたのに「新しく追加しました」と出たら、更新先を見失っている
                // (EventForm参照)。文言を分けておかないとその食い違いに気付けない。
                showToast(mode === "updated" ? "変更を保存しました" : "新しい予定として追加しました");
              }}
              onCancel={() => setEditingEvent(null)}
            />
          )
        )}
      </Sheet>

      <Sheet open={scanOpen} onClose={() => setScanOpen(false)} title="写真・文章から予定を作る">
        {scanOpen && (
          <EventScanForm onSaved={handleScanSaved} onCancel={() => setScanOpen(false)} />
        )}
      </Sheet>

      <Sheet
        open={editingTask !== null}
        onClose={() => setEditingTask(null)}
        title={
          editingTask?.mode === "edit" ? "タスクを編集" : editingTask?.mode === "subtask" ? "サブタスクを追加" : "タスクを追加"
        }
      >
        {editingTask && (
          <TaskForm
            initial={editingTask.mode === "edit" ? editingTask.task : undefined}
            parentTaskId={editingTask.mode === "subtask" ? editingTask.parentId : undefined}
            onSaved={() => {
              setEditingTask(null);
              showToast("保存しました");
            }}
            onCancel={() => setEditingTask(null)}
          />
        )}
      </Sheet>

      <Sheet
        open={editingJob !== null}
        onClose={() => setEditingJob(null)}
        title={editingJob === "new" ? "応募先を追加" : "応募先を編集"}
      >
        {editingJob && (
          <JobApplicationForm
            initial={editingJob === "new" ? undefined : editingJob}
            existing={jobsResult ?? []}
            onSaved={() => {
              setEditingJob(null);
              showToast("保存しました");
            }}
            onCancel={() => setEditingJob(null)}
          />
        )}
      </Sheet>
    </div>
  );
}
