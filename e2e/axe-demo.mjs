// /demo の主な画面を、PC 幅(1440)とスマホ幅(390)で axe-core にかける(2026-11-30)。違反が1件でもあれば失敗する。
//
//   npm run test:a11y                       … 本番用のビルド(dist/)を vite preview で開いて調べる(先に npm run build)
//   node e2e/axe-demo.mjs --base http://localhost:5173   … 動いている開発サーバーを調べる
//
// 調べるのは WCAG 2.0/2.1/2.2 の A・AA の決まりと、axe のおすすめ(best-practice)。
// 地図の埋め込み(Google マップの iframe)の中は外の作り物なので調べない(iframe 自体の題名などは調べる)。
// 外への通信は文字(Google Fonts)だけ通す(天気・地図・写真の読み込みで結果が揺れないように)。
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const PORT = Number(opt("port", 4173));
let BASE = opt("base", "");

const SCREENS = [
  ["ホーム", "/"],
  ["予定・タスク(今日)", "/schedule"],
  ["予定・タスク(カレンダー)", "/schedule?view=calendar"],
  ["お金管理(サマリー)", "/records/expense?tab=summary"],
  ["お金管理(履歴)", "/records/expense?tab=history"],
  ["お金管理(固定費)", "/records/expense?tab=fixed"],
  ["お金管理(サブスク)", "/records/expense?tab=subs"],
  ["メモ・リスト", "/records/notes"],
  ["Gmail", "/gmail"],
  ["旅行", "/trips"],
  ["旅行の詳細(日程)", "/trips/demo-trip-1"],
  ["旅行の詳細(ルート)", "/trips/demo-trip-1?tab=route"],
  ["旅行の詳細(費用)", "/trips/demo-trip-1?tab=expense"],
  ["ふりかえり", "/review"],
  ["設定", "/settings"],
  ["アカウント", "/account"],
  // 入力のシートを開いた状態(2026-12-17 に足した。日付のボタンの読み上げ名が、見えている字を含んでいないのを
  // 見落としていた。一覧の画面だけでは、シートの中の部品は調べられない)。
  ["予定を追加", "/schedule?new=event"],
  ["タスクを追加", "/schedule?new=task"],
  ["収支を追加", "/records/expense?new=expense"],
  ["メモを書く", "/records/notes?new=note"],
];

const VIEWS = [
  ["PC", { width: 1440, height: 900 }],
  ["スマホ", { width: 390, height: 844 }],
];

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

async function isUp(url) {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

async function startPreview() {
  BASE = `http://localhost:${PORT}`;
  if (await isUp(BASE)) return null;
  const child = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    if (await isUp(BASE)) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`vite preview が ${PORT} 番で立ち上がりませんでした(先に npm run build)`);
}

async function main() {
  const server = BASE ? null : await startPreview();
  const browser = await chromium.launch();
  const failures = [];
  let checked = 0;
  try {
    for (const [viewName, viewport] of VIEWS) {
      const phone = viewName === "スマホ";
      const context = await browser.newContext({ viewport, locale: "ja-JP", timezoneId: "Asia/Tokyo", isMobile: phone, hasTouch: phone, serviceWorkers: "block" });
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === BASE) {
          if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
          return route.continue();
        }
        if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      await page.goto(`${BASE}/demo`, { waitUntil: "networkidle" });
      await page.waitForSelector(".demo-banner", { timeout: 20000 });
      for (const [label, path] of SCREENS) {
        await page.goto(BASE + path, { waitUntil: "networkidle" });
        // 出てくる動き(数え上げ・ふわっと出る)が終わってから調べる。透けている途中の色で、文字の濃さを測らないように。
        await page.evaluate(() => document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-revealed")));
        await page.waitForTimeout(1800);
        const result = await new AxeBuilder({ page }).withTags(TAGS).options({ iframes: false }).analyze();
        checked++;
        if (result.violations.length === 0) {
          console.log(`✓ ${viewName} ${label}`);
          continue;
        }
        console.log(`✗ ${viewName} ${label}: ${result.violations.length} 種類の違反`);
        for (const v of result.violations) {
          console.log(`    [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} か所)`);
          for (const node of v.nodes.slice(0, 5)) console.log(`        ${node.target.join(" ")}  ${node.failureSummary?.split("\n")[1]?.trim() ?? ""}`);
        }
        failures.push(`${viewName} ${label}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server?.kill();
  }
  console.log(failures.length ? `\n違反のある画面: ${failures.length} / ${checked}` : `\naxe の違反は 0 件です(${checked} 画面)`);
  process.exitCode = failures.length ? 1 : 0;
}

await main();
