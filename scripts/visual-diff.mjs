// 見た目が変わっていないかを、画素で見比べる道具(2026-11-29)。CSS の整理のように「見た目は1画素も変えない」
// 作業の前に基準を撮り、作業のたびに撮り直して比べる。
//
//   node scripts/visual-diff.mjs capture <出力フォルダ> [--only <名前の一部>] [--port 5176]
//   node scripts/visual-diff.mjs compare <基準フォルダ> <比べるフォルダ> [--tolerance 24] [--diff <差分画像のフォルダ>]
//   node scripts/visual-diff.mjs check <基準フォルダ> [--only …]   … 撮って、すぐ基準と比べる(差があれば終了コード 1)
//
// 撮るのは /demo(見本のデータ)の主な画面とタブを PC 幅(1440)とスマホ幅(390)で。毎回同じ絵になるように:
//   - 時計を固定する(見本の日付・「あと何日」が撮るたびに変わらないように)
//   - アニメーションと transition を 0 秒にする(終わった後の形で撮る)
//   - 外への通信は文字(Google Fonts)だけ通し、ほかは止める(地図・天気・写真の読み込み待ちで絵が揺れないように)
//   - 開発サーバーは Supabase を空にして自分で立てる(動いていればそれを使う)
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const mode = args[0];
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const PORT = Number(opt("port", 5176));
const BASE = `http://localhost:${PORT}`;
const ONLY = opt("only", "");
/** 1画素の色の差(0〜255)がこれを超えたら「違う」と数える。文字のにじみの揺れは数えない程度。 */
const TOLERANCE = Number(opt("tolerance", 24));
/** 固定する時計。見本の日付はこの日を「今日」にして入る。 */
const FIXED_NOW = new Date(opt("now", "2026-11-30T10:00:00+09:00"));

const TRIP = "/trips/demo-trip-1";

/** [名前, パス, { tab, click, storage, pcOnly, phoneOnly }] */
const SCREENS = [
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

const VIEWS = [
  ["pc", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
];

const FREEZE_CSS = `*, *::before, *::after {
  animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
  transition-duration: 0s !important; transition-delay: 0s !important; caret-color: transparent !important;
}`;

async function isUp() {
  try {
    return (await fetch(BASE + "/")).ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isUp()) return null;
  const child = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
    env: { ...process.env, VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    stdio: "ignore",
  });
  for (let i = 0; i < 90; i++) {
    if (await isUp()) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`開発サーバーが ${PORT} 番で立ち上がりませんでした`);
}

async function shootView(browser, viewName, viewport, outDir) {
  const phone = viewName === "phone";
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "ja-JP", timezoneId: "Asia/Tokyo", isMobile: phone, hasTouch: phone });
  await context.clock.setFixedTime(FIXED_NOW);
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
    const add = () => {
      const style = document.createElement("style");
      style.dataset.visualDiff = "1";
      style.textContent = css;
      document.head.appendChild(style);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  }, FREEZE_CSS);
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === BASE) {
      if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
      return route.continue();
    }
    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + "/demo", { waitUntil: "networkidle" });
  await page.waitForSelector(".demo-banner", { timeout: 20000 });
  await page.waitForTimeout(1500);

  for (const [label, path, extra = {}] of SCREENS) {
    if (ONLY && !label.includes(ONLY)) continue;
    if (extra.phoneOnly && !phone) continue;
    if (extra.pcOnly && phone) continue;
    if (extra.storage) await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), extra.storage);
    await page.goto(BASE + path, { waitUntil: "networkidle" });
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
    // PC は本文が画面の中の入れ物でスクロールするので、全体を1枚に撮っても1画面ぶんしか写らない。
    // 縦にスクロールする物が無くなるまで、画面の高さを伸ばしてから撮る(上限 16000)。
    for (let i = 0; i < 5; i++) {
      const extra = await page.evaluate(() => {
        let most = document.documentElement.scrollHeight - window.innerHeight;
        for (const el of document.querySelectorAll("body *")) {
          const oy = getComputedStyle(el).overflowY;
          if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) most = Math.max(most, el.scrollHeight - el.clientHeight);
        }
        return most;
      });
      if (extra <= 0) break;
      const current = page.viewportSize();
      const height = Math.min(16000, current.height + extra);
      if (height === current.height) break;
      await page.setViewportSize({ width: viewport.width, height });
      await page.waitForTimeout(300);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(outDir, `${label}__${viewName}.png`), animations: "disabled", caret: "hide" });
    await page.setViewportSize(viewport);
    if (extra.storage) await page.evaluate(([k]) => window.localStorage.removeItem(k), extra.storage);
    process.stdout.write(".");
  }
  await context.close();
  return errors;
}

async function capture(outDir) {
  mkdirSync(outDir, { recursive: true });
  if (!ONLY) for (const f of readdirSync(outDir)) if (f.endsWith(".png")) rmSync(join(outDir, f));
  const server = await ensureServer();
  const browser = await chromium.launch();
  try {
    const results = await Promise.all(VIEWS.map(([name, vp]) => shootView(browser, name, vp, outDir)));
    const errors = [...new Set(results.flat())];
    console.log(`\n撮りました: ${outDir}`);
    if (errors.length) console.log("画面の中のエラー:\n  " + errors.join("\n  "));
  } finally {
    await browser.close();
    server?.kill();
  }
}

/** 2枚の PNG を、ブラウザの canvas で1画素ずつ比べる。 */
async function compare(baseDir, newDir) {
  const diffDir = opt("diff", "");
  if (diffDir) mkdirSync(diffDir, { recursive: true });
  const files = readdirSync(baseDir).filter((f) => f.endsWith(".png") && (!ONLY || f.includes(ONLY))).sort();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let failed = 0;
  for (const file of files) {
    const other = join(newDir, file);
    if (!existsSync(other)) {
      console.log(`✗ ${file}: 比べる側にありません`);
      failed++;
      continue;
    }
    const a = readFileSync(join(baseDir, file)).toString("base64");
    const b = readFileSync(other).toString("base64");
    const result = await page.evaluate(
      async ({ a, b, tolerance, wantDiff }) => {
        const load = (src) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = `data:image/png;base64,${src}`;
          });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        if (ia.width !== ib.width || ia.height !== ib.height) return { size: `${ia.width}x${ia.height} → ${ib.width}x${ib.height}` };
        const w = ia.width;
        const h = ia.height;
        const read = (img) => {
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0);
          return ctx.getImageData(0, 0, w, h);
        };
        const da = read(ia).data;
        const idb = read(ib);
        const db = idb.data;
        let count = 0;
        let maxDiff = 0;
        let minY = h;
        let maxY = -1;
        for (let i = 0; i < da.length; i += 4) {
          const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
          if (d > maxDiff) maxDiff = d;
          if (d > tolerance) {
            count++;
            const y = Math.floor(i / 4 / w);
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (wantDiff) {
              db[i] = 255;
              db[i + 1] = 0;
              db[i + 2] = 64;
            }
          }
        }
        let diffPng = null;
        if (wantDiff && count > 0) {
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          c.getContext("2d").putImageData(idb, 0, 0);
          diffPng = c.toDataURL("image/png").split(",")[1];
        }
        return { count, maxDiff, minY, maxY, diffPng };
      },
      { a, b, tolerance: TOLERANCE, wantDiff: Boolean(diffDir) },
    );
    if (result.size) {
      console.log(`✗ ${file}: 大きさが違います ${result.size}`);
      failed++;
    } else if (result.count > 0) {
      console.log(`✗ ${file}: ${result.count} 画素が違います(最大の差 ${result.maxDiff}、y=${result.minY}〜${result.maxY})`);
      if (result.diffPng) writeFileSync(join(diffDir, file), Buffer.from(result.diffPng, "base64"));
      failed++;
    } else {
      console.log(`✓ ${file}${result.maxDiff > 0 ? `(揺れ ${result.maxDiff} 以下)` : ""}`);
    }
  }
  await browser.close();
  console.log(failed ? `\n違う画面: ${failed} / ${files.length}` : `\nすべて同じです(${files.length} 枚)`);
  return failed;
}

if (mode === "capture") {
  await capture(args[1] ?? "/tmp/visual-diff/current");
} else if (mode === "compare") {
  process.exitCode = (await compare(args[1], args[2])) ? 1 : 0;
} else if (mode === "check") {
  const now = opt("out", "/tmp/visual-diff/check");
  await capture(now);
  process.exitCode = (await compare(args[1], now)) ? 1 : 0;
} else {
  console.log("使い方: node scripts/visual-diff.mjs capture <dir> | compare <base> <new> | check <base>");
  process.exitCode = 2;
}
