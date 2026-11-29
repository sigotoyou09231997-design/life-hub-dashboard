import { describe, expect, it } from "vitest";
import { getDraftSenderName, loadLocalDraftSenderName, normalizeDraftSenderName } from "./draftSenderName";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("返信の名乗り(2026-11-29、コードから本名を外して設定へ)", () => {
  it("1行・20文字までにそろえる", () => {
    expect(normalizeDraftSenderName("  山田\n ")).toBe("山田");
    expect(normalizeDraftSenderName("あ".repeat(25))).toHaveLength(20);
    expect(normalizeDraftSenderName(null)).toBe("");
  });

  it("まだ決めていない(null)と、名乗らないと決めた(空)を区別する", () => {
    expect(loadLocalDraftSenderName(memoryStorage())).toBeNull();
    expect(loadLocalDraftSenderName(memoryStorage({ "lifeHubDraftSenderName:v1": "" }))).toBe("");
  });

  it("端末の写しがあれば、通信せずにそれを使う", async () => {
    await expect(getDraftSenderName(memoryStorage({ "lifeHubDraftSenderName:v1": "山田" }))).resolves.toBe("山田");
  });

  it("どこにも無ければ空(名乗りの行を付けない)", async () => {
    await expect(getDraftSenderName(memoryStorage())).resolves.toBe("");
  });
});
