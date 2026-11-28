import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn(クラス名をまとめる)", () => {
  it("条件付きのクラスを並べる", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
  });
  it("打ち消し合う Tailwind のクラスは後ろを残す", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});
