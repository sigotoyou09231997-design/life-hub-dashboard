// README の画面(docs/screenshots/*.webp)を、/demo から撮り直して作る(2026-11-30)。
//
//   node scripts/readme-shots.mjs                     … 手元のブランチを開発サーバーで開いて、全部作り直す
//   node scripts/readme-shots.mjs --only hero,phone-home   … 名前を指定したものだけ
//   node scripts/readme-shots.mjs --base https://life-hub-dashboard.vercel.app   … 本番の /demo から撮る
//
// 撮った画面は、そのまま貼らずに「薄い灰の台の上に置いた端末」にして書き出す(X の参考 @AmenaiSabuwala の見せ方):
//   スマホ … 黒い縁の端末に入れ、右下へ長く柔らかい影を落とす(phone-*.webp)
//   PC     … ブラウザの窓に入れ、同じ影(pc-*.webp)
//   hero   … PC の窓とスマホを重ねた1枚(hero.webp)
// 灰の台は README の見せ方だけ。アプリの背景は白のまま(本人の決め)。
//
// 前は手で撮って縮めていたので、同じ形に作り直せなかった。ここに大きさ・影・台の色を全部書いておき、何度でも同じ形に作れるようにした。
// 撮り方は /demo の見本(src/lib/demoSeed.ts)・スマホ 390×844 を2倍・PC 1440×900。
// 合成は Playwright の中の HTML と CSS(影・角丸)で行い、webp にするのもブラウザの canvas(足す道具は無い)。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs/screenshots");

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const PORT = Number(opt("port", 5177));
let BASE = opt("base", "");
const ONLY = opt("only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** 撮る画面。[README の名前, 開く場所, 開いたあとに押すタブ] */
const PHONE = [
  ["phone-home", "/"],
  ["phone-schedule", "/schedule"],
  ["phone-money", "/records/expense?tab=summary"],
  ["phone-subscriptions", "/records/expense?tab=subs"],
  ["phone-notes", "/records/notes"],
  ["phone-trip", "/trips/demo-trip-1"],
  ["phone-review", "/review"],
];
const PC = [
  ["pc-home", "/"],
  ["pc-schedule", "/schedule"],
  ["pc-money", "/records/expense?tab=summary"],
  ["pc-trip", "/trips/demo-trip-1"],
];

/** 台と影。台は薄い灰(アプリの --fill より一段濃く、白い画面の縁が見える濃さ)。影は右下へ長く、ふちほど薄く。 */
const SURFACE = "#eceeed";
const LONG_SHADOW = [
  "0 1px 2px rgba(20, 24, 26, 0.10)",
  "0 10px 24px -8px rgba(20, 24, 26, 0.16)",
  "24px 48px 72px -24px rgba(20, 24, 26, 0.20)",
  "48px 96px 120px -48px rgba(20, 24, 26, 0.16)",
].join(", ");

const wanted = (name) => ONLY.length === 0 || ONLY.includes(name);

async function isUp(url) {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

/** 開発サーバーを、ログイン無しで開ける設定(Supabase を空)で立てる。もう動いていれば、それを使う。 */
async function ensureServer() {
  BASE = `http://localhost:${PORT}`;
  if (await isUp(BASE)) return null;
  const child = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
    cwd: ROOT,
    env: { ...process.env, VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    if (await isUp(BASE)) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`開発サーバーが ${PORT} 番で立ち上がりませんでした`);
}

/** /demo に入ってから、画面ごとに開いて画面の大きさだけを撮る(PNG の Buffer)。 */
async function capture(browser, { phone, list }) {
  const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: phone ? 2 : 1,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    isMobile: phone,
    hasTouch: phone,
    serviceWorkers: "block",
  });
  // 地図の埋め込みが読み終わったかを、撮る前に確かめられるよう印を付ける。
  await context.addInitScript(() => {
    document.addEventListener("load", (e) => e.target instanceof HTMLIFrameElement && (e.target.dataset.loaded = "1"), true);
  });
  const origin = new URL(BASE).origin;
  // サーバーの関数(api/)は開発サーバーでは動かないので空の返事にする(赤いエラーの画面が重ならないように)。
  await context.route(
    (url) => url.origin === origin && url.pathname.startsWith("/api/"),
    (route) => route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  const page = await context.newPage();
  await page.goto(`${BASE}/demo`, { waitUntil: "networkidle" });
  await page.waitForSelector(".demo-banner", { timeout: 30000 });
  const shots = new Map();
  for (const [name, path] of list) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page
      .waitForFunction(() => [...document.querySelectorAll("iframe")].every((f) => f.dataset.loaded === "1"), null, { timeout: 8000 })
      .catch(() => undefined);
    // ふわっと出る面を全部出し、数字の数え上げ(約1.1秒)が終わるのを待つ。
    await page.evaluate(() => document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-revealed")));
    await page.waitForTimeout(1600);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    shots.set(name, await page.screenshot());
  }
  await context.close();
  return shots;
}

const dataUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;

/** 黒い縁のスマホ。外の角丸 = 画面の角丸 + 縁の太さ(内と外の丸みをそろえる)。 */
function phoneFrame(png, { left, top, width }) {
  const bezel = Math.round(width * 0.02);
  const screenWidth = width - bezel * 2;
  const screenHeight = Math.round((screenWidth * 844) / 390);
  const inner = Math.round(screenWidth * 0.075);
  return `<div style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${screenHeight + bezel * 2}px;
    padding:${bezel}px;box-sizing:border-box;border-radius:${inner + bezel}px;background:#1b1f21;
    box-shadow:inset 0 0 0 1.5px #3b4143, ${LONG_SHADOW};">
    <img src="${dataUrl(png)}" style="display:block;width:${screenWidth}px;height:${screenHeight}px;border-radius:${inner}px;">
  </div>`;
}

/** ブラウザの窓(上の帯に丸3つ)。 */
function browserFrame(png, { left, top, width }) {
  const bar = Math.round(width * 0.026);
  const screenHeight = Math.round((width * 900) / 1440);
  const radius = Math.round(width * 0.01);
  const dot = Math.round(bar * 0.3);
  const dots = [0, 1, 2]
    .map((i) => `<i style="width:${dot}px;height:${dot}px;border-radius:50%;background:#d4d9d7;margin-left:${i === 0 ? bar * 0.5 : dot * 0.7}px"></i>`)
    .join("");
  return `<div style="position:absolute;left:${left}px;top:${top}px;width:${width}px;overflow:hidden;border-radius:${radius}px;
    background:#ffffff;box-shadow:${LONG_SHADOW};">
    <div style="display:flex;align-items:center;height:${bar}px;background:#f6f7f7;border-bottom:1px solid #e8eceb;">${dots}</div>
    <img src="${dataUrl(png)}" style="display:block;width:${width}px;height:${screenHeight}px;">
  </div>`;
}

/** 台の上に部品を置いて撮り、webp にして書き出す。 */
async function compose(composer, name, { width, height, body }) {
  await composer.setViewportSize({ width, height });
  await composer.setContent(
    `<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;position:relative;overflow:hidden;background:${SURFACE}">${body}</body></html>`,
    { waitUntil: "load" },
  );
  await composer.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  const png = await composer.screenshot();
  const webp = await composer.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d").drawImage(img, 0, 0);
    return canvas.toDataURL("image/webp", 0.9);
  }, dataUrl(png));
  if (!webp.startsWith("data:image/webp")) throw new Error("このブラウザでは webp に書き出せませんでした");
  writeFileSync(join(OUT, `${name}.webp`), Buffer.from(webp.split(",")[1], "base64"));
  console.log(`✓ docs/screenshots/${name}.webp (${width}×${height})`);
}

async function main() {
  const server = BASE ? null : await ensureServer();
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const needPhone = PHONE.filter(([n]) => wanted(n) || (n === "phone-home" && wanted("hero")));
    const needPc = PC.filter(([n]) => wanted(n) || (n === "pc-home" && wanted("hero")));
    const phoneShots = needPhone.length ? await capture(browser, { phone: true, list: needPhone }) : new Map();
    const pcShots = needPc.length ? await capture(browser, { phone: false, list: needPc }) : new Map();

    const composer = await browser.newPage({ deviceScaleFactor: 1 });
    // スマホ: 720×1420 の台に、幅 600 の端末。影が右下へ伸びるぶん、端末は少し左上に寄せる。
    for (const [name] of PHONE) {
      if (!wanted(name)) continue;
      await compose(composer, name, { width: 720, height: 1420, body: phoneFrame(phoneShots.get(name), { left: 44, top: 60, width: 600 }) });
    }
    // PC: 1640×1150 の台に、幅 1440 の窓(画面は撮った大きさのまま)。
    for (const [name] of PC) {
      if (!wanted(name)) continue;
      await compose(composer, name, { width: 1640, height: 1150, body: browserFrame(pcShots.get(name), { left: 72, top: 64, width: 1440 }) });
    }
    // hero: PC の窓の右下にスマホを重ねる。PC の見出しの右の点描の絵が、スマホの縁から半端にのぞかない位置。
    if (wanted("hero")) {
      await compose(composer, "hero", {
        width: 1600,
        height: 1000,
        body:
          browserFrame(pcShots.get("pc-home"), { left: 56, top: 64, width: 1180 }) +
          phoneFrame(phoneShots.get("phone-home"), { left: 1116, top: 128, width: 372 }),
      });
    }
  } finally {
    await browser.close();
    server?.kill();
  }
}

await main();
