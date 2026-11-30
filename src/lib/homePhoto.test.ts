import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HOME_PHOTOS, homePhotoFor } from "./homePhoto";

describe("homePhotoFor", () => {
  it("時刻で朝・昼・夕・夜を選ぶ(境目も)", () => {
    expect(homePhotoFor(3).part).toBe("night");
    expect(homePhotoFor(4).part).toBe("morning");
    expect(homePhotoFor(10).part).toBe("morning");
    expect(homePhotoFor(11).part).toBe("day");
    expect(homePhotoFor(15).part).toBe("day");
    expect(homePhotoFor(16).part).toBe("evening");
    expect(homePhotoFor(18).part).toBe("evening");
    expect(homePhotoFor(19).part).toBe("night");
    expect(homePhotoFor(23).part).toBe("night");
  });

  it("4枚とも public/home/ に実物がある", () => {
    for (const photo of Object.values(HOME_PHOTOS)) {
      expect(existsSync(resolve(__dirname, "../../public", `.${photo.src}`)), photo.src).toBe(true);
    }
  });
});
