/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Button } from "./Button";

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
