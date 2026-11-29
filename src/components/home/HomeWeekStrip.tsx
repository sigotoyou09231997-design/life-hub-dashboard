import { Fragment, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import type { StripDay, UpcomingRow } from "../../lib/homeLayout";
import { formatShortDate } from "../../lib/date";
import { EmptyIllustration } from "../ui/EmptyIllustration";
import { MeetingJoinLink } from "../calendar/MeetingJoinLink";

interface Props {
  days: StripDay[];
  rows: UpcomingRow[];
  /** 予定とタスクを読み終えたか。読み込み中は「ありません」を出さない(一瞬だけ出て跳ねないように)。 */
  ready: boolean;
  onAdd: (kind: "event" | "task") => void;
}

/**
 * ホームの「今日と、この先」(「寂しくないホーム」1-1、2026-10-18)。
 * 上は今日から7日の帯(曜日・日付・予定とタスクの点)、下はこの先の予定とタスクを日付の近い順に最大4行。
 * 日を押すとその日のカレンダーへ。7日とも空なら1行の文と「＋予定」「＋タスク」。0件の数字は出さない(点も出さない)。
 * 何を出すかは src/lib/homeLayout.ts の weekStrip / upcomingRows。
 */
export function HomeWeekStrip({ days, rows, ready, onAdd }: Props) {
  const addButtons = (
    <div className="lh-week__add">
      <button type="button" className="lh-add-pill is-primary" onClick={() => onAdd("event")}>
        <Plus size={14} aria-hidden="true" />
        予定
      </button>
      <button type="button" className="lh-add-pill" onClick={() => onAdd("task")}>
        <Plus size={14} aria-hidden="true" />
        タスク
      </button>
    </div>
  );
  return (
    <div className="warm-card lh-week">
      <div className="lh-week__strip" role="group" aria-label="この1週間">
        {days.map((day, index) => {
          const total = day.events + day.tasks;
          return (
            <Link
              key={day.date}
              style={{ "--i": index } as CSSProperties}
              to={`/schedule?view=calendar&date=${day.date}`}
              className={`lh-week__day${day.isToday ? " is-today" : ""}`}
            >
              {/* 名前は見えている「曜日・日」に、読み上げ用の日付と件数を足す(aria-label で置き換えると、見えている字と名前が食い違う。axe)。 */}
              <small>{day.weekday}</small>
              <b>{day.day}</b>
              <span className="sr-only">{`${formatShortDate(day.date)}${day.isToday ? " 今日" : ""} 予定${day.events}件 タスク${day.tasks}件`}</span>
              <span className="lh-week__dots" aria-hidden="true">
                {day.events > 0 && <i className="lh-week__dot is-event" />}
                {day.tasks > 0 && <i className="lh-week__dot is-task" />}
                {total >= 3 && <em>{total}</em>}
              </span>
            </Link>
          );
        })}
      </div>
      {!ready ? null : rows.length === 0 ? (
        <div className="lh-week__empty">
          <EmptyIllustration kind="calendar" size={64} />
          <p>この1週間、予定もタスクもありません。ゆっくりできそうです。</p>
          {addButtons}
        </div>
      ) : (
        <>
          <div className="lh-week__rows">
            {/* 日付は行の列に置かず、日ごとの小さな見出しにする(2026-11-26 仕上げ①)。前は先頭の行だけ日付が見えて、
                その行だけ左に飛び出して見え、時刻の列とそろっていなかった。行の名前(読み上げ)には日付を残す。 */}
            {rows.map((row, index) => {
              const to = row.kind === "event" ? `/schedule?view=calendar&date=${row.date}` : "/schedule?view=list";
              const cells = (
                <>
                  <span className="sr-only">{formatShortDate(row.date)} </span>
                  <span className="lh-week__time">{row.time ?? (row.kind === "event" ? "終日" : "")}</span>
                  <strong>{row.title}</strong>
                  {row.kind === "task" && <small>タスク</small>}
                </>
              );
              return (
                <Fragment key={row.key}>
                  {(index === 0 || rows[index - 1].date !== row.date) && (
                    <p className="lh-week__date-head" aria-hidden="true">
                      {formatShortDate(row.date)}
                    </p>
                  )}
                  {/* 会議のリンクがある予定は、行(カレンダーへ移る)と「参加」ボタンを横に並べる。
                      <a> の中に <a> は置けないので、その行だけ外側を <div> にする。 */}
                  {row.meeting ? (
                    <div className={`lh-week__row is-${row.kind} has-join`}>
                      <Link to={to} className="lh-week__rowlink">
                        {cells}
                      </Link>
                      <MeetingJoinLink link={row.meeting} variant="compact" />
                    </div>
                  ) : (
                    <Link to={to} className={`lh-week__row is-${row.kind}`}>
                      {cells}
                    </Link>
                  )}
                </Fragment>
              );
            })}
          </div>
          {addButtons}
        </>
      )}
    </div>
  );
}
