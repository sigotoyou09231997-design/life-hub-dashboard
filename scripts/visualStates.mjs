// 見た目の比べ合わせ(scripts/visual-diff.mjs の画素・scripts/style-diff.mjs の計算後のスタイル)で
// 開く画面の一覧と、毎回同じ絵になるように開く手順(2026-11-30 に visual-diff.mjs から切り出した)。
//
// 毎回同じになるように:
//   - 時計を固定する(見本の日付・「あと何日」が撮るたびに変わらないように)
//   - 乱数を毎回同じ列にする(見本の行の並びが id で決まるため)
//   - 外への通信は文字(Google Fonts)だけ通し、ほかは止める。/api/ は空の返事
//   - 開発サーバーは Supabase を空にして自分で立てる(動いていればそれを使う)
import { spawn } from "node:child_process";

export const TRIP = "/trips/demo-trip-1";

/** [名前, パス, { tab, click, press, storage, pcOnly, phoneOnly }] */
export const SCREENS = [
  ["home", "/"],
  ["schedule-today", "/schedule"],
  ["schedule-calendar", "/schedule?view=calendar"],
  ["schedule-list", "/schedule?view=list"],
  ["money-summary", "/records/expense?tab=summary"],
  ["money-history", "/records/expense?tab=history"],
  ["money-fixed", "/records/expense?tab=fixed"],
  ["money-subs", "/records/expense?tab=subs"],
  ["money-subs-calendar", "/records/expense?tab=subs", { tab: "カレンダー" }],
  ["money-subs-analysis", "/records/expense?tab=subs", { tab: "分析" }],
  ["money-salary", "/records/expense?tab=salary"],
  ["notes", "/records/notes"],
  ["gmail", "/gmail"],
  ["trips", "/trips"],
  ["trip-schedule", TRIP],
  ["trip-route", `${TRIP}?tab=route`],
  ["trip-route-time", `${TRIP}?tab=route`, { storage: ["lifehub.tripRouteView", "time"], click: "2日目" }],
  ["trip-expense", `${TRIP}?tab=expense`],
  ["trip-packing", `${TRIP}?tab=packing`],
  ["trip-diary", `${TRIP}?tab=diary`],
  ["trip-documents", `${TRIP}?tab=documents`],
  ["trip2", "/trips/demo-trip-2"],
  ["review", "/review"],
  ["settings", "/settings"],
  ...["news", "features", "data", "schedule", "trip", "money", "gmail"].map((id) => [
    `settings-${id}`,
    `/settings?section=settings-${id}`,
    { phoneOnly: true },
  ]),
  ["account", "/account"],
  ["ai-news", "/ai-news"],
  ["changelog", "/changelog"],
  // 開いた状態(シート・フォーム・メール1通・検索・通知)。フォームの見た目(forms.css など)も比べられるように。
  ["mail-open", "/gmail?mail=demo-mail-1"],
  ["form-event", "/schedule?new=event"],
  ["form-task", "/schedule?new=task"],
  ["form-expense", "/records/expense?new=expense"],
  ["form-salary", "/records/expense?new=salary"],
  ["form-note", "/records/notes?new=note"],
  ["add-chooser", "/", { click: "^追加$", pcOnly: true }],
  ["search-palette", "/", { press: "ControlOrMeta+k", pcOnly: true }],
  ["notifications", "/", { click: "^通知" }],
];

export const VIEWS = [
  ["pc", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
];

/** アニメーションと transition を 0 秒にする(終わった後の形で比べる)。 */
export const FREEZE_CSS = `*, *::before, *::after {
  animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
  transition-duration: 0s !important; transition-delay: 0s !important; caret-color: transparent !important;
}`;

export function screensFor(viewName, only = "") {
  const phone = viewName === "phone";
  return SCREENS.filter(([label, , extra = {}]) => {
    if (only && !label.includes(only)) return false;
    if (extra.phoneOnly && !phone) return false;
    if (extra.pcOnly && phone) return false;
    return true;
  });
}

export async function isUp(base) {
  try {
    return (await fetch(base + "/")).ok;
  } catch {
    return false;
  }
}

/** 開発サーバーが動いていなければ、Supabase を空にして立てる。立てた時だけ、止めるための子プロセスを返す。 */
export async function ensureServer(port, cwd = process.cwd()) {
  const base = `http://localhost:${port}`;
  if (await isUp(base)) return null;
  const child = spawn("npx", ["vite", "--port", String(port), "--strictPort"], {
    cwd,
    env: { ...process.env, VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    stdio: "ignore",
  });
  for (let i = 0; i < 90; i++) {
    if (await isUp(base)) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`開発サーバーが ${port} 番で立ち上がりませんでした`);
}

/**
 * 毎回同じ絵になる設定のブラウザの入れ物を作る。
 * freeze: アニメーションを 0 秒にする CSS を入れるか。reducedMotion: 「視差効果を減らす」の端末として開くか。
 */
export async function newStableContext(browser, { base, viewName, viewport, now, freeze = true, reducedMotion = false }) {
  const phone = viewName === "phone";
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: reducedMotion ? "reduce" : "no-preference",
  });
  await context.clock.setFixedTime(now);
  await context.addInitScript((css) => {
    // 見本の行は同じ時刻で入るので、並びが id(乱数)で決まり、撮るたびに入れ替わっていた。乱数を毎回同じ列にする。
    let seed = 20261129;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    Math.random = next;
    if (window.crypto?.randomUUID) {
      window.crypto.randomUUID = () =>
        "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
          const r = Math.floor(next() * 16);
          return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
    }
    if (!css) return;
    const add = () => {
      const style = document.createElement("style");
      style.dataset.visualDiff = "1";
      style.textContent = css;
      document.head.appendChild(style);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  }, freeze ? FREEZE_CSS : "");
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) {
      if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
      return route.continue();
    }
    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return route.continue();
    return route.abort();
  });
  return context;
}

/** /demo を開いて見本のデータを入れる(入れ物ごとに1回)。 */
export async function openDemo(page, base) {
  await page.goto(base + "/demo", { waitUntil: "networkidle" });
  await page.waitForSelector(".demo-banner", { timeout: 20000 });
  await page.waitForTimeout(1500);
}

/** 1つの画面を開いて、操作(クリック・キー・タブ)をし、下まで一度スクロールして [data-reveal] を開け、数え上げが終わるまで待つ。 */
export async function openState(page, base, path, extra = {}) {
  if (extra.storage) await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), extra.storage);
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  if (extra.click) {
    await page.getByRole("button", { name: new RegExp(extra.click) }).first().click();
    await page.waitForTimeout(500);
  }
  if (extra.press) {
    await page.keyboard.press(extra.press);
    await page.waitForTimeout(500);
  }
  if (extra.tab) {
    await page.getByRole("tab", { name: extra.tab, exact: true }).first().click();
    await page.waitForTimeout(500);
  }
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    const max = document.documentElement.scrollHeight;
    for (let y = 0; y < max; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-revealed"));
    window.scrollTo(0, 0);
    await document.fonts.ready;
  });
  // 数字の数え上げ(約1.1秒)が終わるまで待つ。
  await page.waitForTimeout(1400);
  await page.mouse.move(0, 0);
}

/** 開いた画面で、localStorage に入れた物を外す(次の画面に持ち越さない)。 */
export async function closeState(page, extra = {}) {
  if (extra.storage) await page.evaluate(([k]) => window.localStorage.removeItem(k), extra.storage);
}
