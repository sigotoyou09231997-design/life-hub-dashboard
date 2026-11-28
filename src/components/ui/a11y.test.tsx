/** @vitest-environment jsdom */
import { cleanup, render } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "./Button";

// axe-core(見えにくさ・名前のないボタンなどを機械で見つける)で、主な部品に違反がないかを確かめる。
// jsdom では色が計算できないので、文字の濃さ(color-contrast)は対象外。色は scripts/probe.mjs --contrast で測る。
async function violations(el: HTMLElement) {
  const r = await axe.run(el, { rules: { "color-contrast": { enabled: false } } });
  return r.violations.map((v) => `${v.id}: ${v.help}`);
}

afterEach(cleanup);

describe("部品の見えにくさ・使いにくさ(axe-core)", () => {
  it("文字のあるボタンには違反がない", async () => {
    const { container } = render(<Button>保存</Button>);
    expect(await violations(container)).toEqual([]);
  });
  it("文字のないボタンは名前が無いと違反になる(axe が効いている確認)", async () => {
    const { container } = render(<button type="button" />);
    expect(await violations(container)).toContain("button-name: Buttons must have discernible text");
  });
});
