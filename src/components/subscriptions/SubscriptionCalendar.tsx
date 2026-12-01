import { useMemo, useState } from "react";
import { useSwipeDeck } from "../../hooks/useSwipeDeck";
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatDisplayDate, formatMonthTitle, toDateStr } from "../../lib/date";
import { billingDatesInRange, type SubscriptionItem } from "../../lib/subscriptions";
import { ServiceIcon } from "./ServiceIcon";

const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"];
/** マスに並べるアイコンの数。超えたぶんは「+N」。 */
const ICONS_PER_CELL = 2;

function yen(n: number): string {
  return `¥${Math.round(n).toLocaleString()}`;
}

interface Charge {
  date: string;
  item: SubscriptionItem;
  trialEnds: boolean;
}

interface Props {
  items: SubscriptionItem[];
  today: string;
  onOpen: (item: SubscriptionItem) => void;
}

/**
 * 請求日のカレンダー(参考: サブスクBOX の「カレンダー」)。マスにはその日に請求される
 * サービスのアイコン、下にはその月の請求を日付順のカードで横に並べる。
 * 2026-12-02(本人「地図のダイナミックなイメージで、ほかの画面も」): カードとカレンダーを連動させた —
 * カードを横に送るとその請求日のマスが光り、マスを押すとその日の請求のカードへ滑って移る(src/hooks/useSwipeDeck.ts)。
 * 予定・タスクの月表示(MonthView)とは別物 — あちらは予定の帯、こちらはお金だけ。
 */
export function SubscriptionCalendar({ items, today, onOpen }: Props) {
  const [month, setMonth] = useState(() => startOfMonth(new Date(`${today}T00:00:00`)));

  const monthStart = toDateStr(startOfMonth(month));
  const monthEnd = toDateStr(endOfMonth(month));
  const gridStart = startOfWeek(month, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });

  const charges = useMemo(() => {
    const list: Charge[] = [];
    for (const item of items) {
      for (const date of billingDatesInRange(item, monthStart, monthEnd)) {
        list.push({ date, item, trialEnds: item.detail?.trialEndDate === date });
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date) || b.item.cost.amount - a.item.cost.amount);
  }, [items, monthStart, monthEnd]);

  const byDate = new Map<string, Charge[]>();
  for (const charge of charges) byDate.set(charge.date, [...(byDate.get(charge.date) ?? []), charge]);
  const monthTotal = charges.reduce((sum, charge) => sum + charge.item.cost.amount, 0);
  // 月が替わったら、列は先頭(その月の最初の請求)へ戻す(key で作り直す)。
  const { trackRef, index, scrollToIndex } = useSwipeDeck(charges.length);
  const focusDate = charges[Math.min(index, charges.length - 1)]?.date ?? null;

  function moveMonth(next: Date) {
    setMonth(startOfMonth(next));
    trackRef.current?.scrollTo?.({ left: 0 });
    scrollToIndex(0, false);
  }

  return (
    <div className="subs-calendar">
      <div className="subs-calendar__card">
        <div className="subs-calendar__head">
          <button type="button" className="subs-calendar__nav" onClick={() => moveMonth(subMonths(month, 1))} aria-label="前の月">
            <ChevronLeft size={18} />
          </button>
          <div className="subs-calendar__title">
            <strong>{formatMonthTitle(month)}</strong>
            <span>この月の請求 {yen(monthTotal)}</span>
          </div>
          <button type="button" className="subs-calendar__nav" onClick={() => moveMonth(addMonths(month, 1))} aria-label="次の月">
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="subs-calendar__weekdays" aria-hidden="true">
          {WEEKDAYS.map((weekday) => (
            <span key={weekday}>{weekday}</span>
          ))}
        </div>
        <div className="subs-calendar__grid">
          {eachDayOfInterval({ start: gridStart, end: gridEnd }).map((day) => {
            const date = toDateStr(day);
            const inMonth = date >= monthStart && date <= monthEnd;
            const dayCharges = inMonth ? (byDate.get(date) ?? []) : [];
            const isSelected = focusDate === date;
            return (
              <button
                key={date}
                type="button"
                disabled={!inMonth || dayCharges.length === 0}
                onClick={() => scrollToIndex(charges.findIndex((charge) => charge.date === date))}
                aria-pressed={isSelected}
                aria-label={
                  dayCharges.length > 0
                    ? `${formatDisplayDate(date)} ${dayCharges.map((c) => c.item.cost.title).join("・")}`
                    : formatDisplayDate(date)
                }
                className={`subs-calendar__cell${inMonth ? "" : " is-outside"}${date === today ? " is-today" : ""}${isSelected ? " is-selected" : ""}${dayCharges.length > 0 ? " has-charge" : ""}`}
              >
                <span className="subs-calendar__day">{day.getDate()}</span>
                {dayCharges.length > 0 && (
                  <span className="subs-calendar__icons">
                    {dayCharges.slice(0, ICONS_PER_CELL).map((charge) => (
                      <ServiceIcon
                        key={charge.item.cost.id ?? charge.item.cost.title}
                        title={charge.item.cost.title}
                        serviceKey={charge.item.detail?.serviceKey}
                        size="sm"
                      />
                    ))}
                    {dayCharges.length > ICONS_PER_CELL && (
                      <span className="subs-calendar__more">+{dayCharges.length - ICONS_PER_CELL}</span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <section className="lh-section">
        <div className="lh-section__head">
          <h2 className="lh-section__title">この月の請求</h2>
          {charges.length > 0 && (
            <span className="lh-section__note">
              {Math.min(index, charges.length - 1) + 1} / {charges.length}件
            </span>
          )}
        </div>
        {charges.length === 0 ? (
          <div className="warm-card lh-group">
            <p className="subs-empty">この月に請求はありません。</p>
          </div>
        ) : (
          <div className="subs-deck" ref={trackRef} aria-label="この月の請求(横に送るとカレンダーの日が光ります)">
            {charges.map((charge, at) => (
              <button
                key={`${charge.item.cost.id}-${charge.date}`}
                type="button"
                data-deck-index={at}
                className={`subs-deck__card${at === index ? " is-current" : ""}`}
                onClick={() => onOpen(charge.item)}
              >
                <span className="subs-deck__top">
                  <ServiceIcon title={charge.item.cost.title} serviceKey={charge.item.detail?.serviceKey} />
                  <span className="subs-deck__date">
                    {formatDisplayDate(charge.date)}
                    {charge.trialEnds ? " · 無料体験おわり" : ""}
                  </span>
                </span>
                <strong className="subs-deck__title">{charge.item.cost.title}</strong>
                <span className="subs-deck__amount">{yen(charge.item.cost.amount)}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
