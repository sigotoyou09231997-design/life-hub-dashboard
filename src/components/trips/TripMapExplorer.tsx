import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, MapPin, Route as RouteIcon } from "lucide-react";
import type { TripRoutePlace, TripScheduleItem } from "../../types";
import { buildMapEmbedUrl, buildMapSearchUrl, buildRouteEmbedUrl } from "../../lib/googleMaps";
import { buildRouteTimeline } from "../../lib/tripRouteTimeline";

interface Props {
  /** いま見ている日の場所(回る順)。 */
  places: TripRoutePlace[];
  schedule: TripScheduleItem[];
  /** 上に出す見出し(「1日目 12/8(火)」など)。 */
  label: string;
  onClose: () => void;
}

/**
 * 全画面の地図(2026-12-02、本人「Googleマップとかはダイナミックに出して」+ X @jenidesignns の地図の画面)。
 * 画面いっぱいの地図の上に、戻る・表示の切り替えの丸いボタンを浮かせ、下に場所のカードを横すべりで並べる。
 * カードを送ると(真ん中に来たカード)、地図がその場所へ切り替わる。右上のボタンで「全体の経路」と行き来する。
 *
 * 地図はキー無しの Google マップの埋め込み(src/lib/googleMaps.ts)。場所は住所の文字しか持っていない
 * (座標が無い)ので、参考のような写真のピンは立てられない — 埋め込みの赤いピンがその場所に立つ。
 */
export function TripMapExplorer({ places, schedule, label, onClose }: Props) {
  const stops = buildRouteTimeline(places, schedule);
  const [index, setIndex] = useState(0);
  const [showRoute, setShowRoute] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  // 開いている間は裏のページを止め、Esc で閉じる。最初のカーソルは「戻る」に置く。
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.documentElement.style.overflow = "hidden";
    backRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  // 横すべりで真ん中に来たカードを、選んでいる場所にする(指で送るだけで地図が付いてくる)。
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const at = visible ? Number((visible.target as HTMLElement).dataset.index) : NaN;
        if (!Number.isNaN(at)) setIndex(at);
      },
      { root: track, threshold: [0.6, 0.9] },
    );
    track.querySelectorAll("[data-index]").forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [places.length]);

  const select = (at: number) => {
    setIndex(at);
    setShowRoute(false);
    const card = trackRef.current?.querySelector<HTMLElement>(`[data-index="${at}"]`);
    card?.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  const current = stops[Math.min(index, stops.length - 1)];
  const mapSrc = showRoute || !current ? buildRouteEmbedUrl(places.map((place) => place.address)) : buildMapEmbedUrl(current.place.address);

  return (
    <div className="trip-map" role="dialog" aria-modal="true" aria-label={`${label}の地図`}>
      {/* key で地図を作り直し、切り替わるたびにふわっと出す(.trip-map__frame の動き)。 */}
      <iframe
        key={mapSrc}
        className="trip-map__frame"
        title={showRoute || !current ? `${label}の経路の地図` : `${current.place.name}の地図`}
        src={mapSrc}
        referrerPolicy="no-referrer-when-downgrade"
      />

      <div className="trip-map__top">
        <button ref={backRef} type="button" className="trip-map__round" onClick={onClose} aria-label="地図を閉じる">
          <ArrowLeft size={20} />
        </button>
        {places.length > 1 && (
          <button
            type="button"
            className="trip-map__round"
            onClick={() => setShowRoute((on) => !on)}
            aria-pressed={showRoute}
            aria-label={showRoute ? "選んだ場所の地図にする" : "全体の経路を見る"}
          >
            {showRoute ? <MapPin size={19} /> : <RouteIcon size={19} />}
          </button>
        )}
      </div>

      <div className="trip-map__cards" ref={trackRef} aria-label="場所(横に送ると地図が切り替わります)">
        {stops.map((stop, at) => (
          <article key={stop.place.id ?? at} data-index={at} className={`trip-map__card${at === index && !showRoute ? " is-current" : ""}`}>
            {/* 参考(X @jenidesignns)のカードと同じ並び: 左に文字とボタン、右に四角(参考は写真。場所の写真は無いので番号)。 */}
            <button type="button" className="trip-map__pick" onClick={() => select(at)}>
              <span className="trip-map__body">
                <strong>{stop.place.name}</strong>
                <small>
                  {stop.startTime ? `${stop.startTime}${stop.endTime ? `〜${stop.endTime}` : ""}・` : ""}
                  {stop.place.address}
                </small>
                {stop.place.memo && <span className="trip-map__memo">{stop.place.memo}</span>}
              </span>
            </button>
            <a className="trip-map__go" href={buildMapSearchUrl(stop.place.address)} target="_blank" rel="noreferrer">
              Googleマップで開く
              <ExternalLink size={13} aria-hidden="true" />
            </a>
            <span className="trip-map__tile" aria-hidden="true">
              {at + 1}
              <small>/ {stops.length}</small>
            </span>
          </article>
        ))}
      </div>

      {/* 下の横長の札(参考の検索欄の位置)。どの日の何か所目を見ているか。 */}
      <p className="trip-map__bar">
        <MapPin size={17} aria-hidden="true" />
        <span className="trip-map__bar-label">{label}</span>
        <small>{showRoute ? `全体の経路・${places.length}か所` : `${Math.min(index, stops.length - 1) + 1} / ${stops.length}か所`}</small>
      </p>
    </div>
  );
}
