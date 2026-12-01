import { describe, expect, it } from "vitest";
import { SHEET_OVERPULL_PX, sheetDragOffset, shouldCloseSheet } from "./sheetDrag";

describe("シートを下へ払って閉じる", () => {
  it("下へはそのまま動き、上へは少しだけ(ゴムの抵抗)", () => {
    expect(sheetDragOffset(120)).toBe(120);
    expect(sheetDragOffset(0)).toBe(0);
    const up = sheetDragOffset(-400);
    expect(up).toBeLessThan(0);
    expect(up).toBeGreaterThan(-SHEET_OVERPULL_PX);
  });

  it("ゆっくり下げた時は、高さの 1/4 を超えたら閉じる", () => {
    expect(shouldCloseSheet(150, 1000, 600)).toBe(true);
    expect(shouldCloseSheet(140, 1000, 600)).toBe(false);
  });

  it("速く払ったら、短い距離でも閉じる", () => {
    expect(shouldCloseSheet(60, 100, 600)).toBe(true);
  });

  it("速くても数 px の揺れや、上へ引いた時は閉じない", () => {
    expect(shouldCloseSheet(10, 5, 600)).toBe(false);
    expect(shouldCloseSheet(-50, 50, 600)).toBe(false);
  });
});
