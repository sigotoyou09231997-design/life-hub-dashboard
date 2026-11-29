/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Button } from "./Button";
import { DotMatrix } from "./DotMatrix";

afterEach(cleanup);

describe("ボタンの中の小さな札(chip)", () => {
  it("札を見せても、ボタンの名前(読み上げ)は文字だけのまま", () => {
    render(<Button chip="¥1,280">記録する</Button>);
    const button = screen.getByRole("button", { name: "記録する" });
    const chip = button.querySelector(".app-button__chip");
    expect(chip?.textContent).toBe("¥1,280");
    expect(chip?.getAttribute("aria-hidden")).toBe("true");
  });

  it("札が null の時は何も足さない(金額が未入力の間)", () => {
    render(<Button chip={null}>記録する</Button>);
    expect(screen.getByRole("button").querySelector(".app-button__chip")).toBeNull();
  });
});

describe("点描の絵(DotMatrix)", () => {
  it("飾りなので読み上げず、形の点と地の点の両方を描く", () => {
    const { container } = render(<DotMatrix />);
    const svg = container.querySelector("svg.dot-matrix");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    const on = container.querySelectorAll(".dot-matrix__on").length;
    const off = container.querySelectorAll(".dot-matrix__off").length;
    expect(on).toBeGreaterThan(20);
    expect(on + off).toBe(17 * 17);
  });

  it("屋根は左右対称(頂点の列を軸に、左右の点が同じ並び)", () => {
    const { container } = render(<DotMatrix />);
    const on = new Set(
      Array.from(container.querySelectorAll(".dot-matrix__on")).map((dot) => `${dot.getAttribute("cx")},${dot.getAttribute("cy")}`),
    );
    // 屋根の行(上から 1〜7 行目)だけを比べる。時計の針は右へ伸びるので左右対称ではない。
    for (const key of on) {
      const [cx, cy] = key.split(",").map(Number);
      if (cy > 7 * 6) continue;
      expect(on.has(`${2 * 51 - cx},${cy}`)).toBe(true);
    }
  });
});
