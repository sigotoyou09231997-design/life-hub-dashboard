import type { CSSProperties } from "react";
import { format } from "date-fns";
import { ja } from "date-fns/locale";
import { CalendarDays, Plus } from "lucide-react";
import type { CalendarEvent, Task } from "../../types";
import { todayStr, isOverdue } from "../../lib/date";
import { occurringOn } from "../../lib/eventSpan";
import { EventList } from "../calendar/EventList";
import { TaskItem } from "../tasks/TaskItem";
import { toggleTaskCompletion, deleteTaskWithUndo, postponeTaskToTomorrow } from "../tasks/TaskList";
import { Card } from "../ui/Card";
import { TripAgendaList, type TripAgendaEntry } from "./TripAgendaList";
import { WeekAheadPanel } from "./WeekAheadPanel";
import { useIsDesktop } from "../../hooks/useIsDesktop";
import { useTaskRingCelebration } from "../../hooks/useTaskRingCelebration";

interface Props {
  events: CalendarEvent[];
  tasks: Task[];
  tripAgenda: TripAgendaEntry[];
  onEditEvent: (e: CalendarEvent) => void;
  onDeleteEvent: (id: string) => void;
  onEditTask: (t: Task) => void;
  onAddSubtask: (parentId: string) => void;
  onAddEvent: () => void;
  onAddTask: () => void;
}

export function TodayView({ events, tasks, tripAgenda, onEditEvent, onDeleteEvent, onEditTask, onAddSubtask, onAddEvent, onAddTask }: Props) {
  const today = todayStr();
  // またがる予定(宿泊など)は、初日だけでなくかかっている日すべてに出す。
  const todayEvents = occurringOn(events, today);
  const todayTripAgenda = occurringOn(tripAgenda, today);
  const incompleteTopLevel = tasks.filter((t) => !t.completed && !t.parentTaskId);
  const overdueTasks = incompleteTopLevel.filter((t) => isOverdue(t.dueDate, t.dueTime));
  const dueTodayTasks = incompleteTopLevel.filter((t) => t.dueDate === today && !isOverdue(t.dueDate, t.dueTime));
  const allDueTodayTasks = tasks.filter((t) => t.dueDate === today && !t.parentTaskId);
  const completedTodayCount = allDueTodayTasks.filter((t) => t.completed).length;
  const taskProgress = allDueTodayTasks.length ? Math.round((completedTodayCount / allDueTodayTasks.length) * 100) : 0;
  // 今日の最後の1件を終えた時だけ、輪を一周させて小さく光らせる(1日1回。UI/UX 調査メモ 第4弾 A-4)。
  const ringCelebrating = useTaskRingCelebration(allDueTodayTasks.length, completedTodayCount, today);
  const now = new Date();
  const currentTimePosition = Math.max(0, Math.min(100, (((now.getHours() + now.getMinutes() / 60) - 6) / 18) * 100));

  // 予定もタスクも無い日は、2枚のカードだけで画面の半分も埋まらず、下に背景
  // だけの帯が残っていた。その日は下まで使い切る(.is-empty-fill、foundation/surfaces.css)。
  const nothingToday =
    todayEvents.length === 0 && dueTodayTasks.length === 0 && todayTripAgenda.length === 0 && overdueTasks.length === 0;

  // PC幅では、今日の2枚の下が空いていた(UI/UX 調査メモ P-3)。左に今日(2枚を縦に積む)、
  // 右に「この先1週間」の2列にする。スマホは今までどおり1列で、右の列は出さない
  // (useIsDesktop で出し分けるので、スマホでは1週間ぶんの集計そのものを走らせない)。
  const isDesktop = useIsDesktop();

  const todayColumn = (
    <div className={`planning-today space-y-5 ${nothingToday ? "is-empty-fill" : ""}`}>
      <div className="planning-today__grid grid gap-3">
        <Card className="planning-timeline-module flex min-h-[250px] flex-col">
          <div className="planning-module-heading">
            <div><p>{format(now, "M月d日(E)", { locale: ja })}</p></div>
            <b>予定 {todayEvents.length}件</b>
          </div>
          {/* 予定が0件の日は、左の時間の目盛り(6・12・18・24)を出さない(第8弾 S-1)。 */}
          <div className={`planning-timeline-detail${todayEvents.length === 0 ? " is-plain" : ""}`}>
            {todayEvents.length > 0 && (
              <div className="planning-time-rail" aria-hidden="true">
                <span>6</span><span>12</span><span>18</span><span>24</span>
                <i style={{ top: `${currentTimePosition}%` }} />
              </div>
            )}
            <div className="planning-timeline-content">
              {todayEvents.length > 0 ? (
                <EventList events={todayEvents} onEdit={onEditEvent} onDelete={onDeleteEvent} onDate={today} />
              ) : (
                <div className="planning-empty-control planning-empty-control--timeline">
                  <div className="planning-compact-empty"><span className="planning-date-glyph">{format(now, "d")}</span><div><strong>静かな一日です</strong><p>次の予定はまだありません</p></div></div>
                  <div className="planning-empty-footer"><span><i />今日はまだ空いています</span><button type="button" onClick={onAddEvent}><Plus size={13} />予定を追加</button></div>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* 一覧に並ぶタスクが無い時(0件・全部終わった)は、決まった高さ(250px)を持たせず中身の高さに縮める
            (2026-11-29、本人「空の表示は引き伸ばさない」。前は1行の文の上に大きな空きが残っていた)。 */}
        <Card className={`planning-task-module flex flex-col ${dueTodayTasks.length === 0 ? "is-hugging" : "min-h-[250px]"}`}>
          <div className="planning-module-heading"><div><p>今日のタスク</p></div><b>{completedTodayCount} / {allDueTodayTasks.length}</b></div>
          {/* タスクが0件の日は、輪(0%)も箱の中の箱も出さず、1行の文と「＋タスクを追加」だけ(第8弾 S-1)。 */}
          {allDueTodayTasks.length > 0 && (
            <div className="planning-task-overview">
              <div className={`planning-progress-ring ${ringCelebrating ? "is-celebrating" : ""}`} style={{ "--planning-progress": `${taskProgress * 3.6}deg` } as CSSProperties}><span>{taskProgress}<small>%</small></span></div>
              <div><strong>{`あと${Math.max(0, allDueTodayTasks.length - completedTodayCount)}件`}</strong><p>完了 {completedTodayCount} / 全体 {allDueTodayTasks.length}</p></div>
            </div>
          )}
          <div className="planning-task-list">
            {dueTodayTasks.length === 0 ? (
              <div className="planning-task-clear">
                <p>{allDueTodayTasks.length > 0 ? "今日のタスクは全部終わりました。" : "今日のタスクはありません。"}</p>
                <button type="button" className="lh-key lh-add-pill" onClick={onAddTask}>
                  <Plus size={14} aria-hidden="true" />
                  タスクを追加
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {dueTodayTasks.map((task) => (
                  <TaskItem key={task.id} task={task} allTasks={tasks} onToggle={toggleTaskCompletion} onEdit={onEditTask} onDelete={deleteTaskWithUndo} onAddSubtask={onAddSubtask} onPostpone={postponeTaskToTomorrow} collapseOnComplete />
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {todayTripAgenda.length > 0 && (
        <section className="planning-secondary-module"><p><CalendarDays size={14} />今日の旅行予定</p><TripAgendaList items={todayTripAgenda} onDate={today} /></section>
      )}

      {overdueTasks.length > 0 && (
        <section className="planning-secondary-module planning-secondary-module--danger">
          <p>期限切れのタスク</p>
          <div className="space-y-2">{overdueTasks.map((task) => <TaskItem key={task.id} task={task} allTasks={tasks} onToggle={toggleTaskCompletion} onEdit={onEditTask} onDelete={deleteTaskWithUndo} onAddSubtask={onAddSubtask} onPostpone={postponeTaskToTomorrow} collapseOnComplete />)}</div>
        </section>
      )}
    </div>
  );

  if (!isDesktop) return todayColumn;
  return (
    <div className="planning-today-split">
      {todayColumn}
      <WeekAheadPanel today={today} events={events} tasks={tasks} onEditEvent={onEditEvent} onEditTask={onEditTask} />
    </div>
  );
}
