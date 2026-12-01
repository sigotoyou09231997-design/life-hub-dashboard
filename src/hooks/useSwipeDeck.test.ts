import { describe, expect, it } from "vitest";
import { nearestToCenter } from "./useSwipeDeck";

describe("横に送るカードの、いま選んでいるもの", () => {
  it("列の真ん中に一番近いカード", () => {
    expect(nearestToCenter(200, [{ index: 0, center: 40 }, { index: 1, center: 190 }, { index: 2, center: 360 }])).toBe(1);
  });

  it("何枚も見えていても、真ん中に近い1枚に決まる(揺れない)", () => {
    expect(nearestToCenter(700, [{ index: 0, center: 300 }, { index: 1, center: 640 }, { index: 2, center: 980 }])).toBe(1);
  });

  it("カードが無ければ選ばない", () => {
    expect(nearestToCenter(200, [])).toBeNull();
  });
});
