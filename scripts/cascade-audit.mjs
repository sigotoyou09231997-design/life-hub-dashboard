// CSS のカスケード(どの宣言が勝つか)を、/demo の画面ごとに計算して記録・比較する道具(2026-11-30)。
// CSS をカスケードレイヤー(@layer)へ組み替えたり !important を外したりする時に、「どの要素のどの性質でも、
// 勝つ宣言の値が変わっていない」ことを確かめるために作った。scripts/style-diff.mjs(計算後のスタイル)と違い、
// 乗せた時・押した時・選んだ時(:hover / :active / :focus / :focus-visible / :focus-within)を、
// 状態ごとに「その状態にもなりうる」として全部の要素について数える(要素ごとに状態を作らなくてよい)。
//
//   node scripts/cascade-audit.mjs snapshot <出力.json> [--port 5176] [--only <名前の一部>] [--reduced-motion]
//   node scripts/cascade-audit.mjs compare <前.json> <後.json> [--max 40]
//   node scripts/cascade-audit.mjs important <記録.json> [<記録2.json> …] [--json <出力>] [--apply]
//        … 外しても勝ち負けが変わらない !important の一覧(--apply で手元のファイルから外す)
//
// しくみ:
//   1. 開発サーバーから、src/main.tsx が読む順に CSS を取ってくる(?direct。Tailwind の出力も入る)。
//   2. postcss で規則ごとに分け、セレクタの詳細度・疑似要素・@media / @supports / @container / @layer を読む。
//   3. 画面ごとに、ブラウザの querySelectorAll で「どの規則がどの要素に当たるか」を数える。
//      :hover などの動く状態は、乗せた時・押した時・選んだ時ごとに外したセレクタでも当て、その状態の記録に入れる。
//      @container は「当たりうる」。
//   4. 宣言は、ブラウザに一度入れて個別の性質(margin → margin-top …)に分けてから、CSS の決まり
//      (!important・レイヤーの順・詳細度・書いた順・style 属性)で勝つものを決める。
//   比べるのは、要素(と疑似要素)・性質ごとの「勝った値」。どのファイルの何行目かは違っていてよい。
//
// 限り: 記録した画面(scripts/visualStates.mjs の一覧)に出てこない要素については何も言えない。
import { readFileSync, writeFileSync } from "node:fs";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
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
const REDUCED_MOTION = args.includes("--reduced-motion");
/** 動きを 0 秒にする確認用の CSS を入れない(その CSS が画面の JS の測り方を変えていないか確かめる時)。 */
const FREEZE = !args.includes("--no-freeze");
const MAX_SHOWN = Number(opt("max", 40));

/** 動く状態ごとに、外す疑似クラス。押している時(active)は乗せてもいる。 */
const MODES = {
  hover: new Set([":hover"]),
  active: new Set([":active", ":hover"]),
  focus: new Set([":focus", ":focus-visible", ":focus-within"]),
};
const LEGACY_PSEUDO_ELEMENTS = new Set([":before", ":after", ":first-line", ":first-letter"]);

/** 調べる開発サーバーの src/main.tsx が読む CSS を、読む順に(手元のファイルではなく、サーバーが配っている物から読む)。 */
async function cssFilesInOrder() {
  const res = await fetch(`${BASE}/src/main.tsx`);
  const code = await res.text();
  return [...code.matchAll(/import\s+"(\/src\/[^"?]+\.css)(?:\?[^"]*)?";/g)].map((m) => m[1]);
}

// ---------------------------------------------------------------- セレクタ

function specificityOf(selector) {
  let a = 0;
  let b = 0;
  let c = 0;
  const visit = (container) => {
    container.each((node) => {
      if (node.type === "id") a++;
      else if (node.type === "class" || node.type === "attribute") b++;
      else if (node.type === "tag") c++;
      else if (node.type === "pseudo") {
        const v = node.value.toLowerCase();
        if (v.startsWith("::") || LEGACY_PSEUDO_ELEMENTS.has(v)) {
          c++;
        } else if (v === ":where") {
          // 0
        } else if (v === ":is" || v === ":not" || v === ":has" || v === ":matches" || v === ":-webkit-any") {
          let best = [0, 0, 0];
          node.each((sel) => {
            const s = specificityOf(sel);
            if (cmpSpec(s, best) > 0) best = s;
          });
          a += best[0];
          b += best[1];
          c += best[2];
        } else if ((v === ":nth-child" || v === ":nth-last-child") && node.nodes.length) {
          b++;
        } else {
          b++;
        }
      }
    });
  };
  visit(selector);
  return [a, b, c];
}

function cmpSpec(x, y) {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** 1つのセレクタから、疑似要素・動く状態を外したもの(querySelectorAll に渡せる形)を作る。 */
function analyseSelector(sel) {
  const spec = specificityOf(sel);
  let pseudoElement = "";
  const clone = sel.clone();
  clone.walkPseudos((node) => {
    const v = node.value.toLowerCase();
    if (v.startsWith("::") || LEGACY_PSEUDO_ELEMENTS.has(v)) {
      pseudoElement = v.startsWith("::") ? v : `:${v}`;
      node.remove();
    }
  });
  const fix = (s) => {
    // 中身が空になった複合セレクタには * を入れる(「.a :hover」→「.a *」)。
    const nodes = s.nodes;
    const out = [];
    let compound = [];
    const flush = () => {
      if (!compound.length) out.push(selectorParser.universal({ value: "*" }));
      out.push(...compound);
      compound = [];
    };
    for (const n of nodes) {
      if (n.type === "combinator") {
        flush();
        out.push(n);
      } else compound.push(n);
    }
    flush();
    s.removeAll();
    for (const n of out) s.append(n);
    return s.toString().trim();
  };
  const staticSel = fix(clone.clone());
  // 動く状態は、状態ごとに分けて「その状態なら当たる」セレクタを作る(乗せた時と押した時を混ぜると、
  // 押した時の指定が乗せた時の違いを隠してしまう。2026-11-30 に実際に見落とした)。
  const dynamic = {};
  for (const [mode, names] of Object.entries(MODES)) {
    const variant = clone.clone();
    let changed = false;
    variant.each((n) => {
      if (n.type === "pseudo" && names.has(n.value.toLowerCase())) {
        n.remove();
        changed = true;
      }
    });
    if (changed) dynamic[mode] = fix(variant);
  }
  return { spec, pseudoElement, staticSel, dynamic };
}

// ---------------------------------------------------------------- 規則を集める

async function collectRules() {
  const rules = [];
  const layerOrder = []; // 登録された順のレイヤー名(入れ子は a.b)
  const registerLayer = (name) => {
    const parts = name.split(".");
    for (let i = 1; i <= parts.length; i++) {
      const n = parts.slice(0, i).join(".");
      if (!layerOrder.includes(n)) layerOrder.push(n);
    }
  };
  const files = await cssFilesInOrder();
  let order = 0;
  let anonymous = 0;
  for (const file of files) {
    const res = await fetch(`${BASE}${file}?direct`);
    if (!res.ok) throw new Error(`${file} を読めませんでした(${res.status})`);
    const root = postcss.parse(await res.text(), { from: file });
    root.walk((node) => {
      if (node.type === "atrule" && node.name === "layer") {
        const layerPath = [];
        for (let p = node.parent; p && p.type !== "root"; p = p.parent) if (p.type === "atrule" && p.name === "layer") layerPath.unshift(p.__layerName);
        if (node.nodes) {
          const own = node.params.trim() || `<anonymous-${anonymous++}>`;
          node.__layerName = [...layerPath, own].join(".");
          registerLayer(node.__layerName);
        } else {
          for (const name of node.params.split(",").map((s) => s.trim()).filter(Boolean)) registerLayer([...layerPath, name].join("."));
        }
        return;
      }
      if (node.type !== "rule") return;
      const conds = { media: [], supports: [], container: false, layer: "" };
      let inKeyframes = false;
      for (let p = node.parent; p && p.type !== "root"; p = p.parent) {
        if (p.type !== "atrule") continue;
        if (p.name === "media") conds.media.push(p.params);
        else if (p.name === "supports") conds.supports.push(p.params);
        else if (p.name === "container") conds.container = true;
        else if (p.name === "layer" && !conds.layer) conds.layer = p.__layerName;
        else if (p.name.endsWith("keyframes")) inKeyframes = true;
      }
      if (inKeyframes) return;
      const decls = [];
      node.each((d) => {
        if (d.type === "decl") decls.push({ prop: d.prop, value: d.value, important: Boolean(d.important), line: d.source?.start?.line ?? 0 });
      });
      if (!decls.length) return;
      const selectors = [];
      try {
        selectorParser((list) => {
          list.each((sel) => selectors.push(analyseSelector(sel)));
        }).processSync(node.selector);
      } catch {
        return;
      }
      rules.push({ id: rules.length, file, line: node.source?.start?.line ?? 0, order: order++, selector: node.selector, selectors, conds, decls });
    });
  }
  return { rules, layerOrder };
}

// ---------------------------------------------------------------- ブラウザの中

/** 宣言を個別の性質に分ける(margin → margin-top など)。Chrome が知らない性質は名前のまま。 */
function expandDeclarations(rules) {
  const probe = document.createElement("div").style;
  return rules.map((r) =>
    r.decls.map((d) => {
      probe.cssText = "";
      try {
        probe.setProperty(d.prop, d.value, d.important ? "important" : "");
      } catch {
        // 無効な値
      }
      if (probe.length === 0) return [[d.prop, d.value.trim()]];
      const out = [];
      // var() を含む一括指定(border: 1px solid var(--line) など)は、個別の性質の値が空("")で返る。
      // 空のままだと別々の一括指定が「同じ値」に見えるので、元の宣言の文字を値の代わりにする。
      for (let i = 0; i < probe.length; i++) out.push([probe[i], probe.getPropertyValue(probe[i]) || `${d.prop}: ${d.value.trim()}`]);
      return out;
    }),
  );
}

/** 画面の中で、規則ごとに当たる要素を数える。要素ごとに [規則id, 詳細度a, b, c, 疑似要素] の並びと style 属性。 */
function matchPage(rules) {
  const all = [document.documentElement, document.body, ...document.body.querySelectorAll("*")];
  const indexOf = new Map(all.map((el, i) => [el, i]));
  const condCache = new Map();
  const condOk = (conds) => {
    for (const m of conds.media) {
      const key = `m:${m}`;
      if (!condCache.has(key)) condCache.set(key, window.matchMedia(m).matches);
      if (!condCache.get(key)) return false;
    }
    for (const s of conds.supports) {
      const key = `s:${s}`;
      if (!condCache.has(key)) condCache.set(key, CSS.supports(s));
      if (!condCache.get(key)) return false;
    }
    return true;
  };
  const qsaCache = new Map();
  const qsa = (sel) => {
    if (!sel) return [];
    if (!qsaCache.has(sel)) {
      try {
        qsaCache.set(sel, [...document.querySelectorAll(sel)]);
      } catch {
        qsaCache.set(sel, null);
      }
    }
    return qsaCache.get(sel) ?? [];
  };
  // 状態なし("")と、状態ごと(hover / active / focus)に、要素ごとの当たった規則を集める。
  const hits = { "": new Map(), hover: new Map(), active: new Map(), focus: new Map() };
  const badSelectors = new Set();
  const used = new Set();
  const add = (mode, el, s, r) => {
    const index = indexOf.get(el);
    if (index === undefined) return;
    const key = `${index}|${s.pseudoElement}`;
    let m = hits[mode].get(key);
    if (!m) hits[mode].set(key, (m = new Map()));
    const prev = m.get(r.id);
    // 同じ規則の中で、当たったセレクタのうち詳細度のいちばん高いものを使う。
    const higher = !prev || prev[0] < s.spec[0] || (prev[0] === s.spec[0] && (prev[1] < s.spec[1] || (prev[1] === s.spec[1] && prev[2] < s.spec[2])));
    if (higher) m.set(r.id, s.spec);
    used.add(r.id);
  };
  for (const r of rules) {
    if (!condOk(r.conds)) continue;
    for (const s of r.selectors) {
      for (const el of qsa(s.staticSel)) add("", el, s, r);
      if (qsaCache.get(s.staticSel) === null) badSelectors.add(s.staticSel);
      for (const [mode, sel] of Object.entries(s.dynamic)) for (const el of qsa(sel)) add(mode, el, s, r);
    }
  }
  const rows = [];
  const push = (key, m, mode) => {
    const [index, pseudo] = key.split("|");
    const el = all[Number(index)];
    const inline = [];
    if (!pseudo && el.style) for (let i = 0; i < el.style.length; i++) inline.push([el.style[i], el.style.getPropertyValue(el.style[i]), el.style.getPropertyPriority(el.style[i]) === "important" ? 1 : 0]);
    rows.push([Number(index), pseudo + (mode ? `@${mode}` : ""), [...m].map(([id, spec]) => [id, ...spec]).sort((x, y) => x[0] - y[0]), inline]);
  };
  for (const [key, m] of hits[""]) push(key, m, "");
  for (const mode of ["hover", "active", "focus"]) {
    for (const [key, extra] of hits[mode]) {
      const merged = new Map(hits[""].get(key) ?? []);
      for (const [id, spec] of extra) {
        const prev = merged.get(id);
        if (!prev || prev[0] < spec[0] || (prev[0] === spec[0] && (prev[1] < spec[1] || (prev[1] === spec[1] && prev[2] < spec[2])))) merged.set(id, spec);
      }
      push(key, merged, mode);
    }
  }
  return { rows, bad: [...badSelectors], used: [...used], elements: all.length };
}

// ---------------------------------------------------------------- 勝ち負け

/** レイヤーの強さ。普通の宣言は数が大きいほど強い(レイヤーに入っていない物がいちばん強い)。 */
function layerRanks(layerOrder) {
  // 入れ子のレイヤーは、子(登録順)→ 親自身 の順。どのレイヤーにも入っていない物は最後。
  const children = new Map([["", []]]);
  for (const name of layerOrder) {
    const parent = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : "";
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(name);
    if (!children.has(name)) children.set(name, []);
  }
  const ranks = new Map();
  let n = 0;
  const visit = (name) => {
    for (const child of children.get(name) ?? []) visit(child);
    ranks.set(name, n++);
  };
  visit("");
  return ranks;
}

/**
 * 1つの要素(疑似要素)について、性質ごとに勝つ宣言を決める。
 * matched: [ruleId, a, b, c] の並び。inline: [prop, value, important]。dropImportant: 重要度を外して試す宣言の集合("rule:decl")。
 */
function resolve(matched, inline, model, dropImportant) {
  const { rules, expanded, ranks } = model;
  const best = new Map(); // prop -> { key, value, where }
  const beats = (x, y) => {
    // x が y に勝つか
    if (x.imp !== y.imp) return x.imp > y.imp;
    if (x.inline !== y.inline) return x.imp ? x.inline > y.inline : x.inline > y.inline;
    if (x.rank !== y.rank) return x.imp ? x.rank < y.rank : x.rank > y.rank;
    const s = cmpSpec(x.spec, y.spec);
    if (s) return s > 0;
    return x.order > y.order || (x.order === y.order && x.di > y.di);
  };
  for (const [id, a, b, c] of matched) {
    const r = rules[id];
    const rank = ranks.get(r.conds.layer || "");
    r.decls.forEach((d, di) => {
      const imp = d.important && !dropImportant?.has(`${id}:${di}`) ? 1 : 0;
      for (const [prop, value] of expanded[id][di]) {
        const cand = { imp, inline: 0, rank, spec: [a, b, c], order: r.order, di, value, where: `${r.file}:${d.line}`, key: `${id}:${di}` };
        const cur = best.get(prop);
        if (!cur || beats(cand, cur)) best.set(prop, cand);
      }
    });
  }
  for (const [prop, value, imp] of inline) {
    const cand = { imp, inline: 1, rank: Infinity, spec: [9, 9, 9], order: Infinity, di: 0, value, where: "style 属性", key: "inline" };
    const cur = best.get(prop);
    if (!cur || beats(cand, cur)) best.set(prop, cand);
  }
  return best;
}

// ---------------------------------------------------------------- 記録

async function snapshot(outFile) {
  const server = await ensureServer(PORT);
  const { rules, layerOrder } = await collectRules();
  const browser = await chromium.launch();
  const situations = new Map(); // signature -> { matched, inline, seen: [where] }
  const elementsByState = {};
  const used = new Set();
  const bad = new Set();
  let expanded = null;
  try {
    for (const [viewName, viewport] of VIEWS) {
      const context = await newStableContext(browser, { base: BASE, viewName, viewport, now: FIXED_NOW, reducedMotion: REDUCED_MOTION, freeze: FREEZE });
      const page = await context.newPage();
      await openDemo(page, BASE);
      if (!expanded) expanded = await page.evaluate(expandDeclarations, rules);
      for (const [label, path, extra = {}] of screensFor(viewName, ONLY)) {
        await openState(page, BASE, path, extra);
        const result = await page.evaluate(matchPage, rules);
        result.used.forEach((id) => used.add(id));
        result.bad.forEach((s) => bad.add(s));
        const map = {};
        for (const [index, pseudo, matched, inline] of result.rows) {
          const signature = JSON.stringify([matched, inline]);
          let s = situations.get(signature);
          if (!s) situations.set(signature, (s = { id: situations.size, matched, inline, seen: `${label}__${viewName} #${index}${pseudo}` }));
          map[`${index}${pseudo}`] = s.id;
        }
        elementsByState[`${label}__${viewName}`] = map;
        await closeState(page, extra);
        process.stdout.write(".");
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server?.kill();
  }
  const model = { rules, expanded, ranks: layerRanks(layerOrder) };
  // 状況ごとに、勝った値を決めておく(比べる時に、規則の番号が前後で違っても値で比べられるように)。
  const list = [...situations.values()].sort((x, y) => x.id - y.id);
  const winners = list.map((s) => {
    const best = resolve(s.matched, s.inline, model);
    return Object.fromEntries([...best].map(([prop, w]) => [prop, [w.value, w.where]]));
  });
  writeFileSync(
    outFile,
    JSON.stringify({ rules, layerOrder, expanded, situations: list.map((s) => ({ matched: s.matched, inline: s.inline, seen: s.seen })), winners, elementsByState, used: [...used], bad: [...bad] }),
  );
  const importantCount = rules.reduce((n, r) => n + r.decls.filter((d) => d.important).length, 0);
  console.log(`\n記録しました: ${outFile}`);
  console.log(`  規則 ${rules.length}(どこかの画面で当たった ${used.size})・!important ${importantCount}・状況 ${list.length}・レイヤー ${layerOrder.length ? layerOrder.join(" < ") : "なし"}`);
  if (bad.size) console.log(`  ブラウザが読めないセレクタ ${bad.size}: ${[...bad].slice(0, 5).join(" / ")}`);
}

function load(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function compare(fileA, fileB) {
  const A = load(fileA);
  const B = load(fileB);
  const report = [];
  let total = 0;
  const states = Object.keys(A.elementsByState).filter((s) => !ONLY || s.includes(ONLY));
  for (const state of states) {
    const ea = A.elementsByState[state];
    const eb = B.elementsByState[state] ?? {};
    let n = 0;
    for (const key of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
      const wa = ea[key] === undefined ? {} : A.winners[ea[key]];
      const wb = eb[key] === undefined ? {} : B.winners[eb[key]];
      for (const prop of new Set([...Object.keys(wa), ...Object.keys(wb)])) {
        const va = wa[prop]?.[0];
        const vb = wb[prop]?.[0];
        if (va === vb) continue;
        n++;
        report.push(`${state} #${key} ${prop}: ${va ?? "(なし)"} [${wa[prop]?.[1] ?? "-"}] → ${vb ?? "(なし)"} [${wb[prop]?.[1] ?? "-"}]`);
      }
    }
    total += n;
    if (n) console.log(`✗ ${state}: ${n}`);
  }
  if (report.length) {
    console.log(`\n違い(先頭 ${Math.min(MAX_SHOWN, report.length)} / ${report.length}):`);
    for (const line of report.slice(0, MAX_SHOWN)) console.log("  " + line);
  }
  console.log(total ? `\n勝つ値が変わった所: ${total}` : `\n勝つ値はすべて同じです(${states.length} 画面)`);
  return total;
}

/** 手元の src/styles/main.css が読むファイルを順に開き、記録の規則(サーバーが1枚にまとめた物)と並びで突き合わせる。
 *  Tailwind が作った規則は手元のファイルに無いので、突き合わせから外れる(null)。 */
function alignToSources(rules) {
  const root = new URL("../src/styles/", import.meta.url);
  const manifest = readFileSync(new URL("main.css", root), "utf8");
  const files = [...manifest.matchAll(/^@import\s+"\.\/([^"]+)"/gm)].map((m) => m[1]);
  const sourceRules = [];
  const docs = new Map();
  for (const file of files) {
    const doc = postcss.parse(readFileSync(new URL(file, root), "utf8"), { from: file });
    docs.set(file, doc);
    doc.walkRules((rule) => {
      for (let p = rule.parent; p && p.type !== "root"; p = p.parent) if (p.type === "atrule" && p.name.endsWith("keyframes")) return;
      if (!rule.nodes.some((n) => n.type === "decl")) return;
      sourceRules.push({ file, rule });
    });
  }
  const norm = (sel) => sel.replace(/\s+/g, " ").trim();
  const map = new Array(rules.length).fill(null);
  // 開発サーバーは、同じセレクタの規則が続くと1つにまとめて配ることがある。宣言の数が合う間は、続く規則も同じ1つに対応させる。
  const declCount = (rule) => rule.nodes.filter((n) => n.type === "decl").length;
  let k = 0;
  for (const r of rules) {
    if (k >= sourceRules.length || norm(sourceRules[k].rule.selector) !== norm(r.selector)) continue;
    const group = [sourceRules[k]];
    let count = declCount(sourceRules[k++].rule);
    while (k < sourceRules.length && norm(sourceRules[k].rule.selector) === norm(r.selector) && count + declCount(sourceRules[k].rule) <= r.decls.length) {
      count += declCount(sourceRules[k].rule);
      group.push(sourceRules[k++]);
    }
    map[r.id] = { file: group[0].file, rule: group[0].rule, group };
  }
  if (k !== sourceRules.length) throw new Error(`手元のファイルと突き合わせられませんでした(${k} / ${sourceRules.length}。サーバーの CSS と手元が違う?)`);
  return { map, docs };
}

/**
 * !important を1つずつ外してみて、どの画面のどの要素でも勝つ値が変わらない物を挙げる(複数の記録をまとめて見られる)。
 * 外してよいとするのは「同じ性質を書いた別の宣言(または style 属性)と、記録の中で実際に競っていた」物だけ。
 * 競う相手が記録に1つも無い物・どの画面でも当たらなかった物は、確かめられないので残す。
 * --apply を付けると、外せる物の !important を手元のファイルから消す。
 */
function importantReport(files) {
  const snaps = files.map(load);
  const S = snaps[0];
  for (const other of snaps.slice(1)) if (other.rules.length !== S.rules.length) throw new Error("記録どうしの CSS が違います");
  const model = { rules: S.rules, expanded: S.expanded, ranks: layerRanks(S.layerOrder) };
  const used = new Set(snaps.flatMap((x) => x.used));
  const situations = snaps.flatMap((x) => x.situations);
  const { map, docs } = alignToSources(S.rules);
  const byRule = new Map();
  situations.forEach((s, i) => {
    for (const [id] of s.matched) {
      if (!byRule.has(id)) byRule.set(id, []);
      byRule.get(id).push(i);
    }
  });
  const result = { removable: [], needed: [], untested: [], unused: [], generated: 0 };
  const dropped = new Set();
  for (const r of S.rules) {
    r.decls.forEach((d, di) => {
      if (!d.important) return;
      const src = map[r.id];
      if (!src) {
        result.generated++;
        return;
      }
      const key = `${r.id}:${di}`;
      const where = `${src.file}:${src.rule.source.start.line} ${src.rule.selector.replace(/\s+/g, " ").slice(0, 60)} { ${d.prop} }`;
      if (!used.has(r.id)) return void result.unused.push(where);
      const props = new Set(S.expanded[r.id][di].map(([p]) => p));
      const sits = byRule.get(r.id) ?? [];
      const tested = sits.some((i) => {
        const s = situations[i];
        return (
          s.inline.some(([p]) => props.has(p)) ||
          s.matched.some(([id]) => id !== r.id && S.expanded[id].some((ds) => ds.some(([p]) => props.has(p))))
        );
      });
      if (!tested) return void result.untested.push(where);
      const trial = new Set([...dropped, key]);
      let changed = null;
      for (const i of sits) {
        const s = situations[i];
        const before = resolve(s.matched, s.inline, model, dropped);
        const after = resolve(s.matched, s.inline, model, trial);
        for (const [prop, w] of before) {
          if (after.get(prop)?.value !== w.value) {
            changed = `${s.seen} ${prop}: ${w.value} → ${after.get(prop)?.value}`;
            break;
          }
        }
        if (changed) break;
      }
      if (changed) result.needed.push(`${where}  ← ${changed}`);
      else {
        result.removable.push({ where, src, decl: d });
        dropped.add(key);
      }
    });
  }
  console.log(
    `!important: 外せる ${result.removable.length} / 要る ${result.needed.length} / 競う相手が記録に無い(残す) ${result.untested.length} / どの画面でも当たらない(残す) ${result.unused.length} / Tailwind が作った物 ${result.generated}`,
  );
  const out = opt("json", "");
  if (out) writeFileSync(out, JSON.stringify({ ...result, removable: result.removable.map((x) => x.where) }, null, 1));
  if (args.includes("--apply")) {
    const touched = new Set();
    for (const { src, decl } of result.removable) {
      const target = src.group.flatMap((g) =>
        g.rule.nodes.filter((n) => n.type === "decl" && n.important && n.prop === decl.prop && n.value === decl.value).map((n) => ({ n, file: g.file })),
      );
      if (target.length !== 1) throw new Error(`手元の宣言が見つかりません(${target.length} 個): ${src.file} ${decl.prop}`);
      target[0].n.important = false;
      delete target[0].n.raws.important;
      touched.add(target[0].file);
    }
    for (const file of touched) writeFileSync(new URL(`../src/styles/${file}`, import.meta.url), docs.get(file).toString());
    console.log(`手元のファイルから外しました: ${result.removable.length} 個(${touched.size} ファイル)`);
  }
  return result;
}

if (mode === "snapshot") {
  await snapshot(args[1] ?? "/tmp/cascade.json");
} else if (mode === "compare") {
  process.exitCode = compare(args[1], args[2]) ? 1 : 0;
} else if (mode === "important") {
  importantReport(args.slice(1).filter((a, i, all) => a.endsWith(".json") && all[i - 1] !== "--json"));
} else {
  console.log("使い方: node scripts/cascade-audit.mjs snapshot <out.json> | compare <a.json> <b.json> | important <a.json>");
  process.exitCode = 2;
}
