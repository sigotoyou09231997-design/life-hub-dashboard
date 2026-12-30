import { useState } from "react";
import { Navigation } from "lucide-react";
import type { TripScheduleItem } from "../../types";
import { formatDisplayDate, todayStr } from "../../lib/date";
import { useHomeAddress } from "../../lib/homePlace";
import { buildNaviLinks, canNavigateDay, dayNaviStops, NAVI_MAX_STOPS_BROWSER } from "../../lib/tripDayNavi";
import { Button } from "../ui/Button";
import { Sheet } from "../ui/Sheet";

interface Props {
  /** 旅行の全日程。 */
  items: TripScheduleItem[];
  /** いま日程で見ている日(YYYY-MM-DD)。 */
  date: string;
}

function nowTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** ui/Button と同じ見た目のリンク。iPhone で Google マップのアプリが開くよう、window.open ではなく本物のリンクにする。 */
function NaviAnchor({ href, primary = false, children }: { href: string; primary?: boolean; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`app-button inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 py-2.5 text-center text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${
        primary ? "border border-white/25 bg-accent text-white" : "border border-white/60 bg-white/35 text-accent"
      }`}
    >
      {children}
    </a>
  );
}

/**
 * その日に寄る場所を、現在地から日程の順に、Google マップのナビでまとめて案内する(中身の決まりは src/lib/tripDayNavi.ts)。
 * すぐに Google マップへ飛ばさず、先に回る場所を見せる — 遅れて寄るのをやめた場所を、出発の前に外せるように。
 */
export function TripDayNavi({ items, date }: Props) {
  const homeAddress = useHomeAddress();
  /** 開いた時の時刻。開いている間に時刻が進んで、選んだ場所が勝手に外れないように固定する。 */
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  /** 本人が選び直した場所(日ごと)。 */
  const [picked, setPicked] = useState<Record<string, boolean>>({});

  if (!canNavigateDay(items, date)) return null;
  const now = date === todayStr() ? (openedAt ?? nowTime()) : undefined;
  const stops = dayNaviStops(items, date, { homeAddress, now });
  if (stops.length === 0) return null;

  const isOn = (key: string, on: boolean) => picked[`${date}|${key}`] ?? on;
  const chosen = stops.filter((stop) => isOn(stop.key, stop.on));
  const links = buildNaviLinks(chosen);
  const splitLinks = buildNaviLinks(chosen, NAVI_MAX_STOPS_BROWSER);

  return (
    <div className="trip-day-navi">
      <Button
        variant="secondary"
        className="w-full"
        onClick={() => {
          setPicked({});
          setOpenedAt(nowTime());
        }}
      >
        <Navigation size={17} aria-hidden="true" />
        この日をまとめてナビ
      </Button>
      <Sheet open={openedAt !== null} onClose={() => setOpenedAt(null)} title={`${formatDisplayDate(date)}をまとめてナビ`}>
        {openedAt !== null && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600">現在地から、チェックした場所を上から順に Google マップで案内します。</p>
            <ol className="trip-day-navi__stops" aria-label="案内する場所">
              {stops.map((stop) => {
                const on = isOn(stop.key, stop.on);
                return (
                  <li key={stop.key}>
                    <label className={on ? undefined : "is-off"}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setPicked((current) => ({ ...current, [`${date}|${stop.key}`]: !on }))}
                      />
                      <span className="trip-day-navi__time">{stop.time ?? ""}</span>
                      <span className="trip-day-navi__name">
                        {stop.title}
                        <small>{stop.query}</small>
                        {!on && stop.offReason && <small>{stop.offReason}</small>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ol>
            {chosen.length === 0 ? (
              <p className="text-sm text-slate-600">案内する場所を1つ以上選んでください。</p>
            ) : (
              links.map((link, index) => (
                <NaviAnchor key={link.url} href={link.url} primary={index === 0}>
                  {index === 0 ? <Navigation size={17} aria-hidden="true" /> : null}
                  {links.length === 1 ? `ナビを始める（${chosen.length}か所）` : index === 0 ? `ナビを始める（${link.to}まで）` : `続き（${link.from}から${link.to}まで）`}
                </NaviAnchor>
              ))
            )}
            {splitLinks.length > links.length && (
              <details className="trip-day-navi__split">
                <summary>途中の場所が抜けている時</summary>
                <p>Google マップのアプリではなくブラウザで開くと、途中の場所は3つまでしか入りません。分けて開いてください。</p>
                <div className="flex flex-col gap-3">
                  {splitLinks.map((link) => (
                    <NaviAnchor key={link.url} href={link.url}>
                      {link.from === link.to ? link.to : `${link.from}から${link.to}まで`}
                    </NaviAnchor>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
