import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { homeBackground, pageBackground, type PageBackground } from "./pageBackground";

describe("pageBackground", () => {
  it("ホームは時間帯で朝・昼・夜を出し分ける(あいさつと同じ区切り)", () => {
    expect(homeBackground(3)).toBe("home-night");
    expect(homeBackground(4)).toBe("home-morning");
    expect(homeBackground(10)).toBe("home-morning");
    expect(homeBackground(11)).toBe("home-day");
    expect(homeBackground(17)).toBe("home-day");
    expect(homeBackground(18)).toBe("home-night");
    expect(pageBackground("/", 9)).toBe("home-morning");
  });

  it("機能の画面は、その下の画面も同じ写真", () => {
    expect(pageBackground("/schedule", 12)).toBe("schedule");
    expect(pageBackground("/records/expense", 12)).toBe("money");
    expect(pageBackground("/records/notes/abc", 12)).toBe("notes");
    expect(pageBackground("/trips/demo-trip-1", 12)).toBe("trips");
    expect(pageBackground("/gmail/mail/1", 12)).toBe("gmail");
    expect(pageBackground("/review", 12)).toBe("review");
  });

  it("名前が前方だけ似ている画面は取り違えない・どれでもない画面は other", () => {
    expect(pageBackground("/reviewer", 12)).toBe("other");
    expect(pageBackground("/settings", 12)).toBe("other");
    expect(pageBackground("/account", 12)).toBe("other");
  });

  it("どの写真もスマホ用と PC 用のファイルがある", () => {
    const all: PageBackground[] = ["home-morning", "home-day", "home-night", "schedule", "money", "notes", "review", "gmail", "trips", "other"];
    for (const name of all) {
      for (const size of ["m", "pc"]) {
        expect(existsSync(resolve(__dirname, `../../public/page-bg/${name}-${size}.webp`)), `${name}-${size}`).toBe(true);
      }
    }
  });
});
