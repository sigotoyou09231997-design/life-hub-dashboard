import { describe, expect, it } from "vitest";
import { PREFECTURE_PHOTOS, SPOT_PHOTOS, prefecturePhotoFor, prefecturePhotoUrl } from "./prefecturePhotos";
import { PREFECTURE_PLACES } from "./prefecturePlaces";

describe("prefecturePhotos", () => {
  it("47都道府県すべてに写真があり、同じ写真を使い回していない", () => {
    for (const place of PREFECTURE_PLACES) expect(PREFECTURE_PHOTOS[place.name], place.name).toBeTruthy();
    const photos = Object.values(PREFECTURE_PHOTOS).map((entry) => entry.photo);
    expect(photos).toHaveLength(47);
    expect(new Set(photos).size).toBe(47);
    for (const photo of photos) expect(photo).toMatch(/^photo-\d+-[0-9a-f]{12}$/);
  });

  it("行き先から写真の URL と撮影者が決まる", () => {
    const cover = prefecturePhotoFor("秋の京都", "京都");
    expect(cover?.prefecture).toBe("京都府");
    expect(cover?.url).toBe(prefecturePhotoUrl(PREFECTURE_PHOTOS["京都府"].photo));
    expect(cover?.url.startsWith("https://images.unsplash.com/photo-")).toBe(true);
    expect(cover?.attribution).toMatch(/ \/ Unsplash$/);
  });

  it("都道府県が分からない行き先では写真を出さない", () => {
    expect(prefecturePhotoFor("ハワイ", "ホノルル")).toBeNull();
  });

  it("島の名前があれば、県の写真よりその島の写真(「四国・小豆島」に直島の南瓜を出さない)", () => {
    const shodo = SPOT_PHOTOS.find((spot) => spot.word === "小豆島")!;
    expect(prefecturePhotoFor("四国・小豆島旅行", "四国・小豆島")?.url).toBe(prefecturePhotoUrl(shodo.photo));
    expect(prefecturePhotoFor("四国・小豆島旅行", "四国・小豆島")?.prefecture).toBe("香川県");
    expect(prefecturePhotoFor("", "高松")?.url).toBe(prefecturePhotoUrl(PREFECTURE_PHOTOS["香川県"].photo));
  });

  it("名所の写真は県の写真と重ならない", () => {
    const prefPhotos = new Set(Object.values(PREFECTURE_PHOTOS).map((entry) => entry.photo));
    for (const spot of SPOT_PHOTOS) expect(prefPhotos.has(spot.photo), spot.word).toBe(false);
  });
});
