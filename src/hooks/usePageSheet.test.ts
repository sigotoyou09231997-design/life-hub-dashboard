import { describe, expect, it } from "vitest";
import { sheetTopOf } from "./usePageSheet";

describe("写真の上の白いシートの始まり", () => {
  it("見出しの下端から始まる(入れ物の上端からの距離)", () => {
    expect(sheetTopOf({ top: 60 }, { bottom: 220 })).toBe(160);
  });

  it("見出しが無い画面は一番上から", () => {
    expect(sheetTopOf({ top: 60 }, null)).toBe(0);
  });

  it("入れ物より上に見出しがある(動きの途中など)時も、負にはしない", () => {
    expect(sheetTopOf({ top: 300 }, { bottom: 200 })).toBe(0);
  });
});
