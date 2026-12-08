import { useState } from "react";
import { AlertTriangle, Building2, CalendarClock, CheckSquare, StickyNote } from "lucide-react";
import { db } from "../../db/schema";
import type { JobApplication, JobApplicationStage } from "../../types";
import { formatCompactDate, toDateStr } from "../../lib/date";
import { JOB_STAGES, findSameCompany, getJobStage, jobEventTitle, jobPreparationTask } from "../../lib/jobApplications";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { DateField } from "../ui/DateField";
import { Field } from "../ui/Field";
import { FormActions } from "../ui/FormActions";
import { FormPanel } from "../ui/FormPanel";
import { Input, Textarea } from "../ui/Input";
import { SegmentedField } from "../ui/SegmentedField";
import { SwitchField } from "../ui/SwitchField";
import { useToast } from "../ui/ToastProvider";

/** 段階のボタン。並びは JOB_STAGES のまま(上から順に進む)で、左上から右へ読めば選考の順になる。
 * 3列にするのは、4列だとスマホ幅(390px)で「応募済み」などの4文字が2行に折れるため(2026-10-12に確認)。 */
const STAGE_OPTIONS = JOB_STAGES.map((stage) => ({ value: stage.value, label: stage.label }));

interface Props {
  initial?: JobApplication;
  /** すでにある応募先。同じ会社への二重応募に気づけるよう、会社名を入れた時点で知らせるのに使う。 */
  existing?: JobApplication[];
  onSaved: () => void;
  onCancel: () => void;
}

/**
 * 応募先の追加・編集。予定表との結びつきは「ゆるく」— 次の予定日を入れたときに
 * カレンダーへ入れるかどうかを選べるだけで、入れた後は普通の予定として扱う
 * (応募先を消しても予定は残る)。作った予定のidだけ覚えて、二重に作らないようにする。
 */
export function JobApplicationForm({ initial, existing = [], onSaved, onCancel }: Props) {
  const showToast = useToast();
  const [companyName, setCompanyName] = useState(initial?.companyName ?? "");
  const [role, setRole] = useState(initial?.role ?? "");
  const [stage, setStage] = useState<JobApplicationStage>(initial?.stage ?? "applied");
  const [nextDate, setNextDate] = useState(initial?.nextDate ?? "");
  const [nextTime, setNextTime] = useState(initial?.nextTime ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  // すでに予定へ入れてあるものは、既定で入れ直さない(同じ予定が増えるのを防ぐ)。
  const [addToCalendar, setAddToCalendar] = useState(false);
  // 応募先を新しく足したときだけ、関連するタスクも一緒に作る(既定で入)。編集では
  // 出さない — 保存するたびに同じタスクが増えていくため。
  const [addTask, setAddTask] = useState(true);
  const [saving, setSaving] = useState(false);

  const alreadyLinked = Boolean(initial?.linkedEventId);
  // 同じ会社の応募先。お見送りになった会社へもう一度出してしまう・同じ会社に別の窓口から
  // 二重に出してしまう、を防ぐ(2026-12-08: 不合格だった会社に気づかず再応募した例があった)。
  const sameCompany = findSameCompany(companyName, existing, initial?.id);
  const isNew = !initial;
  // 会社名を打ち終える前から出しておきたいので、空のうちは仮の名前で組み立てる
  // (保存するときは record から作り直すので、この仮の名前は記録に入らない)。
  const preparationPreview = jobPreparationTask({
    companyName: companyName.trim() || "(会社名)",
    stage,
    nextDate: nextDate || undefined,
  });

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!companyName.trim() || saving) return;

    // 編集で開いたのに更新先のidが無い場合は止める(EventFormと同じ考え方) —
    // ここで追加に流すと、直したつもりの応募先が増えていく。
    if (initial && !initial.id) {
      showToast("この応募先の更新先が見つかりませんでした。増えてしまうのを防ぐため保存を中止しました", "error");
      return;
    }

    setSaving(true);
    const record: JobApplication = {
      companyName: companyName.trim(),
      role: role.trim() || undefined,
      stage,
      nextDate: nextDate || undefined,
      nextTime: nextDate && nextTime ? nextTime : undefined,
      memo: memo.trim() || undefined,
      linkedEventId: initial?.linkedEventId,
      createdAt: initial?.createdAt ?? Date.now(),
    };

    if (addToCalendar && record.nextDate) {
      const eventId = await db.calendarEvents.add({
        title: jobEventTitle(record),
        date: record.nextDate,
        allDay: !record.nextTime,
        startTime: record.nextTime,
        category: "important",
        memo: record.role ? `${record.role}の選考` : undefined,
        createdAt: Date.now(),
      });
      record.linkedEventId = String(eventId);
    }

    if (initial?.id) await db.jobApplications.update(initial.id, record);
    else await db.jobApplications.add(record);

    // 応募先を足したときに、やることを1件だけタスクにしておく。作った後は普通の
    // タスクで、応募先とは結びつけない(応募先を消してもタスクは残る — 予定と同じ扱い)。
    const preparation = isNew && addTask ? jobPreparationTask(record) : undefined;
    if (preparation) {
      await db.tasks.add({
        title: preparation.title,
        priority: "high",
        dueDate: preparation.dueDate,
        category: "important",
        completed: false,
        repeat: "none",
        createdAt: Date.now(),
      });
    }

    setSaving(false);
    onSaved();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FormPanel caption="どこに応募したか" icon={Building2}>
        <Input
          label="会社名"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          placeholder="例: 株式会社ABC"
          required
          autoFocus
        />
        {sameCompany.length > 0 && (
          <div role="status" aria-label="同じ会社の応募先" className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs text-slate-700">
            <p className="flex items-center gap-1.5 font-semibold text-danger">
              <AlertTriangle size={14} aria-hidden="true" />
              同じ会社がすでに{sameCompany.length}件あります
            </p>
            <ul className="mt-1.5 space-y-1">
              {sameCompany.slice(0, 5).map((application) => {
                const sameStage = getJobStage(application.stage);
                return (
                  <li key={application.id ?? application.createdAt} className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{application.companyName}</span>
                    {application.role && <span className="text-slate-500">{application.role}</span>}
                    <Badge tone={sameStage.tone}>{sameStage.label}</Badge>
                    <span className="text-slate-400">{formatCompactDate(toDateStr(new Date(application.createdAt)))}登録</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <Input
          label="職種"
          optional
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="例: Webエンジニア"
        />
        {/* プルダウンにしない。iPhone ではシートの中のプルダウンを押すとキーボードが閉じてシートが動き、
            選択肢が欄から離れた所に出て、押したつもりが外れる(2026-10-12。2026-10-11の持ち物と同じ直し方)。 */}
        <SegmentedField<JobApplicationStage>
          label="今の段階"
          value={stage}
          options={STAGE_OPTIONS}
          onChange={setStage}
          columns={3}
          separate
        />
      </FormPanel>

      <FormPanel caption="次の予定" icon={CalendarClock}>
        <DateField
          label="日付"
          optional
          value={nextDate}
          onChange={setNextDate}
          placeholder="まだ決まっていない"
        />
        {nextDate && (
          <Field label="時刻" optional as="div">
            <input
              type="time"
              aria-label="次の予定の時刻"
              className="field-shell"
              value={nextTime}
              onChange={(e) => setNextTime(e.target.value)}
            />
          </Field>
        )}
        {nextDate && (
          <SwitchField
            label="カレンダーにも予定として入れる"
            hint={
              alreadyLinked
                ? "この応募先はすでに予定に入れてあります。入れると、もう1件増えます。"
                : "「会社名 段階」という予定を作ります。作った予定は普通の予定として直せます。"
            }
            checked={addToCalendar}
            onChange={setAddToCalendar}
          />
        )}
      </FormPanel>

      {/* 応募先を足したときだけ出す。編集で出すと、保存のたびに同じタスクが増える。
          内定・お見送り・辞退は、これから準備することが無いので出ない。 */}
      {isNew && preparationPreview && (
        <FormPanel caption="やること" icon={CheckSquare}>
          <SwitchField
            label="関連するタスクも作る"
            hint={`「${preparationPreview.title}」を${
              preparationPreview.dueDate ? `${preparationPreview.dueDate}期限の` : "期限なしの"
            }タスクとして追加します。作った後は普通のタスクとして直せます。`}
            checked={addTask}
            onChange={setAddTask}
          />
        </FormPanel>
      )}

      <FormPanel caption="メモ" icon={StickyNote}>
        <Textarea
          label="メモ"
          optional
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          rows={3}
          placeholder="例: 面接はオンライン。担当は人事の田中さん。"
        />
      </FormPanel>

      <FormActions>
        <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
          やめる
        </Button>
        <Button type="submit" className="flex-1" disabled={!companyName.trim() || saving}>
          {companyName.trim() ? "応募を保存" : "社名を入れてください"}
        </Button>
      </FormActions>
    </form>
  );
}
