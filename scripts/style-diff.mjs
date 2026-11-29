// CSS を組み替えても、どの要素の計算後のスタイルも変わっていないかを確かめる道具(2026-11-30)。
// scripts/visual-diff.mjs(画素)と同じ /demo の画面を開き、画面に出ている全部の要素(と ::before / ::after /
// ::placeholder)の getComputedStyle を記録して、組み替えの前と後で1つずつ比べる。画素では写らない所も見る:
//   - 乗せた時(:hover)・押している時(:active)・キーボードで選んだ時(:focus / :focus-visible / :focus-within)。
//     押せる物それぞれについて、Chrome の開発者ツールの「状態を固定する」(CSS.forcePseudoState)で、
//     その物と先祖をその状態にし、近くの要素(自分の中身・先祖3代ぶんの中身)を記録する。
//   - 動きの長さ(animation-* / transition-*)。比べる時は動きを 0 秒にしているので、それとは別に1回、
//     動きを止めずに動きの指定だけを記録する。
//   - 「視差効果を減らす」(--reduced-motion を付けて別に記録する)。
//
//   node scripts/style-diff.mjs capture <出力フォルダ> [--port 5176] [--only <名前の一部>] [--no-states] [--reduced-motion]
//   node scripts/style-diff.mjs compare <前のフォルダ> <後のフォルダ> [--max 40]
//
// カスタムプロパティ(--*)は比べない(名前を付け替えても、効いている値が同じなら見た目は同じなので)。
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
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
const FIXED_NOW = new Date(opt("now", "2026-11-30T10:00:00+09:00"));
const WITH_STATES = !args.includes("--no-states");
const REDUCED_MOTION = args.includes("--reduced-motion");
const MAX_SHOWN = Number(opt("max", 40));

/** 押せる物(状態を固定して見る物)。 */
const INTERACTIVE =
  'a[href], button, input, select, textarea, summary, label, [tabindex]:not([tabindex="-1"]), [role="button"], [role="tab"], [role="switch"], [role="option"], [role="menuitem"], .card-interactive, .is-pressable';

/** ページの中で動かす: 要素ごとの計算後のスタイルを、重複をまとめた表と、要素ごとの番号で返す。 */
function pageSnapshot({ only, motionOnly }) {
  // 同じスタイルの文字は、同じページの中では1回だけ返す(状態ごとに全部を返すと、1画面で数百MBになった)。
  const table = (window.__styleDiffTable ||= new Map());
  const fresh = [];
  const intern = (text) => {
    let id = table.get(text);
    if (id === undefined) {
      id = table.size;
      table.set(text, id);
      fresh.push(text);
    }
    return id;
  };
  const MOTION = /^(animation|transition)/;
  const sig = (el, pseudo) => {
    const cs = getComputedStyle(el, pseudo);
    if (pseudo === "::before" || pseudo === "::after") {
      const content = cs.getPropertyValue("content");
      if (content === "none" || content === "normal") return -1;
    }
    let out = "";
    for (let i = 0; i < cs.length; i++) {
      const prop = cs[i];
      if (prop.startsWith("--")) continue;
      if (motionOnly ? !MOTION.test(prop) : false) continue;
      out += `${prop}:${cs.getPropertyValue(prop)};`;
    }
    return intern(out);
  };
  const all = [document.documentElement, document.body, ...document.body.querySelectorAll("*")];
  const wanted = only ? new Set(only) : null;
  const rows = [];
  all.forEach((el, index) => {
    if (wanted && !wanted.has(index)) return;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "link" || tag === "meta" || tag === "noscript") return;
    const row = [index, tag, sig(el, null), sig(el, "::before"), sig(el, "::after")];
    if (tag === "input" || tag === "textarea") row.push(sig(el, "::placeholder"));
    rows.push(row);
  });
  return { rows, fresh, base: table.size - fresh.length };
}

/** 状態を固定する物の一覧(番号)と、その物を変えたら見る範囲(自分の中身＋先祖3代の中身＋先祖)。 */
function interactiveTargets(selector) {
  const all = [document.documentElement, document.body, ...document.body.querySelectorAll("*")];
  const indexOf = new Map(all.map((el, i) => [el, i]));
  const out = [];
  for (const el of document.body.querySelectorAll(selector)) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const ancestors = [];
    for (let p = el.parentElement; p; p = p.parentElement) ancestors.push(indexOf.get(p));
    let scopeRoot = el;
    for (let i = 0; i < 3 && scopeRoot.parentElement && scopeRoot.parentElement !== document.body; i++) scopeRoot = scopeRoot.parentElement;
    const scope = new Set([indexOf.get(scopeRoot), ...[...scopeRoot.querySelectorAll("*")].map((n) => indexOf.get(n)), ...ancestors]);
    out.push({ index: indexOf.get(el), ancestors, scope: [...scope] });
  }
  return out;
}

async function captureView(browser, viewName, viewport, outDir) {
  const results = {};
  // 1回目: 動きを 0 秒にして、全部のスタイルと状態ごとのスタイル。
  const context = await newStableContext(browser, { base: BASE, viewName, viewport, now: FIXED_NOW, reducedMotion: REDUCED_MOTION });
  const page = await context.newPage();
  await openDemo(page, BASE);
  const cdp = await context.newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  for (const [label, path, extra = {}] of screensFor(viewName, ONLY)) {
    await openState(page, BASE, path, extra);
    const table = [];
    const take = (snap) => {
      if (snap.base !== table.length) throw new Error(`スタイルの表がずれました(${snap.base} / ${table.length})`);
      table.push(...snap.fresh);
      return { rows: snap.rows };
    };
    const entry = { table, snap: take(await page.evaluate(pageSnapshot, { only: null, motionOnly: false })), states: [] };
    if (WITH_STATES) {
      const targets = await page.evaluate(interactiveTargets, INTERACTIVE);
      const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
      // DOM.querySelectorAll('*') は文書の順。ページの中の番号(html, body, body の中の全部)にそろえる。
      const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "html, body, body *" });
      // スマホ幅は :hover が効かない(tailwind の hoverOnlyWhenSupported と @media (hover: hover))ので、触った時の状態だけ。
      const kinds = viewName === "pc" ? ["hover", "focus", "active"] : ["focus", "active"];
      for (const target of targets) {
        for (const kind of kinds) {
          const forced = [];
          const force = async (index, classes) => {
            await cdp.send("CSS.forcePseudoState", { nodeId: nodeIds[index], forcedPseudoClasses: classes });
            forced.push(index);
          };
          if (kind === "hover") {
            await force(target.index, ["hover"]);
            for (const a of target.ancestors) await force(a, ["hover"]);
          } else if (kind === "active") {
            await force(target.index, ["active", "hover"].filter((c) => viewName === "pc" || c === "active"));
            for (const a of target.ancestors) await force(a, viewName === "pc" ? ["active", "hover"] : ["active"]);
          } else {
            await force(target.index, ["focus", "focus-visible", "focus-within"]);
            for (const a of target.ancestors) await force(a, ["focus-within"]);
          }
          const scoped = take(await page.evaluate(pageSnapshot, { only: target.scope, motionOnly: false }));
          for (const index of forced) await cdp.send("CSS.forcePseudoState", { nodeId: nodeIds[index], forcedPseudoClasses: [] });
          entry.states.push({ target: target.index, kind, snap: scoped });
        }
      }
    }
    results[label] = entry;
    await closeState(page, extra);
    process.stdout.write(".");
  }
  await context.close();

  // 2回目: 動きを止めずに開き、動きの指定(animation-* / transition-*)だけを記録する。
  const motionContext = await newStableContext(browser, { base: BASE, viewName, viewport, now: FIXED_NOW, freeze: false, reducedMotion: REDUCED_MOTION });
  const motionPage = await motionContext.newPage();
  await openDemo(motionPage, BASE);
  for (const [label, path, extra = {}] of screensFor(viewName, ONLY)) {
    await openState(motionPage, BASE, path, extra);
    const motion = await motionPage.evaluate(pageSnapshot, { only: null, motionOnly: true });
    results[label].motionTable = motion.fresh;
    results[label].motion = { rows: motion.rows };
    await closeState(motionPage, extra);
    process.stdout.write("~");
  }
  await motionContext.close();

  for (const [label, entry] of Object.entries(results)) {
    writeFileSync(join(outDir, `${label}__${viewName}.json`), JSON.stringify(entry));
  }
}

async function capture(outDir) {
  mkdirSync(outDir, { recursive: true });
  const server = await ensureServer(PORT);
  const browser = await chromium.launch();
  try {
    await Promise.all(VIEWS.map(([name, vp]) => captureView(browser, name, vp, outDir)));
    console.log(`\n記録しました: ${outDir}`);
  } finally {
    await browser.close();
    server?.kill();
  }
}

/** 1つの記録(rows と table)を、要素の番号 → [本体, ::before, ::after, ::placeholder] の文字に戻す。 */
// 開発サーバーの番号(http://localhost:5177 など)は比べない(前と後を別々のサーバーで記録するため)。
const stripOrigin = (text) => text.replace(/http:\/\/localhost:\d+/g, "");

function expand(snap, table) {
  const map = new Map();
  for (const [index, tag, ...ids] of snap.rows) map.set(index, { tag, styles: ids.map((id) => (id < 0 ? "" : stripOrigin(table[id]))) });
  return map;
}

function diffProps(a, b) {
  const parse = (text) => new Map(text.split(";").filter(Boolean).map((kv) => [kv.slice(0, kv.indexOf(":")), kv.slice(kv.indexOf(":") + 1)]));
  const pa = parse(a);
  const pb = parse(b);
  const out = [];
  for (const key of new Set([...pa.keys(), ...pb.keys()])) if (pa.get(key) !== pb.get(key)) out.push(`${key}: ${pa.get(key) ?? "(なし)"} → ${pb.get(key) ?? "(なし)"}`);
  return out;
}

const PSEUDO = ["", "::before", "::after", "::placeholder"];

function compareSnaps(where, a, ta, b, tb, report) {
  const ea = expand(a, ta);
  const eb = expand(b, tb);
  let n = 0;
  for (const [index, left] of ea) {
    const right = eb.get(index);
    if (!right || right.tag !== left.tag) {
      report.push(`${where}: 要素 #${index} <${left.tag}> の並びが違います(DOM が変わった?)`);
      n++;
      continue;
    }
    left.styles.forEach((style, k) => {
      if (style === right.styles[k]) return;
      n++;
      report.push(`${where}: #${index} <${left.tag}>${PSEUDO[k]}  ${diffProps(style, right.styles[k] ?? "").slice(0, 6).join(" / ")}`);
    });
  }
  return n;
}

function compare(dirA, dirB) {
  const files = readdirSync(dirA).filter((f) => f.endsWith(".json") && (!ONLY || f.includes(ONLY))).sort();
  let total = 0;
  const report = [];
  for (const file of files) {
    if (!existsSync(join(dirB, file))) {
      report.push(`${file}: 後の記録にありません`);
      total++;
      continue;
    }
    const a = JSON.parse(readFileSync(join(dirA, file), "utf8"));
    const b = JSON.parse(readFileSync(join(dirB, file), "utf8"));
    const name = file.replace(/\.json$/, "");
    let n = compareSnaps(name, a.snap, a.table, b.snap, b.table, report);
    n += compareSnaps(`${name} [動き]`, a.motion, a.motionTable, b.motion, b.motionTable, report);
    const statesB = new Map(b.states.map((s) => [`${s.target}:${s.kind}`, s]));
    for (const s of a.states) {
      const other = statesB.get(`${s.target}:${s.kind}`);
      if (!other) {
        report.push(`${name} [${s.kind} #${s.target}]: 後の記録にありません`);
        n++;
        continue;
      }
      n += compareSnaps(`${name} [${s.kind} #${s.target}]`, s.snap, a.table, other.snap, b.table, report);
    }
    console.log(`${n ? "✗" : "✓"} ${name}${n ? `: ${n} か所` : ""}(状態 ${a.states.length})`);
    total += n;
  }
  if (report.length) {
    console.log(`\n違い(先頭 ${Math.min(MAX_SHOWN, report.length)} / ${report.length}):`);
    for (const line of report.slice(0, MAX_SHOWN)) console.log("  " + line);
  }
  console.log(total ? `\n違う所: ${total}` : `\nすべて同じです(${files.length} 画面)`);
  return total;
}

if (mode === "capture") {
  await capture(args[1] ?? "/tmp/style-diff/current");
} else if (mode === "compare") {
  process.exitCode = compare(args[1], args[2]) ? 1 : 0;
} else {
  console.log("使い方: node scripts/style-diff.mjs capture <dir> | compare <前> <後>");
  process.exitCode = 2;
}
