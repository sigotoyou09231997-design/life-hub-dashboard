import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, CalendarRange, ChevronLeft, ChevronRight, MapPin, Plane, Plus } from "lucide-react";
import { db } from "../../db/schema";
import type { Trip } from "../../types";
import { formatDisplayDate, todayStr, tripCountdownLabel, tripDurationLabel } from "../../lib/date";
import { occurringOn } from "../../lib/eventSpan";
import { useTripCover } from "../../hooks/useTripCover";
import { TripRemoveButton } from "./TripRemoveButton";
import { TripCoverArt } from "./TripCoverArt";

interface Props {
  /** これから行く旅行(旅行中を含む)。並びは src/lib/tripListSections.ts の通り、旅行中 → 出発の近い順。 */
  trips: Trip[];
  onDelete: (id: string) => void;
  /** 帯の最後の「新しい旅行」。旅行カードと同じ高さで並べる(PC で右側が空かないように)。 */
  onCreate: () => void;
}

/** 金額は必ず全部出す。万で丸めない(過去に丸めて差し戻された)。 */
function yen(value: number): string {
  return `¥${value.toLocaleString("ja-JP")}`;
}

/**
 * 旅行一覧の「これから行く」。写真を大きく使ったカードを横にすべらせる(2026-11-30。X の旅行アプリ
 * 「Roamora」の作りへ寄せた。本人「このアプリのデザインと動きを取り入れたい」)。
 *
 * 動き(src/styles/pages/trips-carousel.css):
 *   - 横スクロール＋スクロールスナップ。指を離すとカードが真ん中(PC は左端)に止まる。
 *   - 真ん中のカードほど大きく・濃く、端へ行くほど少し小さく・薄く。スクロールの位置に合わせて連続で変わる
 *     (CSS のスクロール連動アニメーション。JS で毎フレーム動かさない)。使えない環境では大きさは変えない。
 *   - 動きを減らす設定では、大きさ・濃さの変化を止め、ただのスナップするスクロールにする。
 *
 * 参考にあった「♡」と星の評価は入れない。LIFE HUB にお気に入りも評価も無く、押しても何も起きない飾りになるため。
 * 右上の丸は削除(招かれた旅行なら「共有」の印)で、前のカードと同じ。
 */
export function TripCarousel({ trips, onDelete, onCreate }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  // 前後のボタンは、横にはみ出している時だけ出す(PC で全部見えている時は要らない)。
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const measure = () => setOverflowing(track.scrollWidth - track.clientWidth > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [trips.length]);

  // 前後のボタン: マウスやキーボードだけの人でも横に送れるように。1枚ぶん(＋間)動かす。
  function step(direction: 1 | -1) {
    const track = trackRef.current;
    if (!track) return;
    const slide = track.querySelector<HTMLElement>(".trip-carousel__item");
    const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
    const distance = (slide?.offsetWidth ?? track.clientWidth * 0.8) + gap;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: direction * distance, behavior: reduce ? "auto" : "smooth" });
  }

  return (
    <section className="trips-board__section trip-carousel-section" aria-labelledby="trips-upcoming-title">
      <div className="trips-head" data-page-block>
        <h2 id="trips-upcoming-title">これから行く</h2>
        <span>{trips.length}</span>
        {overflowing && (
          <div className="trip-carousel__nav">
            <button type="button" className="lh-key trip-carousel__step" aria-label="前の旅行" onClick={() => step(-1)}>
              <ChevronLeft size={18} />
            </button>
            <button type="button" className="lh-key trip-carousel__step" aria-label="次の旅行" onClick={() => step(1)}>
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
      <div
        ref={trackRef}
        className="trip-carousel"
        role="list"
        aria-label="これから行く旅行"
      >
        {trips.map((trip, index) => (
          <div key={trip.id} className="trip-carousel__item" role="listitem">
            <TripSlide trip={trip} first={index === 0} onDelete={onDelete} />
          </div>
        ))}
        <div className="trip-carousel__item" role="listitem">
          <button type="button" className="trip-slide trip-slide--new" onClick={onCreate}>
            <span className="trip-slide__new-icon" aria-hidden="true">
              <Plus size={22} />
            </span>
            <strong>新しい旅行</strong>
            <small>行き先と日程を入れると、日程・費用・持ち物をまとめられます。</small>
          </button>
        </div>
      </div>
    </section>
  );
}

function TripSlide({ trip, first, onDelete }: { trip: Trip; first: boolean; onDelete: (id: string) => void }) {
  const today = todayStr();
  const cover = useTripCover(trip.name, trip.destination ?? "");
  // 「計画中」の印のまま出発した旅行も、日付の上で旅行中なら旅行中として見せる(一覧の並びと同じ考え方)。
  const ongoing = trip.status === "ongoing" || (trip.startDate <= today && today <= trip.endDate);
  const countdown = tripCountdownLabel(trip.startDate, trip.endDate, today);

  const stats = useLiveQuery(async () => {
    if (!trip.id) return null;
    const [schedule, expenses, packing] = await Promise.all([
      db.tripSchedule.where("tripId").equals(trip.id).toArray(),
      db.tripExpenses.where("tripId").equals(trip.id).toArray(),
      db.tripPackingItems.where("tripId").equals(trip.id).toArray(),
    ]);
    return {
      // 旅行中は「今日ぶんが何件あるか」、出発前は旅程全体の件数。
      plans: ongoing ? occurringOn(schedule, today).length : schedule.length,
      spent: expenses.reduce((sum, expense) => sum + expense.amount, 0),
      packed: packing.filter((item) => item.checked).length,
      packing: packing.length,
    };
  }, [trip.id, ongoing, today]);

  const kicker = ongoing ? "旅行中" : first ? "次の旅行" : "計画中";

  return (
    <Link to={`/trips/${trip.id}`} className="trip-slide">
      {cover.url ? (
        <div className="trip-slide__photo" style={{ backgroundImage: `url('${cover.url}')` }} aria-hidden="true" />
      ) : (
        <TripCoverArt cover={cover} className="trip-slide__photo" />
      )}
      <div className="trip-slide__veil" aria-hidden="true" />

      <div className="trip-slide__top">
        <span className="trip-slide__kicker">
          <Plane size={13} aria-hidden="true" />
          {kicker}
        </span>
        {countdown && <span className="trip-slide__countdown">{countdown}</span>}
      </div>
      <TripRemoveButton trip={trip} onDelete={onDelete} />

      <div className="trip-slide__body">
        {trip.destination && (
          <p className="trip-slide__place">
            <MapPin size={13} aria-hidden="true" />
            {trip.destination}
          </p>
        )}
        <h3 className="trip-slide__name">{trip.name}</h3>
        <p className="trip-slide__dates">
          <CalendarRange size={13} aria-hidden="true" />
          {formatDisplayDate(trip.startDate)} 〜 {formatDisplayDate(trip.endDate)}
          <span aria-hidden="true">・</span>
          {tripDurationLabel(trip.startDate, trip.endDate)}
        </p>
        <p className="trip-slide__stats">
          <span>{ongoing ? "今日の予定" : "旅程"} {stats ? `${stats.plans}件` : "—"}</span>
          <span>使った額 {stats ? yen(stats.spent) : "—"}</span>
          <span>持ち物 {stats ? `${stats.packed}/${stats.packing}` : "—"}</span>
        </p>

        <span className="trip-slide__cta">
          <span>詳しく見る</span>
          <span className="trip-slide__go" aria-hidden="true">
            <ArrowRight size={18} />
          </span>
        </span>
      </div>
    </Link>
  );
}
