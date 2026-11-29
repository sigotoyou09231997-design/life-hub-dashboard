import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addMonths,
  subMonths,
  isSameMonth,
  isToday,
  format,
} from "date-fns";
import { useMemo, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatMonthTitle, toDateStr } from "../../lib/date";
import { useMonthSwipe } from "../../hooks/useMonthSwipe";
import { getHolidayMapForYears } from "../../lib/holidays";
import type { DayChip } from "../../lib/eventPeople";
import { SoccerCrests } from "./SoccerCrests";

interface Props {
  currentMonth: Date;
  onMonthChange: (date: Date) => void;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  /** Dates with at least one calendar event — shown as a blue dot. */
  eventDates: Set<string>;
  /** 日付ごとの「誰の予定か」の色(src/lib/eventPeople.ts の collectPersonDotsInRange)。
   * 渡された日はその色の点を並べ、渡されない日・人を1人も登録していない場合は
   * eventDates による既定色の点1つに戻る。予定とタスクの区別は点の位置で残す。 */
  eventDotColors?: Map<string, string[]>;
  /** Dates with at least one task due — shown as an orange dot. These are
   * fixed type markers, independent of each item's own category color
   * (which only appears in detail/list Badges). */
  taskDates: Set<string>;
  /** Dates with at least one trip schedule item — shown as a trip-orange dot,
   * fixed to the trips area's own identity color regardless of the current
   * screen's accent, so it reads as "trip data" wherever it shows up. */
  tripDates?: Set<string>;
  /** 日付ごとの帯(予定名つき)。渡された日はマスの中に予定名を並べる
   * (src/lib/eventPeople.ts の collectDayChipsInRange)。渡さない画面
   * (予定を選ぶだけの小さなカレンダーなど)は、今までどおり点だけになる。 */
  dayChips?: Map<string, DayChip[]>;
  /** Dates before this (YYYY-MM-DD) render unselectable — e.g. a constraint the
   * AI found stated in an email ("8月17日以降で") that a manually-picked
   * replacement date shouldn't be able to violate. */
  minDate?: string;
  /** 指で横へ払って月を変えられるようにする(予定・タスクのカレンダー)。‹ › のボタンはそのまま残す。
   * 日付を選ぶだけの小さなカレンダー(入力欄の中など)には付けない — シートの中で横の指を取らないように。 */
  swipeable?: boolean;
}

const WEEKDAY_LABELS = ["月", "火", "水", "木", "金", "土", "日"];

export function MonthView({
  currentMonth,
  onMonthChange,
  selectedDate,
  onSelectDate,
  eventDates,
  eventDotColors,
  taskDates,
  tripDates,
  dayChips,
  minDate,
  swipeable = false,
}: Props) {
  // 帯を出す月表示では、マスの高さは中身に合わせて伸びる(件数の上限を設けないため)。
  // 帯を渡していない画面は今までどおり固定の高さのまま。
  const withChips = dayChips != null;
  const gridStart = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 1 });
  const gridEnd = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });
  const holidayMap = useMemo(
    () => getHolidayMapForYears([gridStart.getFullYear(), gridEnd.getFullYear()]),
    [gridStart, gridEnd],
  );

  // 右へ払うと前の月、左へ払うと次の月(src/hooks/useMonthSwipe.ts)。
  const swipe = useMonthSwipe(
    (step) => onMonthChange(step === 1 ? addMonths(currentMonth, 1) : subMonths(currentMonth, 1)),
    swipeable,
  );

  return (
    <div
      ref={swipe.rootRef}
      className={`spatial-calendar${swipeable ? " spatial-calendar--swipe" : ""}`}
      {...swipe.rootProps}
    >
      {/* スマホでは月表示のカードを画面いっぱいまで広げる(src/styles/pages/schedule.css)。
          マスは端まで使ってよいが、この見出しだけは端に貼りつくと窮屈なので、
          そちらで内側の余白を戻せるよう名前を付けておく。 */}
      <div className="spatial-calendar__header mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onMonthChange(subMonths(currentMonth, 1))}
          className="rounded-full p-2 text-slate-400 transition-colors active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          aria-label="前の月"
        >
          <ChevronLeft size={20} />
        </button>
        <p className="text-sm font-semibold text-slate-900">{formatMonthTitle(currentMonth)}</p>
        <button
          type="button"
          onClick={() => onMonthChange(addMonths(currentMonth, 1))}
          className="rounded-full p-2 text-slate-400 transition-colors active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          aria-label="次の月"
        >
          <ChevronRight size={20} />
        </button>
      </div>

      <div className="spatial-calendar__weekdays grid grid-cols-7 border-b border-white/35 text-center text-xs text-slate-500">
        {WEEKDAY_LABELS.map((w) => (
          <div key={w} className="py-1.5">
            {w}
          </div>
        ))}
      </div>

      <div ref={swipe.surfaceRef} className="spatial-calendar__days grid grid-cols-7">
        {days.map((day) => {
          const dateStr = toDateStr(day);
          const inMonth = isSameMonth(day, currentMonth);
          const selected = dateStr === selectedDate;
          const hasEvent = eventDates.has(dateStr);
          const dotColors = eventDotColors?.get(dateStr) ?? [];
          const hasTask = taskDates.has(dateStr);
          const hasTrip = tripDates?.has(dateStr) ?? false;
          const holidayName = holidayMap.get(dateStr);
          const disabled = Boolean(minDate) && dateStr < minDate!;
          const chips = dayChips?.get(dateStr) ?? [];

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => !disabled && onSelectDate(dateStr)}
              disabled={disabled}
              title={disabled ? `${minDate}以降のみ選択できます` : holidayName}
              className={`spatial-calendar__cell relative flex min-h-[66px] flex-col items-center gap-0.5 border-b border-r border-white/20 py-1.5 transition-colors hover:bg-white/15 disabled:cursor-not-allowed lg:min-h-[82px] ${withChips ? "spatial-calendar__cell--chips" : ""} ${selected ? "is-selected bg-white/20" : ""} ${isToday(day) ? "is-today" : ""}`}
            >
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-full text-sm transition-[background-color,color,box-shadow] ${
                  disabled
                    ? "text-slate-200"
                    : selected
                      ? "bg-accent text-white font-semibold shadow-[0_0_0_5px_rgba(79,111,255,.12),0_0_20px_rgba(79,111,255,.3)]"
                      : isToday(day)
                        ? "text-accent font-semibold"
                        : holidayName && inMonth
                          ? "text-red-600 font-semibold"
                          : inMonth
                            ? "text-slate-700"
                            : "text-slate-300"
                }`}
              >
                {format(day, "d")}
              </span>
              {/* 帯を出す画面では、予定の色の点は帯と同じことを二度言うので出さない。
                  タスク・旅行は帯にしていないので、点のまま残す。 */}
              <span className="flex h-1.5 items-center gap-0.5">
                {!withChips &&
                  (dotColors.length > 0 ? (
                    dotColors.map((hex, i) => (
                      <span key={`${hex}-${i}`} className="h-1 w-1 rounded-full" style={{ backgroundColor: hex }} />
                    ))
                  ) : (
                    <span className={`h-1 w-1 rounded-full ${hasEvent ? "bg-accent" : "bg-transparent"}`} />
                  ))}
                <span className={`h-1 w-1 rounded-full ${hasTask ? "bg-warning" : "bg-transparent"}`} />
                <span className={`h-1 w-1 rounded-full ${hasTrip ? "bg-[#ea580c]" : "bg-transparent"}`} />
              </span>

              {withChips ? (
                <>
                  {inMonth && holidayName && <span className="spatial-calendar__holiday">{holidayName}</span>}
                  {chips.length > 0 && (
                    <span className="spatial-calendar__chips">
                      {chips.map((chip) => (
                        <span
                          key={chip.key}
                          className={`spatial-calendar__chip ${chip.kind === "fixedCost" ? "is-fixed-cost" : ""}${chip.soccer ? " is-soccer" : ""}`}
                          style={{ "--chip-color": chip.color } as CSSProperties}
                          title={chip.label}
                          aria-label={chip.soccer ? chip.soccer.title : undefined}
                        >
                          {chip.soccer ? <SoccerCrests match={chip.soccer} size={15} /> : chip.label}
                        </span>
                      ))}
                    </span>
                  )}
                  {/* スマホ幅の月表示だけで使う、小さな印(色の点＋件数)。マスが狭いと帯の予定名は
                      「家賃 ¥7…」のように切れて読めないので、スマホでは帯を隠してこちらを出し、
                      予定そのものはカレンダーの下の「その日の予定」で読む(pages/schedule.css の 639px 以下)。
                      PC 幅では出さない(帯で読めるため)。 */}
                  {(chips.length > 0 || hasTask || hasTrip) && (
                    <span className="spatial-calendar__marks">
                      <span className="spatial-calendar__mark-dots" aria-hidden="true">
                        {chips.slice(0, 3).map((chip) => (
                          <span
                            key={chip.key}
                            className={`spatial-calendar__mark${chip.kind === "fixedCost" ? " is-fixed-cost" : ""}`}
                            style={{ "--chip-color": chip.color } as CSSProperties}
                          />
                        ))}
                        {hasTask && <span className="spatial-calendar__mark is-task" />}
                        {hasTrip && <span className="spatial-calendar__mark is-trip" />}
                      </span>
                      {chips.length > 0 && <span className="spatial-calendar__count">{chips.length}件</span>}
                    </span>
                  )}
                </>
              ) : (
                <span className="block h-[28px] w-full overflow-hidden px-0.5 text-center text-[10px] font-semibold leading-[13px] text-red-500">
                  {inMonth && holidayName ? holidayName : ""}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
