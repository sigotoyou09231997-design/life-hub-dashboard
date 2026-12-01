#!/usr/bin/env node
/**
 * Lighthouse(速さ・アクセシビリティ・ベストプラクティス・SEO)で /demo を測る(2026-12-02)。
 * X の @e1genqq「UI/UX design studio in 100% free 21 repos」の 21 番を取り入れた。
 *
 *   npm run build && npm run audit:lighthouse          # スマホと PC の点数を出す
 *   npm run audit:lighthouse -- --json out/            # 結果の JSON も残す
 *
 * 注意: 速さの点は、測っている間に Mac が忙しい(テストやスクショを裏で回している)と大きく下がる。
 * 2026-12-02、スクショの撮影と重なった1回目はスマホ 31 点、静かな時に測り直すと 70 点だった。
 * 比べる時は、同じ条件で2回ずつ測る。lighthouse は npx で毎回取ってくる(依存に入れると CI が重くなるため)。
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 4179;
const args = process.argv.slice(2);
const jsonDir = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;
const outDir = jsonDir ?? mkdtempSync(join(tmpdir(), "lighthouse-"));
mkdirSync(outDir, { recursive: true });

if (!existsSync("dist/index.html")) {
  console.error("dist がありません。先に npm run build を走らせてください。");
  process.exit(1);
}

const preview = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 3000));

const runs = [
  ["スマホ", []],
  ["PC", ["--preset=desktop"]],
];
let failed = false;
try {
  for (const [label, extra] of runs) {
    const file = join(outDir, `${label === "PC" ? "desktop" : "mobile"}.json`);
    const result = spawnSync(
      "npx",
      [
        "--yes",
        "lighthouse@12",
        `http://localhost:${PORT}/demo`,
        "--quiet",
        "--chrome-flags=--headless=new",
        "--only-categories=performance,accessibility,best-practices,seo",
        "--output=json",
        `--output-path=${file}`,
        ...extra,
      ],
      { stdio: "inherit" },
    );
    if (result.status !== 0 || !existsSync(file)) {
      console.error(`${label}: Lighthouse が動きませんでした`);
      failed = true;
      continue;
    }
    const report = JSON.parse(readFileSync(file, "utf8"));
    const scores = Object.values(report.categories).map((c) => `${c.title} ${Math.round(c.score * 100)}`);
    const a = report.audits;
    console.log(`${label}: ${scores.join(" / ")}`);
    console.log(`  表示まで(LCP) ${a["largest-contentful-paint"].displayValue}・操作できない時間(TBT) ${a["total-blocking-time"].displayValue}・ずれ(CLS) ${a["cumulative-layout-shift"].displayValue}`);
    // アクセシビリティは 100 を保つ(下がったら止める)。速さは環境で揺れるので数字を出すだけ。
    if (Math.round(report.categories.accessibility.score * 100) < 100) failed = true;
  }
} finally {
  preview.kill();
}
if (jsonDir) console.log(`結果: ${outDir}`);
process.exit(failed ? 1 : 0);
