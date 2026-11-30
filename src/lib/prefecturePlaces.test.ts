import { describe, expect, it } from "vitest";
import { PREFECTURE_PLACES, prefectureOf } from "./prefecturePlaces";

describe("prefectureOf", () => {
  it("47都道府県がそろっていて、名前が重ならない", () => {
    expect(PREFECTURE_PLACES).toHaveLength(47);
    expect(new Set(PREFECTURE_PLACES.map((place) => place.name)).size).toBe(47);
  });

  it("都道府県名(県なし・県つき)で決まる", () => {
    expect(prefectureOf("", "京都")?.name).toBe("京都府");
    expect(prefectureOf("", "香川県")?.name).toBe("香川県");
    expect(prefectureOf("", "北海道")?.name).toBe("北海道");
  });

  it("温泉地・市町村・名所からも決まる", () => {
    expect(prefectureOf("冬の温泉", "草津")?.name).toBe("群馬県");
    expect(prefectureOf("", "金沢")?.name).toBe("石川県");
    expect(prefectureOf("", "那覇")?.name).toBe("沖縄県");
    expect(prefectureOf("", "博多")?.name).toBe("福岡県");
    expect(prefectureOf("", "宮島")?.name).toBe("広島県");
  });

  it("東京都の中の「京都」を京都にしない", () => {
    expect(prefectureOf("", "東京都")?.name).toBe("東京都");
    expect(prefectureOf("", "東京都 浅草")?.name).toBe("東京都");
  });

  it("複数書いてあれば、先に書いてある方", () => {
    expect(prefectureOf("", "大阪・京都")?.name).toBe("大阪府");
    expect(prefectureOf("", "京都・大阪")?.name).toBe("京都府");
  });

  it("行き先が無ければ旅行の名前から。どちらにも無ければ null", () => {
    expect(prefectureOf("秋の京都", "")?.name).toBe("京都府");
    expect(prefectureOf("ハワイ", "ホノルル")).toBeNull();
    expect(prefectureOf("", "")).toBeNull();
  });

  it("行き先が分かればそちらを優先する(名前が別の土地でも)", () => {
    expect(prefectureOf("京都の友だちと", "沖縄")?.name).toBe("沖縄県");
  });
});
