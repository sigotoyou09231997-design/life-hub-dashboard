import { useId, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ChevronDown, ChevronRight, Plane } from "lucide-react";
import type { Trip } from "../../types";
import type { TripCoverResult } from "../../hooks/useTripCover";
import { tripBandNote, tripPrepLead, tripPrepSteps, type TripFacts, type TripRing } from "../../lib/homeLayout";
import { TripCoverArt } from "../trips/TripCoverArt";

/** 輪の円周(半径26)。 */
const RING_LENGTH = 2 * Math.PI * 26;

interface Props {
  trip: Trip;
  cover: TripCoverResult;
  ring: TripRing | null;
  /** 帯のひとことの先頭に出す日付(「12/19〜12/22」)。 */
  when: string;
  facts: TripFacts | null | undefined;
  /** PC では帯を押すとそのまま旅行へ移る(準備の進み具合は開かない)。 */
  desktop: boolean;
}

function Ring({ ring }: { ring: TripRing }) {
  return (
    <span className="hm-trip__ring">
      <svg viewBox="0 0 60 60" aria-hidden="true">
        <circle cx="30" cy="30" r="26" className="hm-trip__ring-base" />
        <circle cx="30" cy="30" r="26" className="hm-trip__ring-value" strokeDasharray={`${(ring.ratio * RING_LENGTH).toFixed(1)} ${RING_LENGTH.toFixed(1)}`} transform="rotate(-90 30 30)" />
      </svg>
      <span className="hm-trip__ring-text">
        <small>{ring.top}</small>
        {/* 数字と単位で4文字以上(「120日」「12日目」)は、輪の線に当たらないよう一回り小さくする。 */}
        <b className={[...ring.value, ...ring.unit].length >= 4 ? "is-long" : undefined}>
          {/* 数字だけを別の span に: 開いた時に 0 から数え上がる(useDesignMotion の COUNT_SELECTOR)。 */}
          {/^\d+$/.test(ring.value) ? <span className="hm-count">{ring.value}</span> : ring.value}
          {ring.unit && <i>{ring.unit}</i>}
        </b>
      </span>
    </span>
  );
}

/**
 * ホームの「次の旅行」(2026-12-17)。写真の帯1本: 左に名前と日付・持ち物の残り、右に「あと5日」の輪。
 * スマホは帯を押すと下に準備の進み具合(宿 → 移動 → 日程 → 持ち物の、節のある線)と「しおりを開く」が開く。
 * PC は帯を押すとそのまま旅行へ移る。何を出すかは src/lib/homeLayout.ts(tripRing・tripPrepSteps・tripBandNote)。
 */
export function HomeTrip({ trip, cover, ring, when, facts, desktop }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const to = trip.id ? `/trips/${trip.id}` : "/trips";
  const note = [when, tripBandNote(facts)].filter(Boolean).join("・");
  const steps = facts ? tripPrepSteps(facts) : [];
  const lead = tripPrepLead(steps);

  const band = (
    <>
      {cover.url ? (
        <span className="hm-trip__photo" style={{ backgroundImage: `url('${cover.url}')` }} aria-hidden="true" />
      ) : (
        // 写真が無い時は、行き先の色の面＋地名の表紙(src/components/trips/TripCoverArt.tsx)。
        <TripCoverArt cover={cover} className="hm-trip__photo" size="thumb" />
      )}
      <span className="hm-trip__plate">
        <small>
          {trip.status === "ongoing" ? "旅行中" : "次の旅行"}
          {/* スマホは帯を押すと下に開くので、その印(開くと上向きになる)。PC はそのまま旅行へ移るので出さない。 */}
          {!desktop && <ChevronDown className="hm-trip__chev" size={13} strokeWidth={2.6} aria-hidden="true" />}
        </small>
        <strong>{trip.name || trip.destination}</strong>
        {note && <span>{note}</span>}
      </span>
      {ring && <Ring ring={ring} />}
    </>
  );

  if (desktop) {
    return (
      <Link to={to} className="hm-card hm-trip" data-expand>
        <div className="hm-trip__band">{band}</div>
      </Link>
    );
  }

  return (
    <div className={`hm-card hm-trip${open ? " is-open" : ""}`}>
      <div className="hm-trip__band">
        {band}
        {/* 帯の上いっぱいに重ねた、見えない押す所(写真の表紙は <div> なので、<button> の中には入れない)。 */}
        <button type="button" className="hm-trip__toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
          <span className="sr-only">
            {trip.name || trip.destination}の準備の進み具合を{open ? "閉じる" : "開く"}
          </span>
        </button>
      </div>
      <div id={panelId} className="hm-trip__more">
        <div className="hm-trip__more-in">
          {steps.length > 0 && (
            <ol className="hm-track" aria-label="準備の進み具合" style={{ "--lead": Math.max(0, lead - 1) } as CSSProperties}>
              {steps.map((step) => (
                <li key={step.key} className={step.done ? "is-done" : undefined}>
                  <i aria-hidden="true">
                    <Check size={12} strokeWidth={3.4} />
                  </i>
                  <b>{step.label}</b>
                  <small>
                    <span className="sr-only">{step.done ? "済み " : "まだ "}</span>
                    {step.note}
                  </small>
                </li>
              ))}
            </ol>
          )}
          <Link to={to} className="hm-key hm-key--primary hm-key--sm hm-trip__open">
            しおりを開く
            <ArrowRight size={15} strokeWidth={2.4} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}

/** 旅行がまだ無い時の、1行の入口。 */
export function HomeTripInvite() {
  return (
    <Link to="/trips" className="hm-card hm-list hm-attention">
      <span className="hm-arow">
        <span className="hm-arow__icon is-trip" aria-hidden="true">
          <Plane size={16} strokeWidth={2.1} />
        </span>
        <span className="hm-arow__copy">
          <strong>次はどこへ</strong>
          <small>旅の計画を立てましょう</small>
        </span>
        <span className="hm-arow__go">
          <ChevronRight size={16} aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
