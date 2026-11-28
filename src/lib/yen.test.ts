import { describe, expect, it } from "vitest";
import { formatYen, formatYenDigits, yenSign } from "./yen";

describe("formatYen", () => {
  it("プラスはそのまま、桁区切りあり", () => {
    expect(formatYen(1280)).toBe("¥1,280");
    expect(formatYen(0)).toBe("¥0");
  });
  it("マイナスは ¥ の前に U+2212 を置く(「¥-」にしない)", () => {
    expect(formatYen(-2309749)).toBe("−¥2,309,749");
    expect(formatYen(-2309749)).not.toContain("¥-");
  });
  it("端数は丸め、-0 は ¥0", () => {
    expect(formatYen(1234.6)).toBe("¥1,235");
    expect(formatYen(-0.4)).toBe("¥0");
  });
  it("大きな金額の数字部分と印", () => {
    expect(formatYenDigits(-88836)).toBe("88,836");
    expect(yenSign(-88836)).toBe("−");
    expect(yenSign(88836)).toBe("");
  });
});
