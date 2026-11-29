// 見た目が変わっていないかを、画素で見比べる道具(2026-11-29)。CSS の整理のように「見た目は1画素も変えない」
// 作業の前に基準を撮り、作業のたびに撮り直して比べる。
//
//   node scripts/visual-diff.mjs capture <出力フォルダ> [--only <名前の一部>] [--port 5176] [--reduced-motion]
//   node scripts/visual-diff.mjs compare <基準フォルダ> <比べるフォルダ> [--tolerance 24] [--diff <差分画像のフォルダ>]
//   node scripts/visual-diff.mjs check <基準フォルダ> [--only …]   … 撮って、すぐ基準と比べる(差があれば終了コード 1)
//
// 撮るのは /demo(見本のデータ)の主な画面とタブを PC 幅(1440)とスマホ幅(390)で。開く画面の一覧と、毎回同じ絵に
// するための手順(時計・乱数・通信・アニメーションを止める)は scripts/visualStates.mjs にまとめてある。
// --reduced-motion を付けると「視差効果を減らす」の端末として撮る(prefers-reduced-motion の CSS も比べられる)。
// 乗せた時・選んだ時の見た目や、画素に出ない違いは scripts/style-diff.mjs(計算後のスタイル)で比べる。
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { closeState, ensureServer, newStableContext, openDemo, openState, screensFor, VIEWS } from "./visualStates.mjs";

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
/** 「視差効果を減らす」の端末として撮る(prefers-reduced-motion: reduce の CSS も比べるため)。 */
const REDUCED_MOTION = args.includes("--reduced-motion");

async function shootView(browser, viewName, viewport, outDir) {
  const context = await newStableContext(browser, { base: BASE, viewName, viewport, now: FIXED_NOW, reducedMotion: REDUCED_MOTION });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openDemo(page, BASE);

  for (const [label, path, extra = {}] of screensFor(viewName, ONLY)) {
    await openState(page, BASE, path, extra);
    // PC は本文が画面の中の入れ物でスクロールするので、全体を1枚に撮っても1画面ぶんしか写らない。
    // 縦にスクロールする物が無くなるまで、画面の高さを伸ばしてから撮る(上限 16000)。
    for (let i = 0; i < 5; i++) {
      const extraHeight = await page.evaluate(() => {
        let most = document.documentElement.scrollHeight - window.innerHeight;
        for (const el of document.querySelectorAll("body *")) {
          const oy = getComputedStyle(el).overflowY;
          if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) most = Math.max(most, el.scrollHeight - el.clientHeight);
        }
        return most;
      });
      if (extraHeight <= 0) break;
      const current = page.viewportSize();
      const height = Math.min(16000, current.height + extraHeight);
      if (height === current.height) break;
      await page.setViewportSize({ width: viewport.width, height });
      await page.waitForTimeout(300);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(outDir, `${label}__${viewName}.png`), animations: "disabled", caret: "hide" });
    await page.setViewportSize(viewport);
    await closeState(page, extra);
    process.stdout.write(".");
  }
  await context.close();
  return errors;
}

async function capture(outDir) {
  mkdirSync(outDir, { recursive: true });
  if (!ONLY) for (const f of readdirSync(outDir)) if (f.endsWith(".png")) rmSync(join(outDir, f));
  const server = await ensureServer(PORT);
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
