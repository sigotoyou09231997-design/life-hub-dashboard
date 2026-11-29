import { useLiveQuery } from "dexie-react-hooks";
import type { CalendarEvent } from "../../types";
import { db } from "../../db/schema";
import { PersonTags } from "./PersonTags";
import { CalendarClock, CalendarRange, Clock, MapPin, Trash2 } from "lucide-react";
import { spanLabel, spanTimeText } from "../../lib/eventSpan";
import { Badge } from "../ui/Badge";
import { ListRow } from "../ui/ListRow";
import { EmptyState } from "../ui/EmptyState";
import type { EmptyIllustrationKind } from "../ui/EmptyIllustration";
import { getScheduleCategory } from "../../lib/scheduleCategories";
import { isRepeating, repeatLabel } from "../../lib/repeatRule";
import { parseSoccerMatch } from "../../lib/soccerMatch";
import { SoccerMatchTitle } from "./SoccerCrests";
import { eventMeetingLink } from "../../lib/meetingLink";
import { MeetingJoinLink } from "./MeetingJoinLink";

interface Props {
  events: CalendarEvent[];
  onEdit: (e: CalendarEvent) => void;
  onDelete: (id: string) => void;
  emptyMessage?: string;
  /** 空の時の一言と線画(UI/UX 調査メモ 第4弾 B-6)。「まだ1件も無い」一覧でだけ渡す —
   *  カレンダーで選んだ日が空いているだけの時にまで絵を出すと、うるさくなるため。 */
  emptyDescription?: string;
  emptyIllustration?: EmptyIllustrationKind;
  /** 「その日」を見ている一覧(今日・カレンダーの選んだ日)ではその日付を渡す。
   * またがる予定に「2日目/3日」と出せる。日をまたいで並べる一覧では渡さない
   * (代わりに「9/27(日)〜9/29(火)」が出る)。 */
  onDate?: string;
}

export function EventList({ events, onEdit, onDelete, emptyMessage = "予定はありません", emptyDescription, emptyIllustration, onDate }: Props) {
  // 「誰の予定か」の名前と色。1件ずつ引くとリストの行数だけ購読が増えるので、
  // ここで1回だけ引いて各行へ配る。空の早期returnより前に置くこと(フックの規則)。
  const people = useLiveQuery(() => db.eventPeople.toArray(), []) ?? [];

  if (events.length === 0) {
    return <EmptyState icon={CalendarClock} illustration={emptyIllustration} title={emptyMessage} description={emptyDescription} />;
  }

  const sorted = [...events].sort((a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return (a.startTime ?? "").localeCompare(b.startTime ?? "");
  });

  return (
    <div className="space-y-2">
      {sorted.map((ev) => {
        const category = getScheduleCategory(ev.category);
        const span = spanLabel(ev, onDate);
        const soccer = parseSoccerMatch(ev);
        const meeting = eventMeetingLink(ev);
        return (
          <ListRow key={ev.id} interactive className={`p-0${soccer ? " event-row--soccer" : ""}`}>
            <button
              type="button"
              onClick={() => onEdit(ev)}
              aria-label={`${ev.title}を編集`}
              className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            />
            <div className="pointer-events-none relative z-10 flex items-start justify-between gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium text-slate-900" title={ev.title}>
                  {soccer ? <SoccerMatchTitle match={soccer} size={22} /> : ev.title}
                </p>
                {/* 時刻・場所・カテゴリを1行にまとめる(以前はカテゴリだけ独立した行に
                    置いていて、1件あたり1行ぶん余計に高さを使っていた)。 */}
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                  <span className="flex items-center gap-1">
                    <Clock size={12} />
                    {spanTimeText(ev, onDate)}
                  </span>
                  {span && (
                    <span className="flex items-center gap-1 whitespace-nowrap font-medium text-slate-500">
                      <CalendarRange size={12} />
                      {span}
                    </span>
                  )}
                  {ev.location && (
                    // 長い住所(「東京都千代田区丸の内…23階 大会議室」)で印が縮んで点になり、文が印の下へ回り込んでいた。
                    // 印は縮めず1行目にそろえ、住所は2行までで切る(全文は編集を開けば見える・title でも出る)。
                    <span className="flex min-w-0 items-start gap-1" title={ev.location}>
                      <MapPin size={12} className="mt-[0.2em] shrink-0" />
                      <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{ev.location}</span>
                    </span>
                  )}
                  {soccer ? (
                    // サッカーの試合は、リーグ名・U-NEXT の札を必ず時刻・場所の次の行から始める(2026-11-30 本人)。
                    // 場所の長さしだいで札が場所の横に入り込んだり、U-NEXT だけ次の行へ落ちたりしてそろわなかったため。
                    <span className="flex basis-full flex-wrap items-center gap-x-2.5 gap-y-1">
                      {soccer.competition && <Badge tone="accent">{soccer.competition}</Badge>}
                      {soccer.unext && <span className="soccer-unext">U-NEXT</span>}
                      <PersonTags event={ev} people={people} />
                      {isRepeating(ev.repeat) && <Badge tone="accent">{repeatLabel(ev.repeat)}</Badge>}
                    </span>
                  ) : (
                    <>
                      <Badge tone={category.tone}>{category.label}</Badge>
                      <PersonTags event={ev} people={people} />
                      {isRepeating(ev.repeat) && <Badge tone="accent">{repeatLabel(ev.repeat)}</Badge>}
                    </>
                  )}
                </div>
              </div>
              {/* オンライン会議のリンクがあれば、編集を開かずにそのまま入れるボタン(2026-11-26)。 */}
              {meeting && <MeetingJoinLink link={meeting} className="pointer-events-auto self-center" />}
              <button
                type="button"
                // 確認は聞かない。消したあと5秒間「元に戻す」が出る(UI/UX 調査メモ 第4弾 A-2。
                // お知らせは onDelete を渡している画面が出す)。
                onClick={() => {
                  if (ev.id) onDelete(ev.id);
                }}
                aria-label="削除"
                className="pointer-events-auto shrink-0 rounded-full p-1.5 text-slate-300 transition-colors active:bg-red-50 active:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </ListRow>
        );
      })}
    </div>
  );
}
