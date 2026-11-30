import { describe, expect, it } from "vitest";
import { PREFECTURE_PHOTOS, prefecturePhotoFor, prefecturePhotoUrl } from "./prefecturePhotos";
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
});
