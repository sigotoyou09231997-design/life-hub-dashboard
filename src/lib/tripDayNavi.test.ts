import { describe, expect, it } from "vitest";
import type { TripScheduleItem } from "../types";
import { buildNaviLinks, canNavigateDay, dayNaviStops } from "./tripDayNavi";

const DAY = "2026-12-30";
let n = 0;
function it_(title: string, startTime: string | undefined, endTime: string | undefined, partial: Partial<TripScheduleItem> = {}): TripScheduleItem {
  n += 1;
  return { id: `i${n}`, tripId: "t", date: DAY, title, startTime, endTime, type: "sightseeing", createdAt: n, ...partial };
}
const car = { type: "transport", transportMode: "car" } as const;

/** 2026-12-30 の実際の日程の形(車で松山から高松へ)。 */
const CAR_DAY = [
  it_("高松市内で夕食", undefined, undefined, { type: "meal", location: "高松市内" }),
  it_("ホテル朝食", "06:30", "07:00", { type: "meal", location: "ホテル松山" }),
  it_("ホテル出発", "07:30", undefined, { type: "other", location: "ホテル松山" }),
  it_("松山→雲辺寺ロープウェイ", "10:20", "11:45", { ...car, location: "松山 愛媛県松山市" }),
  it_("雲辺寺ロープウェイ", "11:45", "13:15", { location: "雲辺寺 徳島県三好市", address: "徳島県三好市池田町" }),
  it_("雲辺寺→銭形砂絵", "13:15", "13:40", { ...car, location: "雲辺寺 徳島県三好市" }),
  it_("銭形砂絵", "13:40", "14:00", { location: "銭形砂絵 香川県観音寺市" }),
  it_("屋島方面へ移動", "16:00", "16:30", { ...car, location: "銭形砂絵 香川県観音寺市" }),
  it_("屋島", "16:30", "17:25", { location: "屋島 香川県高松市" }),
  it_("レンタカー返却", "18:15", "18:30", { type: "transport", location: "ニコニコレンタカー", address: "香川県高松市天神前1-1" }),
];
const on = (stops: ReturnType<typeof dayNaviStops>) => stops.filter((stop) => stop.on).map((stop) => stop.title);

describe("dayNaviStops", () => {
  it("車で回る場所を日程の順に選ぶ。出発の宿・「A→B」の出発地・時刻の無い予定は選ばない", () => {
    const stops = dayNaviStops(CAR_DAY, DAY);
    expect(on(stops)).toEqual(["雲辺寺ロープウェイ", "銭形砂絵", "屋島", "レンタカー返却"]);
    expect(stops.some((stop) => stop.query.startsWith("松山 "))).toBe(false);
    expect(stops.find((stop) => stop.title === "ホテル朝食")?.offReason).toBe("出発する場所です");
    expect(stops.find((stop) => stop.title === "高松市内で夕食")?.offReason).toBe("時刻が決まっていません");
  });

  it("今日なら、もう終わった予定を外す(途中のものは残す)", () => {
    expect(on(dayNaviStops(CAR_DAY, DAY, { now: "13:30" }))).toEqual(["銭形砂絵", "屋島", "レンタカー返却"]);
    expect(on(dayNaviStops(CAR_DAY, DAY, { now: "13:50" }))[0]).toBe("銭形砂絵");
  });

  it("住所が入っていれば住所を渡す", () => {
    expect(dayNaviStops(CAR_DAY, DAY).find((stop) => stop.title === "レンタカー返却")?.query).toBe("香川県高松市天神前1-1");
  });

  it("フェリーや徒歩で行く場所は外し、車に乗ってからの場所を選ぶ", () => {
    const stops = dayNaviStops(
      [
        it_("準備", "07:00", "07:20", { type: "other", location: "ホテル" }),
        it_("ホテル→高松港", "07:20", "07:40", { type: "transport", transportMode: "walk", location: "ホテル" }),
        it_("高松港→土庄港 フェリー", "08:02", "09:02", { type: "transport", transportMode: "ferry", location: "高松港" }),
        it_("レンタカー手続き", "09:02", "09:25", { type: "other", location: "土庄港" }),
        it_("土庄港→エンジェルロード", "09:25", "10:05", { ...car, location: "土庄港" }),
        it_("エンジェルロード", "10:05", "10:35", { location: "エンジェルロード" }),
        it_("エンジェルロード→土庄港", "15:30", "16:10", { ...car, location: "エンジェルロード" }),
        it_("乗船準備", "16:10", "17:20", { type: "other", location: "土庄港" }),
        it_("土庄港→高松港 フェリー", "17:30", "18:30", { type: "transport", transportMode: "ferry", location: "土庄港" }),
        it_("夕食", "19:00", "20:00", { type: "meal", location: "高松駅" }),
      ],
      DAY,
    );
    expect(on(stops)).toEqual(["エンジェルロード", "乗船準備"]);
    expect(stops.find((stop) => stop.title === "夕食")?.offReason).toBe("車で行く場所ではありません");
  });

  it("移動の目的地が入っていれば、そこへ案内する(到着地の予定が続けば1つにまとめる)", () => {
    const stops = dayNaviStops(
      [
        it_("ドライブ", "09:00", "10:00", { ...car, location: "駅", endLocation: "霊山寺" }),
        it_("参拝", "10:00", "10:30", { location: "霊山寺" }),
      ],
      DAY,
    );
    expect(stops.map((stop) => stop.query)).toEqual(["霊山寺"]);
  });

  it("「自宅」は、住所があれば住所に、無ければ出さない", () => {
    const items = [it_("帰る", "18:00", "19:00", { location: "自宅" })];
    expect(dayNaviStops(items, DAY)).toEqual([]);
    expect(dayNaviStops(items, DAY, { homeAddress: "栃木県下野市1-1" })[0].query).toBe("栃木県下野市1-1");
  });

  it("同期で空の欄が null で来ても落ちない", () => {
    const nulls = { endTime: null, address: null, endLocation: null, endAddress: null, transportMode: null } as unknown as Partial<TripScheduleItem>;
    expect(on(dayNaviStops([it_("観光", "09:00", undefined, { location: "霊山寺", ...nulls })], DAY, { now: "08:00" }))).toEqual(["観光"]);
  });
});

describe("canNavigateDay", () => {
  it("車の移動がある日と、手段を決めていない日だけ", () => {
    expect(canNavigateDay(CAR_DAY, DAY)).toBe(true);
    expect(canNavigateDay([it_("観光", "09:00", undefined)], DAY)).toBe(true);
    expect(canNavigateDay([it_("琴平→丸亀", "09:20", "09:50", { type: "transport", transportMode: "train" })], DAY)).toBe(false);
  });
});

describe("buildNaviLinks", () => {
  const stops = (count: number) => Array.from({ length: count }, (_, i) => ({ title: `T${i + 1}`, query: `場所${i + 1}` }));

  it("出発地を書かず、最後を目的地・手前を経由地にして、すぐ案内に入る", () => {
    const params = new URL(buildNaviLinks(stops(3))[0].url).searchParams;
    expect(params.has("origin")).toBe(false);
    expect(params.get("destination")).toBe("場所3");
    expect(params.get("waypoints")).toBe("場所1|場所2");
    expect(params.get("travelmode")).toBe("driving");
    expect(params.get("dir_action")).toBe("navigate");
  });

  it("10か所までは1本。超えたら続きを次の1本にし、どの場所も1回ずつ入る", () => {
    expect(buildNaviLinks(stops(10))).toHaveLength(1);
    const links = buildNaviLinks(stops(11));
    expect(links.map((link) => [link.from, link.to])).toEqual([["T1", "T10"], ["T11", "T11"]]);
    expect(new URL(links[1].url).searchParams.has("waypoints")).toBe(false);
  });
});
