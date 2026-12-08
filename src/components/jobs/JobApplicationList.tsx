import { useState } from "react";
import { Link } from "react-router-dom";
import { Briefcase, CalendarCheck2, ChevronDown, Clock, Hourglass, Pencil, Search, Trash2 } from "lucide-react";
import type { JobApplication } from "../../types";
import { formatCompactDate, todayStr } from "../../lib/date";
import {
  JOB_STAGES,
  STALE_AFTER_DAYS,
  daysSinceApplied,
  filterJobApplications,
  getJobStage,
  groupJobApplications,
  isNextDatePast,
  isStaleApplication,
  type JobStageFilter,
} from "../../lib/jobApplications";
import { replyWaitingForCompany, type ReplyWaitingItem } from "../../lib/replyWaiting";
import { Badge } from "../ui/Badge";
import { Card } from "../ui/Card";
import { EmptyState } from "../ui/EmptyState";

interface Props {
  applications: JobApplication[];
  onEdit: (application: JobApplication) => void;
  onDelete: (application: JobApplication) => void;
  onAdd: () => void;
  /** Gmailの返信待ち(src/lib/replyWaiting.ts)。会社名が差出人・件名に出てくるものを、
   * その応募先の行に出す。Gmailを連携していなければ渡さなくてよい。 */
  replyWaiting?: ReplyWaitingItem[];
}

function JobRow({
  application,
  onEdit,
  onDelete,
  replyWaiting,
}: { application: JobApplication } & Pick<Props, "onEdit" | "onDelete" | "replyWaiting">) {
  const stage = getJobStage(application.stage);
  const past = isNextDatePast(application, todayStr());
  const waiting = replyWaiting ? replyWaitingForCompany(application.companyName, replyWaiting) : undefined;
  const now = Date.now();
  const elapsed = daysSinceApplied(application, now);
  const stale = isStaleApplication(application, now);

  return (
    // 編集・削除のボタンは上の段(会社名の横)だけに置き、日付・メモはカードの幅いっぱいに使う。
    // 前はボタンの列がカードの下まで幅を取り、長いメモが右側を空けたまま細く折れていた(2026-12-09 iPhone)。
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 break-words font-semibold text-slate-800">{application.companyName}</p>
            <Badge tone={stage.tone}>{stage.label}</Badge>
          </div>
          {application.role && <p className="mt-0.5 truncate text-xs text-slate-500">{application.role}</p>}
        </div>
        <div className="-mr-1 -mt-1 flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(application)}
            aria-label={`${application.companyName}を編集`}
            className="rounded-lg p-2 text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(application)}
            aria-label={`${application.companyName}を削除`}
            className="rounded-lg p-2 text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      <div>
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
          <CalendarCheck2 size={13} />
          {application.nextDate ? (
            <>
              <span className={past ? "text-danger" : ""}>
                {formatCompactDate(application.nextDate)}
                {application.nextTime && ` ${application.nextTime}`}
              </span>
              {/* 日が過ぎたまま段階が変わっていない = 結果の記録を忘れている見込み。 */}
              {past && <span className="text-danger">結果を記録しましょう</span>}
            </>
          ) : (
            "次の予定は未定"
          )}
        </p>
        {/* 応募済み・書類選考のあいだは、出してから何日たったかを出す。2週間を過ぎて動きが無いものは
            結果の連絡を見落としているか止まっている見込みが高いので、目立たせる。 */}
        {(application.stage === "applied" || application.stage === "document") && !application.nextDate && (
          <p className={`mt-1 flex items-center gap-1.5 text-xs ${stale ? "font-medium text-danger" : "text-slate-500"}`}>
            <Clock size={13} aria-hidden="true" />
            応募から{elapsed}日
            {stale && <span>・{STALE_AFTER_DAYS}日以上動きなし（結果の連絡を確かめましょう）</span>}
          </p>
        )}
        {/* こちらから返信したのに、会社から何日も返事が無い。押すとそのメールを開く。 */}
        {waiting && (
          <Link
            to={`/gmail/mail/${waiting.email.id}`}
            className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
          >
            <Hourglass size={13} />
            返信待ち {waiting.waitingDays}日（{waiting.email.subject || "件名なし"}）
          </Link>
        )}
        {application.memo && (
          <p className="mt-1.5 whitespace-pre-wrap break-words text-xs text-slate-500">{application.memo}</p>
        )}
      </div>
    </Card>
  );
}

export function JobApplicationList({ applications, onEdit, onDelete, onAdd, replyWaiting }: Props) {
  // 終わったぶんは、数だけ見えていれば普段は畳んでおきたい(応募が増えるほど下に伸びるため)。
  const [showClosed, setShowClosed] = useState(false);
  // 応募が増えると一覧が長くなるので、会社名などで探す・段階で絞る(2026-12-08)。
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<JobStageFilter>("all");
  const filtered = filterJobApplications(applications, query, stageFilter);
  const { active, closed } = groupJobApplications(filtered);
  const narrowing = query.trim() !== "" || stageFilter !== "all";
  // 探している時・終わった段階で絞った時は、終わった応募も畳まずに見せる(探した物が隠れないように)。
  const closedOpen = showClosed || narrowing;
  const countOf = (filter: JobStageFilter) => filterJobApplications(applications, "", filter).length;
  const chips: { value: JobStageFilter; label: string }[] = [
    { value: "all", label: "すべて" },
    { value: "active", label: "選考中" },
    // 0件の段階は出さない(押しても何も出ないボタンを並べない)。
    ...JOB_STAGES.filter((stage) => countOf(stage.value) > 0).map((stage) => ({ value: stage.value, label: stage.label })),
  ];

  if (applications.length === 0) {
    return (
      <EmptyState
        card
        icon={Briefcase}
        title="応募先はまだありません"
        description="会社名と今の段階を登録すると、次の予定が近い順に並びます。"
        action={{ label: "応募先を追加", onClick: onAdd }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2.5">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="会社名・職種・メモで探す"
            aria-label="応募先を探す"
            className="field-shell w-full !pl-9"
          />
        </div>
        {/* job-filter-chips: 横に流せる列が、選んだボタンの影を四角く切って後ろに灰色の四角が見えていた(2026-12-09 iPhone)。
            Gmail の絞り込み(.mail-filter-chips)と同じく、影の分だけ内側に余白を取る(styles/pages/jobs.css)。 */}
        <div className="job-filter-chips flex gap-1.5 overflow-x-auto" role="group" aria-label="段階で絞る">
          {chips.map((chip) => (
            <button
              key={chip.value}
              type="button"
              onClick={() => setStageFilter(chip.value)}
              aria-pressed={stageFilter === chip.value}
              className="lh-chip"
            >
              {chip.label}
              <span className="lh-chip__count">{countOf(chip.value)}</span>
            </button>
          ))}
        </div>
        {narrowing && (
          <p className="text-xs text-slate-500" aria-live="polite">
            {filtered.length}件見つかりました
          </p>
        )}
      </div>

      {narrowing && filtered.length === 0 ? (
        <EmptyState card icon={Search} title="当てはまる応募先はありません" description="言葉や段階を変えて探してみてください。" />
      ) : active.length > 0 ? (
        <div className="space-y-2.5">
          {active.map((application) => (
            <JobRow
              key={application.id}
              application={application}
              onEdit={onEdit}
              onDelete={onDelete}
              replyWaiting={replyWaiting}
            />
          ))}
        </div>
      ) : narrowing ? null : (
        <EmptyState
          card
          icon={Briefcase}
          title="選考中の応募先はありません"
          description="終わったぶんは下にまとめてあります。"
          action={{ label: "応募先を追加", onClick: onAdd }}
        />
      )}

      {closed.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowClosed((value) => !value)}
            aria-expanded={closedOpen}
            className="glass-row flex min-h-11 w-full items-center justify-between rounded-xl px-4 text-sm font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <span>終わった応募 {closed.length}件</span>
            <ChevronDown
              size={17}
              style={{ transform: closedOpen ? "rotate(180deg)" : undefined, transition: "transform 220ms" }}
            />
          </button>
          {closedOpen && (
            <div className="mt-2.5 space-y-2.5">
              {closed.map((application) => (
                <JobRow key={application.id} application={application} onEdit={onEdit} onDelete={onDelete} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
