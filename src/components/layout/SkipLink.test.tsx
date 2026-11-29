/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SkipLink } from "./SkipLink";

describe("本文へ移動(2026-11-30)", () => {
  it("押すと本文にフォーカスが移り、URL と履歴は変わらない。離れたら本文はフォーカスを受けない形に戻る", () => {
    render(
      <>
        <SkipLink />
        <main id="main-content">本文</main>
        <button type="button">ほか</button>
      </>,
    );
    const before = window.location.href;
    const historyLength = window.history.length;
    const main = screen.getByRole("main");
    expect(main.hasAttribute("tabindex")).toBe(false);

    fireEvent.click(screen.getByRole("link", { name: "本文へ移動" }));
    expect(document.activeElement).toBe(main);
    expect(window.location.href).toBe(before);
    expect(window.history.length).toBe(historyLength);

    screen.getByRole("button", { name: "ほか" }).focus();
    expect(main.hasAttribute("tabindex")).toBe(false);
  });
});
