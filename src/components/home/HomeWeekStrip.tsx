import { type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import type { StripDay, UpcomingRow } from "../../lib/homeLayout";
import { formatShortDate } from "../../lib/date";
import { useSwipeDeck } from "../../hooks/useSwipeDeck";
import { EmptyIllustration } from "../ui/EmptyIllustration";
import { MeetingJoinLink } from "../calendar/MeetingJoinLink";

interface Props {
  days: StripDay[];
  rows: UpcomingRow[];
  /** 予定とタスクを読み終えたか。読み込み中は「ありません」を出さない(一瞬だけ出て跳ねないように)。 */
  ready: boolean;
  onAdd: (kind: "event" | "task") => void;
}

/** 1日のカードに出す行の数。残りは「ほかN件」でカレンダーへ。 */
const ROWS_PER_DAY = 5;

/**
 * ホームの「今日と、この先」(「寂しくないホーム」1-1、2026-10-18)。
 * 2026-12-02(本人「地図のダイナミックなイメージで、ほかの画面も」): 上の7日の帯と、下の日ごとのカードを連動させた。
 * カードを横に送ると帯の日が切り替わり、帯の日を押すとその日のカードへ滑って移る(大きな地図と同じ動き。src/hooks/useSwipeDeck.ts)。
 * カレンダーへは、カードの下の「カレンダーで見る」から。7日とも空なら1行の文と「＋予定」「＋タスク」。
 * 何を出すかは src/lib/homeLayout.ts の weekStrip / upcomingRows。
 */
export function HomeWeekStrip({ days, rows, ready, onAdd }: Props) {
  // カードは帯の7日(帯が無い時は、行のある日)。
  const cardDates = days.length > 0 ? days.map((day) => day.date) : [...new Set(rows.map((row) => row.date))];
  const { trackRef, index, scrollToIndex } = useSwipeDeck(cardDates.length);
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
  const hasDeck = ready && rows.length > 0;
  return (
    <div className="warm-card lh-week">
      <div className="lh-week__strip" role="group" aria-label="この1週間">
        {days.map((day, at) => {
          const total = day.events + day.tasks;
          const selected = hasDeck && at === index;
          const inner = (
            <>
              {/* 名前は見えている「曜日・日」に、読み上げ用の日付と件数を足す(aria-label で置き換えると、見えている字と名前が食い違う。axe)。 */}
              <small>{day.weekday}</small>
              <b>{day.day}</b>
              <span className="sr-only">{`${formatShortDate(day.date)}${day.isToday ? " 今日" : ""} 予定${day.events}件 タスク${day.tasks}件`}</span>
              <span className="lh-week__dots" aria-hidden="true">
                {day.events > 0 && <i className="lh-week__dot is-event" />}
                {day.tasks > 0 && <i className="lh-week__dot is-task" />}
                {total >= 3 && <em>{total}</em>}
              </span>
            </>
          );
          const className = `lh-week__day${day.isToday ? " is-today" : ""}${selected ? " is-selected" : ""}`;
          // カードがある時は、押すとその日のカードへ。7日とも空の時は、今までどおりその日のカレンダーへ。
          return hasDeck ? (
            <button key={day.date} type="button" style={{ "--i": at } as CSSProperties} className={className} aria-pressed={selected} onClick={() => scrollToIndex(at)}>
              {inner}
            </button>
          ) : (
            <Link key={day.date} style={{ "--i": at } as CSSProperties} to={`/schedule?view=calendar&date=${day.date}`} className={className}>
              {inner}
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
          <div className="lh-week__deck" ref={trackRef} aria-label="日ごとの予定とタスク(横に送ると日が切り替わります)">
            {cardDates.map((date, at) => {
              const dayRows = rows.filter((row) => row.date === date);
              const shown = dayRows.slice(0, ROWS_PER_DAY);
              const more = dayRows.length - shown.length;
              const isToday = days[at]?.isToday ?? false;
              return (
                <section
                  key={date}
                  data-deck-index={at}
                  className={`lh-week__card${at === index ? " is-current" : ""}`}
                  aria-label={`${formatShortDate(date)}${isToday ? " 今日" : ""}`}
                >
                  <header className="lh-week__card-head">
                    <strong>{formatShortDate(date)}</strong>
                    {isToday && <small className="lh-week__today">今日</small>}
                  </header>
                  {shown.length === 0 ? (
                    <p className="lh-week__card-empty">予定もタスクもありません</p>
                  ) : (
                    <div className="lh-week__rows">
                      {shown.map((row) => {
                        const to = row.kind === "event" ? `/schedule?view=calendar&date=${row.date}` : "/schedule?view=list";
                        const cells = (
                          <>
                            <span className="sr-only">{formatShortDate(row.date)} </span>
                            <span className="lh-week__time">{row.time ?? (row.kind === "event" ? "終日" : "")}</span>
                            <strong>{row.title}</strong>
                            {row.kind === "task" && <small>タスク</small>}
                          </>
                        );
                        // 会議のリンクがある予定は、行(カレンダーへ移る)と「参加」ボタンを横に並べる。
                        // <a> の中に <a> は置けないので、その行だけ外側を <div> にする。
                        return row.meeting ? (
                          <div key={row.key} className={`lh-week__row is-${row.kind} has-join`}>
                            <Link to={to} className="lh-week__rowlink">
                              {cells}
                            </Link>
                            <MeetingJoinLink link={row.meeting} variant="compact" />
                          </div>
                        ) : (
                          <Link key={row.key} to={to} className={`lh-week__row is-${row.kind}`}>
                            {cells}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                  <Link to={`/schedule?view=calendar&date=${date}`} className="lh-week__card-foot">
                    {more > 0 ? `ほか${more}件・カレンダーで見る` : "カレンダーで見る"}
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                </section>
              );
            })}
          </div>
          {addButtons}
        </>
      )}
    </div>
  );
}
