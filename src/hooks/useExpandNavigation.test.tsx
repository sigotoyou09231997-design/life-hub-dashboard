/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { expandTarget } from "./useExpandNavigation";

function click(target: Element, init: MouseEventInit = {}) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, "target", { value: target });
  return event;
}

function card(html: string) {
  document.body.innerHTML = html;
  return document.body;
}

describe("expandTarget", () => {
  it("ホームのお金のカードを押したら、その移り先を返す", () => {
    const body = card('<a class="hm-money__main" data-expand href="/records/expense"><span id="inner">¥1,000</span></a>');
    const found = expandTarget(click(body.querySelector("#inner")!), "/");
    expect(found?.to).toBe("/records/expense");
    expect(found?.card.className).toBe("hm-money__main");
  });

  it("カードの中のボタン(削除など)では広げない", () => {
    const body = card('<a class="trip-slide" href="/trips/a"><button id="del">削除</button></a>');
    expect(expandTarget(click(body.querySelector("#del")!), "/trips")).toBeNull();
  });

  it("修飾キー付き・新しいタブ・外のサイト・同じ画面では広げない", () => {
    const body = card(
      '<a class="hm-money__main" data-expand id="a" href="/records/expense"></a><a class="hm-trip" data-expand id="b" href="/trips" target="_blank"></a>' +
        '<a data-expand id="c" href="https://example.com/x"></a><a class="trip-slide" id="d" href="/trips/a"></a>',
    );
    expect(expandTarget(click(body.querySelector("#a")!, { metaKey: true }), "/")).toBeNull();
    expect(expandTarget(click(body.querySelector("#b")!), "/")).toBeNull();
    expect(expandTarget(click(body.querySelector("#c")!), "/")).toBeNull();
    expect(expandTarget(click(body.querySelector("#d")!), "/trips/a")).toBeNull();
  });

  it("対象でないリンク(ふつうの文字のリンク)では広げない", () => {
    const body = card('<a class="warm-card__go" id="x" href="/trips">すべて見る</a>');
    expect(expandTarget(click(body.querySelector("#x")!), "/")).toBeNull();
  });
});
