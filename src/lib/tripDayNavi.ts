import type { TripScheduleItem } from "../types";
import { buildNavigateUrl, type TravelMode } from "./googleMaps";
import { isHomePlace } from "./homePlace";
import { routeKey } from "./mailPlanImport";
import { endMapQueryFor, mapQueryFor } from "./scheduleDetails";
import { orderScheduleDay } from "./scheduleOrder";
import { legModeForTransport, MAX_WAYPOINTS_DESKTOP, MAX_WAYPOINTS_MOBILE } from "./tripDayRoute";

/**
 * 「この日をまとめてナビ」(2026-12-30、本人「カーナビの時に1日のルートをまとめて誘導してくれるようにできない?」)。
 *
 * 「この日の経路を地図で見る」(src/lib/tripDayRoute.ts)は、1日を振り返る地図なので、朝の宿から全部を1本につなぐ。
 * こちらは運転しながら使うもの: 出発地は書かず(Google マップが現在地から始める)、もう済んだ場所と、車で行かない場所は
 * はじめから外しておく。何を回るかは画面で選び直せる(TripDayNavi.tsx)。
 */
export interface NaviStop {
  /** 選んだ・外したを覚える鍵(その日の中で重ならない)。 */
  key: string;
  /** 一覧に出す名前(予定の題名。移動の目的地は、その場所の名前)。 */
  title: string;
  /** Google マップに渡す文字。 */
  query: string;
  time?: string;
  /** はじめから選んでおくか。 */
  on: boolean;
  /** はじめから外した理由(一覧に小さく添える)。 */
  offReason?: string;
}

/** 題名が「A→B」の移動か。場所(出発地)には、もう居る。 */
function isLeg(item: TripScheduleItem): boolean {
  return item.type === "transport" && (/[→⇒➡]/.test(item.title) || Boolean(item.endLocation?.trim() || item.endAddress?.trim()));
}

/**
 * まとめてナビを出す日か。車(タクシー)の移動がある日と、移動手段を1つも決めていない日。
 * 電車や徒歩だけの日に車の案内を出しても、使い道が無い。
 */
export function canNavigateDay(items: TripScheduleItem[], date: string): boolean {
  const modes = items.filter((item) => item.date === date && item.type === "transport" && item.transportMode).map((item) => item.transportMode);
  return modes.length === 0 || modes.some((mode) => mode === "car" || mode === "taxi");
}

export interface NaviOptions {
  /** 設定に入れた自宅の住所。無ければ「自宅」は出さない(似た名前のお店へ案内してしまうため)。 */
  homeAddress?: string;
  /** その日が今日なら、いまの時刻(HH:mm)。これより前に終わる予定は外しておく。 */
  now?: string;
}

/** その日に寄る場所を、日程の並びで。続けて同じ場所が来るもの(到着→見学など)は1つにまとめる。 */
export function dayNaviStops(items: TripScheduleItem[], date: string, { homeAddress, now }: NaviOptions = {}): NaviStop[] {
  const day = orderScheduleDay(items.filter((item) => item.date === date));
  const hasTime = day.some((item) => item.startTime);
  const hasCar = day.some((item) => item.type === "transport" && legModeForTransport(item.transportMode) === "driving");

  interface Draft extends Omit<NaviStop, "key" | "on" | "offReason"> {
    keys: Set<string>;
    /** 車で着く場所か(直前の移動の手段)。手段の分からない所は undefined。 */
    byCar?: boolean;
    /** 最初の移動より前の、宿や準備の予定か(いま居る場所)。同じ場所で観光もしていれば(sight)、寄る場所として扱う。 */
    start: boolean;
    sight: boolean;
    until?: string;
  }
  const drafts: Draft[] = [];
  let byCar: boolean | undefined;

  function push(item: TripScheduleItem, title: string, rawQuery: string | undefined, name: string | undefined, time?: string) {
    if (!rawQuery) return;
    const home = isHomePlace(rawQuery);
    if (home && !homeAddress?.trim()) return;
    const query = home ? homeAddress!.trim() : rawQuery;
    const keys = [routeKey(query), ...(name?.trim() ? [routeKey(name)] : [])];
    const until = item.endTime ?? item.startTime;
    const last = drafts[drafts.length - 1];
    // 住所の入った予定と、場所の名前だけの予定が続くこともあるので、どちらかが同じなら同じ場所とみなす。
    if (last && keys.some((key) => last.keys.has(key))) {
      keys.forEach((key) => last.keys.add(key));
      if (until && until > (last.until ?? "")) last.until = until;
      if (item.type === "sightseeing") last.sight = true;
      if (byCar === undefined && (item.type === "lodging" || item.type === "other")) last.start = true;
      return;
    }
    drafts.push({
      title,
      query,
      time,
      keys: new Set(keys),
      byCar,
      start: byCar === undefined && (item.type === "lodging" || item.type === "other"),
      sight: item.type === "sightseeing",
      until,
    });
  }

  for (const item of day) {
    if (item.type === "transport") {
      const mode = legModeForTransport(item.transportMode);
      // 「A→B」の車の移動は、A にはもう車で居るので、寄る場所に数えない。フェリーなどの乗り場は、そこまで行くので数える。
      if (!isLeg(item) || (mode !== undefined && mode !== "driving")) {
        push(item, item.title.trim(), mapQueryFor(item), item.location, item.startTime);
      }
      if (item.transportMode) byCar = mode === "driving";
      push(item, item.endLocation?.trim() || item.title.trim(), endMapQueryFor(item), item.endLocation ?? undefined, item.endTime ?? undefined);
    } else {
      push(item, item.title.trim(), mapQueryFor(item), item.location, item.startTime);
    }
  }

  return drafts.map(({ title, query, time, byCar: reachedByCar, start, sight, until }, index) => {
    const offReason =
      now && until && until <= now
        ? "時刻を過ぎています"
        : hasTime && !until
          ? "時刻が決まっていません"
          : hasCar && start && !sight
            ? "出発する場所です"
            : hasCar && reachedByCar === false
              ? "車で行く場所ではありません"
              : undefined;
    return { key: `${index}|${routeKey(query)}`, title, query, time, on: !offReason, offReason };
  });
}

/** Google マップのアプリが1本で受け取れる数(経由地9つ＋目的地)。 */
export const NAVI_MAX_STOPS = MAX_WAYPOINTS_DESKTOP + 1;
/** スマホのブラウザで開いた時に受け取れる数(経由地3つ＋目的地)。 */
export const NAVI_MAX_STOPS_BROWSER = MAX_WAYPOINTS_MOBILE + 1;

export interface NaviLink {
  url: string;
  from: string;
  to: string;
}

/**
 * 選んだ場所を、案内のリンクにする。1本に入りきらなければ、続きを次の1本にする。
 * どの1本も現在地から始まるので、つなぎ目の場所を2回入れる必要は無い。
 */
export function buildNaviLinks(stops: Pick<NaviStop, "title" | "query">[], perLink = NAVI_MAX_STOPS, mode: TravelMode = "driving"): NaviLink[] {
  const links: NaviLink[] = [];
  for (let start = 0; start < stops.length; start += perLink) {
    const chunk = stops.slice(start, start + perLink);
    links.push({ url: buildNavigateUrl(chunk.map((stop) => stop.query), mode), from: chunk[0].title, to: chunk[chunk.length - 1].title });
  }
  return links;
}
